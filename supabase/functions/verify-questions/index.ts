// Background question verification — Phase 2 (parallel key workers).
//
// Deploy: supabase functions deploy verify-questions --no-verify-jwt
//   (the function authenticates the caller with x-verify-secret itself).
// Secrets: VERIFY_FUNCTION_SECRET, GEMINI_API_KEYS (comma separated),
//   SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
// Driver: pg_cron jobs in migrations/20270101000000_verify_cron.sql call
//   this function every 12 s; the tick gate and cost cap live in verify_config.
//
// FLAG-ONLY: writes only to verify_queue, verify_flags and verify_config.
// It never inserts, updates or deletes questions, comprehensions,
// question_verifications or any other app table.
//
// One invocation = one tick. A tick only runs when tick_interval_seconds has
// passed since the previous tick. Every tick starts one worker per key in
// GEMINI_API_KEYS at the same time (parallel, not fallback). Each worker:
//   1. checks its own pause state and the shared cost cap;
//   2. claims its own batch (FOR UPDATE SKIP LOCKED — no question goes to two keys);
//   3. reserves a per-key request slot and checks the budget before every call;
//   4. blind solve   (stem + passage + option text only; key/explanation never sent;
//                     items whose answer needs an image are not solved, they are
//                     flagged needs_human instead);
//   5. separate check (typos, translation, explanation/calculation booleans);
//   6. confirms a blind-solve/key mismatch with a stronger model before flagging;
//   7. records tokens/cost under its key index; writes flags unless dry_run.
// A 429/failure pauses only that key and returns its batch to the queue.
// In dry_run the queue is rotated so each tick looks at new questions.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  checkStructure,
  compareSolve,
  dbCategory,
  filterModelFlags,
  type Flag,
  type VerifyQuestion,
} from "./checks.ts";
import {
  allConfirmModelsPaused,
  confirmDisagreement,
  confirmFailureOutcome,
  confirmModelOrder,
  isVerifiableQuestion,
  planBatch,
  unconfirmedFlag,
} from "./pipeline.ts";
import {
  buildCheckPayload,
  buildSolvePayload,
  CHECK_RESPONSE_SCHEMA,
  checkFlagsFromModel,
  parseCheckResponse,
  parseSolveResponse,
  SOLVE_RESPONSE_SCHEMA,
  solveFlagsFromModel,
  type StepScope,
} from "./payload.ts";
import {
  CONFIRM_MODELS,
  estimateCostForModel,
  parseKeyList,
  parseQuotaFrom429,
  SOLVE_MODEL,
} from "./gemini.ts";

const MODEL = SOLVE_MODEL;
const API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const WORKER_BATCH_SIZE = 5;
const MAX_ATTEMPTS = 3;
// Kept under pg_net's 60 s request timeout and the Edge wall clock: one model
// call may take GEMINI_TIMEOUT_MS, and a worker never starts a call it cannot
// finish inside TICK_BUDGET_MS.
const GEMINI_TIMEOUT_MS = 30_000;
const TICK_BUDGET_MS = 50_000;
const MAX_RATE_WAIT_MS = 20_000;
const ERROR_PAUSE_MS = 30_000;
const SOLVE_THINKING_LEVEL = "HIGH";
const CHECK_THINKING_LEVEL = "LOW";
const CONFIRM_THINKING_LEVEL = "LOW";

type Usage = { prompt: number; candidate: number; thoughts: number; total: number };
const emptyUsage = (): Usage => ({ prompt: 0, candidate: 0, thoughts: 0, total: 0 });

type GeminiOutcome =
  | { ok: true; text: string; usage: Usage }
  | {
    ok: false;
    kind: "daily_quota" | "rate_limited" | "error";
    message: string;
    pauseUntil?: string;
    quota?: string;
  };

/** A call that was not attempted because the tick ran out of time, budget or rate. */
type Blocked = { blocked: "deadline" | "budget" | "rate" };
type Guarded = GeminiOutcome | Blocked;
const isBlocked = (v: Guarded): v is Blocked => "blocked" in v;

type ClaimRow = {
  question_id: string;
  priority: number;
  attempts: number;
  revision: number;
  strong_verified: boolean;
  fingerprint: string | null;
  confirm_failures: number | null;
};

type WorkerReport = {
  worker: number;
  status: "done" | "nothing_pending" | "paused" | "cost_cap" | "failed" | "blocked";
  processed: number;
  flags: number;
  requests: number;
  confirmed: number;
  unconfirmed: number;
  needs_human: number;
  usage?: Usage;
  cost_usd: number;
  elapsed_ms: number;
  error?: string;
  blocked?: string;
};

const envGet = (name: string): string =>
  ((Deno as unknown as { ["env"]: { ["get"](k: string): string | undefined } })["env"]["get"](
    name,
  ) ?? "").trim();

const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

const json = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const truncate = (v: unknown, max = 400): string | null => {
  if (v === null || v === undefined) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) : s;
};

const toInt = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function callGemini(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPayload: unknown,
  responseSchema: unknown,
  options: { thinkingLevel: string; maxOutputTokens: number },
): Promise<GeminiOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        // Header, never query string: the key must not land in a URL/log.
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: JSON.stringify(userPayload) }] }],
        generationConfig: {
          // 3.5 Flash-Lite ignores custom temperature, so none is sent.
          maxOutputTokens: options.maxOutputTokens,
          responseMimeType: "application/json",
          responseSchema,
          thinkingConfig: { thinkingLevel: options.thinkingLevel },
        },
      }),
    });

    const bodyText = await response.text();
    if (!response.ok) {
      if (response.status === 429) {
        const quota = parseQuotaFrom429(429, bodyText, Date.now());
        return {
          ok: false,
          kind: quota.daily ? "daily_quota" : "rate_limited",
          message: quota.daily ? "daily_quota_exceeded" : "rate_limited",
          pauseUntil: quota.pauseUntil,
          quota: quota.quotaId
            ? `${quota.quotaId}${quota.quotaValue ? "=" + quota.quotaValue : ""}`
            : undefined,
        };
      }
      // A short, whitespace-collapsed slice of Google's error text makes a 5xx
      // actionable ("model overloaded" vs "quota") without logging payloads.
      const detail = bodyText.replace(/\s+/g, " ").slice(0, 160);
      return {
        ok: false,
        kind: "error",
        message: `upstream_${response.status}${detail ? " " + detail : ""}`.slice(0, 240),
      };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      return { ok: false, kind: "error", message: "upstream_invalid_json" };
    }
    const candidates = parsed.candidates;
    const first = Array.isArray(candidates) ? candidates[0] : null;
    const parts = first && typeof first === "object"
      // deno-lint-ignore no-explicit-any
      ? (first as any)?.content?.parts
      : null;
    const text = Array.isArray(parts)
      // deno-lint-ignore no-explicit-any
      ? parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("")
      : "";
    if (!text) return { ok: false, kind: "error", message: "upstream_empty_response" };
    // deno-lint-ignore no-explicit-any
    const meta = (parsed as any).usageMetadata ?? {};
    return {
      ok: true,
      text,
      usage: {
        prompt: toInt(meta.promptTokenCount),
        candidate: toInt(meta.candidatesTokenCount),
        thoughts: toInt(meta.thoughtsTokenCount),
        total: toInt(meta.totalTokenCount),
      },
    };
  } catch (error) {
    const detail = error instanceof Error
      ? String(error.name).slice(0, 40) + ": " + String(error.message).slice(0, 80)
      : "unknown";
    return {
      ok: false,
      kind: "error",
      message: controller.signal.aborted
        ? "upstream_timeout"
        : "upstream_fetch_failed " + detail.replace(/[A-Za-z0-9_\-]{20,}/g, "<redacted>"),
    };
  } finally {
    clearTimeout(timer);
  }
}

const SOLVE_SYSTEM =
  "You are a careful exam answerer. Each item is a multiple-choice question with " +
  "Bangla and English text for the stem and every option. Answer each question " +
  "independently from the text given; never assume extra context. When a passage " +
  "field is present, the question is about that passage. Return the option " +
  "id you judge correct, or null if the question is genuinely unanswerable as written.";

const CHECK_SYSTEM =
  "You are a proofreader for exam questions. For every item: list real spelling " +
  "errors in typos; list genuine meaning differences between text_bn and text_en " +
  "in translation_issues; set explanation_agrees=false only when the explanation " +
  "contradicts the correct option or argues for a different one; set " +
  "calculation_correct=false only when a number in the stem, options or " +
  "explanation is arithmetically wrong. Correct working must be marked true - " +
  "never record correct working as a problem. Put a short quoted justification in " +
  "explanation_detail / calculation_detail when a verdict is false, and leave them " +
  "empty otherwise. When scope is typos_translation set both booleans to true. " +
  "Use field body, explanation or options only. Do not report style preferences.";

type Admin = ReturnType<typeof createClient>;

async function releaseItems(
  admin: Admin,
  items: ClaimRow[],
  errorNote: string,
  opts: { countAttempt: boolean; rotate?: boolean },
): Promise<void> {
  const nowIso = new Date().toISOString();
  for (const item of items) {
    if (opts.countAttempt) {
      await admin
        .from("verify_queue")
        .update({
          state: item.attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          locked_at: null,
          last_error: errorNote.slice(0, 300),
        })
        .eq("question_id", item.question_id);
    } else {
      await admin
        .from("verify_queue")
        .update({
          state: "pending",
          locked_at: null,
          attempts: Math.max(item.attempts - 1, 0),
          ...(opts.rotate ? { rotated_at: nowIso } : {}),
        })
        .eq("question_id", item.question_id);
    }
  }
}

type ConfirmResult = { confirmed: boolean; choice: number | null; reason: string };

async function runWorker(
  admin: Admin,
  apiKey: string,
  worker: number,
  batchSize: number,
): Promise<{ report: WorkerReport; results: Array<Record<string, unknown>>; flags: Array<Record<string, unknown>> }> {
  const startedAt = Date.now();
  const deadline = startedAt + TICK_BUDGET_MS;
  const report: WorkerReport = {
    worker,
    status: "done",
    processed: 0,
    flags: 0,
    requests: 0,
    confirmed: 0,
    unconfirmed: 0,
    needs_human: 0,
    cost_usd: 0,
    elapsed_ms: 0,
  };
  const results: Array<Record<string, unknown>> = [];
  const pendingFlags: Array<Record<string, unknown>> = [];
  const usage = emptyUsage();
  const finish = (): { report: WorkerReport } => {
    report.elapsed_ms = Date.now() - startedAt;
    report.usage = usage;
    return { report };
  };

  // Fresh per-worker config read: global pause, this key's pause, budget.
  const { data: config, error: configError } = await admin
    .from("verify_config")
    .select("dry_run, paused_until, total_cost_usd, cost_cap_usd, key_state, model_pause")
    .eq("id", true)
    .single();
  if (configError || !config) {
    report.status = "failed";
    report.error = "config_unavailable";
    return { ...finish(), results, flags: pendingFlags };
  }
  const dryRun = config.dry_run === true;
  if (config.paused_until && new Date(config.paused_until).getTime() > Date.now()) {
    report.status = "paused";
    report.error = "global_paused";
    return { ...finish(), results, flags: pendingFlags };
  }
  if (Number(config.total_cost_usd) >= Number(config.cost_cap_usd)) {
    report.status = "cost_cap";
    report.error = "cost_cap_reached";
    return { ...finish(), results, flags: pendingFlags };
  }
  // Confirmation models paused by a free-tier daily quota (per model, not per key).
  const modelPauseMs: Record<string, number> = {};
  const rawModelPause = (config.model_pause ?? {}) as Record<string, { paused_until?: string }>;
  for (const [model, state] of Object.entries(rawModelPause)) {
    const until = state?.paused_until ? new Date(state.paused_until).getTime() : 0;
    if (until > Date.now()) modelPauseMs[model] = until;
  }

  const keyState = (config.key_state ?? {}) as Record<string, Record<string, unknown>>;
  const mine = keyState[String(worker)] ?? {};
  if (typeof mine.paused_until === "string" && new Date(mine.paused_until).getTime() > Date.now()) {
    report.status = "paused";
    report.error = "key_paused";
    return { ...finish(), results, flags: pendingFlags };
  }

  const { data: claimedData, error: claimError } = await admin.rpc("claim_verify_batch", {
    p_limit: batchSize,
  });
  if (claimError) {
    report.status = "failed";
    report.error = "claim_failed";
    return { ...finish(), results, flags: pendingFlags };
  }
  const claimed = (claimedData ?? []) as ClaimRow[];
  if (claimed.length === 0) {
    report.status = "nothing_pending";
    return { ...finish(), results, flags: pendingFlags };
  }
  const ids = claimed.map((c) => c.question_id);

  const recordUsage = async (): Promise<void> => {
    if (report.requests > 0) {
      await admin.rpc("verify_record_usage", {
        p_worker: worker,
        p_prompt: usage.prompt,
        p_output: usage.candidate + usage.thoughts,
        p_cost: report.cost_usd,
        p_requests: report.requests,
      });
    }
  };

  const addUsage = (model: string, u: Usage): void => {
    usage.prompt += u.prompt;
    usage.candidate += u.candidate;
    usage.thoughts += u.thoughts;
    usage.total += u.total;
    report.cost_usd += estimateCostForModel(model, u.prompt, u.candidate + u.thoughts);
    report.cost_usd = Math.round(report.cost_usd * 1_000_000) / 1_000_000;
  };

  const failKey = async (
    message: string,
    pauseUntil?: string,
    quota?: string,
  ): Promise<void> => {
    const until = pauseUntil ?? new Date(Date.now() + ERROR_PAUSE_MS).toISOString();
    await admin.rpc("verify_pause_key", {
      p_worker: worker,
      p_until: until,
      p_error: message,
      p_quota: quota ?? null,
    });
    await recordUsage();
    await releaseItems(admin, claimed, message, { countAttempt: false });
    report.status = "failed";
    report.error = message;
  };

  // Budget and per-key rate gate in front of every model call.
  const budgetLeft = async (): Promise<boolean> => {
    const { data } = await admin
      .from("verify_config")
      .select("total_cost_usd, cost_cap_usd")
      .eq("id", true)
      .single();
    return !!data && Number(data.total_cost_usd) < Number(data.cost_cap_usd);
  };

  const reserveRequest = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { data, error } = await admin.rpc("verify_reserve_request", { p_worker: worker });
      if (error) return false;
      const verdict = (data ?? {}) as { allowed?: boolean; wait_ms?: number };
      if (verdict.allowed === true) return true;
      const wait = Number(verdict.wait_ms ?? 0);
      if (!(wait > 0) || wait > MAX_RATE_WAIT_MS) return false;
      if (Date.now() + wait + 1_000 > deadline) return false;
      await sleep(wait + 250);
    }
    return false;
  };

  const guardedCall = async (
    model: string,
    system: string,
    payload: unknown,
    schema: unknown,
    options: { thinkingLevel: string; maxOutputTokens: number },
  ): Promise<Guarded> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (Date.now() >= deadline) return { blocked: "deadline" };
      if (!(await budgetLeft())) return { blocked: "budget" };
      if (!(await reserveRequest())) return { blocked: "rate" };
      report.requests += 1;
      const outcome = await callGemini(apiKey, model, system, payload, schema, options);
      if (outcome.ok) {
        addUsage(model, outcome.usage);
        return outcome;
      }
      // A transient 5xx (Google overload) is retried once inside the tick
      // instead of pausing the key for 30 s; an unretried failure still falls
      // into the normal pause-and-release path.
      const transient = outcome.kind === "error" && /^upstream_5\d\d\b/.test(outcome.message);
      if (!transient || attempt === 1) return outcome;
      if (Date.now() + 3_000 + GEMINI_TIMEOUT_MS > deadline) return outcome;
      await sleep(2_000);
    }
    return { blocked: "deadline" };
  };

  // ---- read-only load of the claimed questions and their stimuli ----
  const { data: questionRows, error: questionError } = await admin
    .from("questions")
    .select(
      "id, subject_id, type, status, body, options, answer, explanation, comprehension_id, revision, media_id, content_fingerprint, deleted_at",
    )
    .in("id", ids);
  if (questionError || !questionRows) {
    await releaseItems(admin, claimed, "question_fetch_failed", { countAttempt: false });
    report.status = "failed";
    report.error = "question_fetch_failed";
    return { ...finish(), results, flags: pendingFlags };
  }
  const questionById = new Map<string, VerifyQuestion & { deleted_at?: string | null }>();
  for (const row of questionRows) questionById.set(String(row.id), row as VerifyQuestion);

  // Items that are no longer verifiable (non-MCQ or soft-deleted) are retired
  // from the queue instead of being processed as MCQs.
  const skipped: string[] = [];
  const active: ClaimRow[] = [];
  for (const item of claimed) {
    const q = questionById.get(item.question_id);
    if (!isVerifiableQuestion(q)) {
      skipped.push(item.question_id);
      continue;
    }
    active.push(item);
  }
  if (skipped.length > 0) {
    await admin
      .from("verify_queue")
      .update({
        state: "done",
        locked_at: null,
        checked_at: new Date().toISOString(),
        checked_revision: null,
        last_error: "skipped: not a live mcq",
      })
      .in("question_id", skipped);
  }
  if (active.length === 0) {
    report.status = "done";
    report.processed = 0;
    return { ...finish(), results, flags: pendingFlags };
  }
  const activeIds = active.map((c) => c.question_id);
  const ordered = active.map((c) => questionById.get(c.question_id) as VerifyQuestion);

  const comprehensionIds = [
    ...new Set(
      ordered
        .map((q) => q.comprehension_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ),
  ];
  const comprehensionBody = new Map<string, string | null>();
  if (comprehensionIds.length > 0) {
    const { data: comps } = await admin
      .from("comprehensions")
      .select("id, body")
      .in("id", comprehensionIds);
    for (const c of comps ?? []) {
      comprehensionBody.set(
        String(c.id),
        typeof c.body === "string" && c.body.trim().length > 0 ? c.body : null,
      );
    }
  }
  const stimuli: Record<string, string | null> = {};
  for (const q of ordered) {
    if (q.comprehension_id) stimuli[q.id] = comprehensionBody.get(q.comprehension_id) ?? null;
  }

  // ---- items that need a human: skip the blind solve, flag instead ----
  const plan = planBatch(ordered, active.map((c) => c.strong_verified));
  const humanReasons = plan.humanReasons;
  const solveIdx = plan.solve;
  const solveQuestions = solveIdx.map((i) => ordered[i]);
  const scopes = plan.scopes;
  const refs = ordered.map((_, i) => `q${i + 1}`);

  const abortBlocked = async (reason: string): Promise<{
    report: WorkerReport;
    results: Array<Record<string, unknown>>;
    flags: Array<Record<string, unknown>>;
  }> => {
    await recordUsage();
    await releaseItems(admin, active, `blocked:${reason}`, { countAttempt: false });
    report.status = "blocked";
    report.blocked = reason;
    report.error = `blocked_${reason}`;
    return { ...finish(), results, flags: pendingFlags };
  };

  // ---- 1. blind solve (text-only items) ----
  const solveChosen = new Map<number, number | null>();
  if (solveQuestions.length > 0) {
    const solveOutcome = await guardedCall(
      MODEL,
      SOLVE_SYSTEM,
      buildSolvePayload(solveQuestions, stimuli, "s"),
      SOLVE_RESPONSE_SCHEMA,
      { thinkingLevel: SOLVE_THINKING_LEVEL, maxOutputTokens: 8192 },
    );
    if (isBlocked(solveOutcome)) return await abortBlocked(solveOutcome.blocked);
    if (!solveOutcome.ok) {
      await failKey(solveOutcome.message, solveOutcome.pauseUntil, solveOutcome.quota);
      return { ...finish(), results, flags: pendingFlags };
    }
    const solveRefs = solveQuestions.map((_, k) => `s${k + 1}`);
    const solveParsed = parseSolveResponse(solveOutcome.text, solveRefs);
    if (!solveParsed) {
      // Invalid model output is a failure and is never treated as a pass.
      await recordUsage();
      await releaseItems(admin, active, "invalid_solve_output", { countAttempt: true });
      report.status = "failed";
      report.error = "invalid_solve_output";
      return { ...finish(), results, flags: pendingFlags };
    }
    solveIdx.forEach((qIdx, k) => {
      const result = solveParsed.get(`s${k + 1}`);
      solveChosen.set(qIdx, result ? result.chosen_option_id : null);
    });
  }

  // ---- 2. separate check (typos, translation, explanation, calculation) ----
  const checkOutcome = await guardedCall(
    MODEL,
    CHECK_SYSTEM,
    buildCheckPayload(ordered, scopes, stimuli),
    CHECK_RESPONSE_SCHEMA,
    { thinkingLevel: CHECK_THINKING_LEVEL, maxOutputTokens: 4096 },
  );
  if (isBlocked(checkOutcome)) return await abortBlocked(checkOutcome.blocked);
  if (!checkOutcome.ok) {
    await failKey(checkOutcome.message, checkOutcome.pauseUntil, checkOutcome.quota);
    return { ...finish(), results, flags: pendingFlags };
  }
  const checkParsed = parseCheckResponse(checkOutcome.text, refs);
  if (!checkParsed) {
    await recordUsage();
    await releaseItems(admin, active, "invalid_check_output", { countAttempt: true });
    report.status = "failed";
    report.error = "invalid_check_output";
    return { ...finish(), results, flags: pendingFlags };
  }

  // ---- 3. candidate answer mismatches, then confirm them blindly ----
  const candidateMismatch = new Map<number, { chosen: number; flag: Flag }>();
  for (const qIdx of solveIdx) {
    const chosen = solveChosen.get(qIdx) ?? null;
    if (chosen === null) continue;
    const flag = compareSolve(ordered[qIdx], chosen);
    if (flag) candidateMismatch.set(qIdx, { chosen, flag });
  }

  const confirmedMismatch = new Map<number, Flag>();
  const unconfirmedIdx = new Set<number>();
  const confirmStatus = new Map<number, string>();
  /** Ordered indices whose confirmation failed and must be retried later. */
  const deferredConfirm = new Map<number, { failures: number; reason: string }>();
  if (candidateMismatch.size > 0) {
    const candIdx = [...candidateMismatch.keys()];
    // One question per confirm call: a single-item prompt answers well inside
    // the tick budget, and the stronger model is only paid for real candidates.
    for (const qIdx of candIdx) {
      const q = ordered[qIdx];
      let confirmParsed: ReturnType<typeof parseSolveResponse> = null;
      let confirmFailure = "";
      let confirmModelUsed = "";
      let blockedConfirm = false;
      // Try each confirmation model in turn; a 503/timeout/model-missing on one
      // must not drop the mismatch.
      for (const model of confirmModelOrder(CONFIRM_MODELS)) {
        if ((modelPauseMs[model] ?? 0) > Date.now()) {
          confirmFailure = `model_paused:${model}`;
          continue;
        }
        const confirmOutcome = await guardedCall(
          model,
          SOLVE_SYSTEM,
          buildSolvePayload([q], stimuli, "c"),
          SOLVE_RESPONSE_SCHEMA,
          { thinkingLevel: CONFIRM_THINKING_LEVEL, maxOutputTokens: 2048 },
        );
        if (isBlocked(confirmOutcome)) {
          // Out of time/quota for this tick: defer without spending a strike.
          confirmFailure = `blocked_${confirmOutcome.blocked}`;
          blockedConfirm = true;
          break;
        }
        if (!confirmOutcome.ok) {
          confirmFailure = `error_${confirmOutcome.message}`.slice(0, 80);
          if (confirmOutcome.kind === "daily_quota") {
            // Free-tier daily quota for this model is used up: park the model,
            // keep the key (the solve model still has quota).
            const until = confirmOutcome.pauseUntil ?? new Date(Date.now() + 3600_000).toISOString();
            modelPauseMs[model] = new Date(until).getTime();
            await admin.rpc("verify_pause_model", {
              p_model: model,
              p_until: until,
              p_error: "daily_quota",
            });
          }
          continue;
        }
        confirmParsed = parseSolveResponse(confirmOutcome.text, ["c1"]);
        if (!confirmParsed) {
          confirmFailure = "invalid_output";
          continue;
        }
        confirmModelUsed = model;
        break;
      }
      if (!confirmParsed) {
        // No confirmation. If every confirm model is quota-paused the retry
        // cannot succeed today, so keep the mismatch now as a low-severity
        // unconfirmed flag instead of spending solve quota on doomed retries.
        if (allConfirmModelsPaused(confirmModelOrder(CONFIRM_MODELS), modelPauseMs, Date.now())) {
          const base = candidateMismatch.get(qIdx)!.flag;
          confirmedMismatch.set(qIdx, unconfirmedFlag(base, 0, "confirm quota exhausted"));
          confirmStatus.set(qIdx, `unconfirmed:quota:${confirmFailure.slice(0, 60)}`);
          continue;
        }
        // Otherwise this one item is retried on a later tick; the rest of the
        // batch keeps its verdicts. After MAX_CONFIRM_FAILURES the mismatch is
        // kept as a low-severity unconfirmed flag.
        deferItem(qIdx, confirmFailure || "failed", !blockedConfirm);
        continue;
      }
      const pick = confirmParsed.get("c1")?.chosen_option_id ?? null;
      // Confirmed only when the stronger model also disagrees with the key.
      if (confirmDisagreement(q, pick)) {
        confirmedMismatch.set(qIdx, candidateMismatch.get(qIdx)!.flag);
        confirmStatus.set(qIdx, `confirmed:${confirmModelUsed}`);
      } else {
        unconfirmedIdx.add(qIdx);
        confirmStatus.set(qIdx, pick === null ? "no_pick" : "agreed_with_key");
      }
    }
    report.confirmed = confirmedMismatch.size;
    report.unconfirmed = unconfirmedIdx.size;
  }

  function deferItem(qIdx: number, reason: string, countFailure = true): void {
    const prev = Number(active[qIdx]?.confirm_failures ?? 0) || 0;
    const failures = countFailure ? prev + 1 : prev;
    const outcome = countFailure ? confirmFailureOutcome(prev) : "defer";
    if (outcome === "flag_unconfirmed") {
      const base = candidateMismatch.get(qIdx)!.flag;
      confirmedMismatch.set(qIdx, unconfirmedFlag(base, failures));
      confirmStatus.set(qIdx, `unconfirmed:${reason}`);
    } else {
      deferredConfirm.set(qIdx, { failures, reason });
      confirmStatus.set(qIdx, `deferred:${reason}`);
    }
  }

  // ---- 4. flags: structural (code) + model comparison ----
  const perQuestion: Array<{
    question_id: string;
    revision: number;
    fingerprint: string | null;
    scope: StepScope;
    flags: Flag[];
  }> = [];
  ordered.forEach((q, i) => {
    const scope = scopes[`q${i + 1}`];
    const structural = checkStructure(q, {
      comprehensionBody: q.comprehension_id
        ? comprehensionBody.get(q.comprehension_id) ?? null
        : undefined,
    });
    const checkResult = checkParsed.get(`q${i + 1}`);
    const modelFlags: Flag[] = [];
    if (checkResult) modelFlags.push(...checkFlagsFromModel(checkResult, scope));
    const confirmed = confirmedMismatch.get(i);
    if (confirmed) modelFlags.push(confirmed);
    const human = humanReasons.get(q.id);
    const humanFlags: Flag[] = human
      ? [{
        category: "needs_human",
        severity: "medium",
        field: "body",
        current_value: null,
        suggested_value: null,
        reason: `${human} - blind solve skipped, a human must check this item`,
      }]
      : [];
    perQuestion.push({
      question_id: q.id,
      revision: q.revision ?? active[i].revision,
      fingerprint: q.content_fingerprint ?? active[i].fingerprint ?? null,
      scope,
      flags: [...structural, ...filterModelFlags(q, modelFlags), ...humanFlags],
    });
  });

  // ---- 5. persist flags (unless dry run) ----
  if (!dryRun) {
    const { data: existing } = await admin
      .from("verify_flags")
      .select("question_id, category, field")
      .eq("review_status", "open")
      .in("question_id", activeIds);
    const seen = new Set(
      (existing ?? []).map((f) => `${f.question_id}|${f.category}|${f.field}`),
    );
    const rows: Array<Record<string, unknown>> = [];
    for (const item of perQuestion) {
      for (const flag of item.flags) {
        const category = dbCategory(flag.category);
        const key = `${item.question_id}|${category}|${flag.field}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          question_id: item.question_id,
          revision: item.revision,
          category,
          severity: flag.severity,
          field: flag.field.slice(0, 120),
          current_value: truncate(flag.current_value),
          suggested_value: truncate(flag.suggested_value),
          reason: truncate(`[${flag.category}] ${flag.reason}`, 600),
          model: MODEL,
          review_status: "open",
        });
      }
    }
    if (rows.length > 0) {
      const { error: insertError } = await admin.from("verify_flags").insert(rows);
      if (insertError) {
        await recordUsage();
        await releaseItems(admin, active, "flag_insert_failed", { countAttempt: false });
        report.status = "failed";
        report.error = "flag_insert_failed";
        return { ...finish(), results, flags: pendingFlags };
      }
    }
    for (let i = 0; i < perQuestion.length; i += 1) {
      const item = perQuestion[i];
      const deferred = deferredConfirm.get(i);
      if (deferred) {
        // Only this item goes back; the rest of the batch is finished.
        await admin
          .from("verify_queue")
          .update({
            state: "pending",
            locked_at: null,
            attempts: Math.max((active[i]?.attempts ?? 1) - 1, 0),
            confirm_failures: deferred.failures,
            rotated_at: new Date().toISOString(),
            last_error: `confirm_${deferred.reason}`.slice(0, 300),
          })
          .eq("question_id", item.question_id);
        continue;
      }
      await admin
        .from("verify_queue")
        .update({
          state: "done",
          locked_at: null,
          checked_at: new Date().toISOString(),
          checked_revision: item.revision,
          checked_fingerprint: item.fingerprint,
          confirm_failures: 0,
          model: MODEL,
          last_error: null,
        })
        .eq("question_id", item.question_id);
    }
  } else {
    // Dry run: report findings, leave the queue untouched for a real run but
    // rotate the item to the back so the next tick looks at new questions.
    await releaseItems(admin, active, "dry_run", { countAttempt: false, rotate: true });
    for (const [i, deferred] of deferredConfirm) {
      const item = perQuestion[i];
      if (!item) continue;
      await admin
        .from("verify_queue")
        .update({ confirm_failures: deferred.failures })
        .eq("question_id", item.question_id);
    }
  }

  await recordUsage();
  report.processed = perQuestion.length;
  report.flags = perQuestion.reduce((a, item) => a + item.flags.length, 0);
  report.needs_human = humanReasons.size;
  report.status = "done";

  perQuestion.forEach((item, i) => {
    results.push({
      ref: `q${i + 1}`,
      question_id: item.question_id,
      scope: item.scope,
      blind_choice: solveChosen.get(i) ?? null,
      confirmed_mismatch: confirmedMismatch.has(i),
      unconfirmed_mismatch: unconfirmedIdx.has(i),
      confirm_status: confirmStatus.get(i) ?? null,
      needs_human: humanReasons.has(item.question_id),
      flags: item.flags.map((f) => ({
        category: dbCategory(f.category),
        kind: f.category,
        severity: f.severity,
        field: f.field,
        reason: truncate(f.reason, 200),
      })),
    });
    for (const flag of item.flags) {
      pendingFlags.push({
        worker,
        question_id: item.question_id,
        category: dbCategory(flag.category),
        kind: flag.category,
        severity: flag.severity,
        field: flag.field,
        reason: truncate(flag.reason, 200),
      });
    }
  });

  return { ...finish(), results, flags: pendingFlags };
}

async function runConfirmProbe(
  admin: Admin,
  apiKeys: string[],
  ids: string[],
): Promise<{ results: Array<Record<string, unknown>>; cost_usd: number; requests: number }> {
  const { data: rows } = await admin
    .from("questions")
    .select("id, subject_id, type, status, body, options, answer, explanation, comprehension_id, revision")
    .in("id", ids);
  const byId = new Map<string, VerifyQuestion>();
  for (const row of rows ?? []) byId.set(String(row.id), row as VerifyQuestion);

  let prompt = 0;
  let output = 0;
  let requests = 0;
  let cost = 0;
  const results: Array<Record<string, unknown>> = [];

  let probeIndex = 0;
  for (const id of ids) {
    // Rotate keys so one exhausted daily quota does not fail the whole probe.
    const apiKey = apiKeys[probeIndex % apiKeys.length];
    probeIndex += 1;
    const q = byId.get(id);
    if (!q) {
      results.push({ question_id: id, choice: null, model: null, error: "not_found" });
      continue;
    }
    let choice: number | null = null;
    let used: string | null = null;
    let failure = "";
    let modelIdx = 0;
    for (const model of confirmModelOrder(CONFIRM_MODELS)) {
      // Spread the fallback models across keys as well.
      const key = apiKeys[(probeIndex + modelIdx) % apiKeys.length];
      modelIdx += 1;
      const outcome = await callGemini(
        key,
        model,
        SOLVE_SYSTEM,
        buildSolvePayload([q], {}, "c"),
        SOLVE_RESPONSE_SCHEMA,
        { thinkingLevel: CONFIRM_THINKING_LEVEL, maxOutputTokens: 2048 },
      );
      requests += 1;
      if (!outcome.ok) {
        failure += `${model}:${outcome.message}${outcome.quota ? " [" + outcome.quota + "]" : ""}; `;
        continue;
      }
      prompt += outcome.usage.prompt;
      output += outcome.usage.candidate + outcome.usage.thoughts;
      cost += estimateCostForModel(model, outcome.usage.prompt, outcome.usage.candidate + outcome.usage.thoughts);
      const parsed = parseSolveResponse(outcome.text, ["c1"]);
      if (!parsed) {
        failure = "invalid_output";
        continue;
      }
      choice = parsed.get("c1")?.chosen_option_id ?? null;
      used = model;
      break;
    }
    results.push({ question_id: id, choice, model: used, error: used ? null : failure.slice(0, 400) });
  }

  if (requests > 0) {
    await admin.rpc("verify_record_usage", {
      p_worker: 0,
      p_prompt: prompt,
      p_output: output,
      p_cost: Math.round(cost * 1_000_000) / 1_000_000,
      p_requests: requests,
    });
  }
  return { results, cost_usd: Math.round(cost * 1_000_000) / 1_000_000, requests };
}

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // Shared-secret header (fail closed when the secret is not configured).
  const expectedSecret = envGet("VERIFY_FUNCTION_SECRET");
  if (!expectedSecret) {
    console.error("[verify-questions] VERIFY_FUNCTION_SECRET is not configured");
    return json({ error: "not_configured", missing: "VERIFY_FUNCTION_SECRET" }, 503);
  }
  const supplied = String(req.headers.get("x-verify-secret") ?? "");
  if (!constantTimeEqual(supplied, expectedSecret)) {
    return json({ error: "unauthorized" }, 401);
  }
  const keys = parseKeyList(envGet("GEMINI_API_KEYS"));
  if (keys.length === 0) {
    console.error("[verify-questions] GEMINI_API_KEYS is not configured");
    return json({ error: "not_configured", missing: "GEMINI_API_KEYS" }, 503);
  }

  let requestedBatch = WORKER_BATCH_SIZE;
  let probeIds: string[] | null = null;
  let storeCronSecret = false;
  try {
    const body = await req.json();
    if (body && Number.isInteger(body.batch_size)) requestedBatch = Number(body.batch_size);
    if (body && body.store_cron_secret === true) storeCronSecret = true;
    if (body && Array.isArray(body.confirm_probe)) {
      probeIds = (body.confirm_probe as unknown[])
        .filter((v): v is string => typeof v === "string")
        .slice(0, 10);
    }
  } catch {
    // empty or non-JSON body: keep the default
  }
  const batchSize = Math.min(Math.max(requestedBatch, 1), 10);

  const admin = createClient(
    envGet("SUPABASE_URL"),
    envGet("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );

  // One-off setup: hand the function's own secret and URL to Vault so the
  // pg_cron job can call this function without the secret living in a file.
  if (storeCronSecret) {
    const url = `${envGet("SUPABASE_URL")}/functions/v1/verify-questions`;
    const { error } = await admin.rpc("verify_store_cron_secret", {
      p_secret: expectedSecret,
      p_url: url,
    });
    return json({ ok: !error, stored: !error, error: error?.message ?? null });
  }

  // Diagnostic: run only the confirmation model on these questions (no queue
  // claim, no flags written). Used to measure confirmation on real items.
  if (probeIds && probeIds.length > 0) {
    const probe = await runConfirmProbe(admin, keys, probeIds);
    return json({ ok: true, probe });
  }

  const startedAt = Date.now();

  // One tick at a time: claim_verify_tick stamps last_tick_at when the
  // configured interval has elapsed since the previous tick.
  const { data: tickGranted, error: tickError } = await admin.rpc("claim_verify_tick");
  if (tickError) {
    console.error(JSON.stringify({ evt: "verify_tick", error: "tick_gate_failed" }));
    return json({ error: "tick_gate_failed" }, 500);
  }
  if (tickGranted !== true) {
    console.log(JSON.stringify({ evt: "verify_tick", skipped: "interval" }));
    return json({ ok: true, skipped: "interval" });
  }

  const { data: config, error: configError } = await admin
    .from("verify_config")
    .select("dry_run, paused_until, tick_interval_seconds, cost_cap_usd, total_cost_usd")
    .eq("id", true)
    .single();
  if (configError || !config) return json({ error: "config_unavailable" }, 500);

  // Start every key's worker at the same time — parallel, not fallback.
  const settled = await Promise.allSettled(
    keys.map((key, index) => runWorker(admin, key, index, batchSize)),
  );

  const workers: WorkerReport[] = [];
  const results: Array<Record<string, unknown>> = [];
  const flags: Array<Record<string, unknown>> = [];
  settled.forEach((outcome, index) => {
    if (outcome.status === "fulfilled") {
      workers.push(outcome.value.report);
      results.push(...outcome.value.results);
      flags.push(...outcome.value.flags);
    } else {
      workers.push({
        worker: index,
        status: "failed",
        processed: 0,
        flags: 0,
        requests: 0,
        confirmed: 0,
        unconfirmed: 0,
        needs_human: 0,
        cost_usd: 0,
        elapsed_ms: 0,
        error: "worker_threw",
      });
    }
  });

  // One log line per worker, plus one tick summary line.
  for (const w of workers) {
    console.log(JSON.stringify({ evt: "verify_worker", tick_ms: Date.now() - startedAt, ...w }));
  }

  const usageTotal = workers.reduce<Usage>((acc, w) => {
    const u = w.usage ?? emptyUsage();
    return {
      prompt: acc.prompt + u.prompt,
      candidate: acc.candidate + u.candidate,
      thoughts: acc.thoughts + u.thoughts,
      total: acc.total + u.total,
    };
  }, emptyUsage());
  const cost = workers.reduce((a, w) => a + w.cost_usd, 0);

  const { data: after } = await admin
    .from("verify_config")
    .select("total_cost_usd, cost_cap_usd, key_state")
    .eq("id", true)
    .single();

  console.log(JSON.stringify({
    evt: "verify_tick",
    elapsed_ms: Date.now() - startedAt,
    processed: results.length,
    flags: flags.length,
    cost_usd: Math.round(cost * 1_000_000) / 1_000_000,
    total_cost_usd: after?.total_cost_usd ?? null,
    workers: workers.map((w) => `${w.worker}:${w.status}`).join(","),
  }));

  return json({
    ok: true,
    dry_run: config.dry_run === true,
    tick_interval_seconds: config.tick_interval_seconds,
    batch_size: batchSize,
    keys: keys.length,
    workers,
    usage: usageTotal,
    cost_usd: Math.round(cost * 1_000_000) / 1_000_000,
    total_cost_usd: after?.total_cost_usd ?? null,
    cost_cap_usd: after?.cost_cap_usd ?? null,
    key_state: after?.key_state ?? null,
    requests: workers.reduce((a, w) => a + w.requests, 0),
    processed: results.length,
    flags_count: flags.length,
    elapsed_ms: Date.now() - startedAt,
    results,
    flags,
  });
});
