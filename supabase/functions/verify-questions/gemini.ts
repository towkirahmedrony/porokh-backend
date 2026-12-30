// Pure helpers for Gemini quota/429 handling, key parsing and cost. No Deno
// APIs here, so everything is unit-testable with node --test.

export type RateLimitVerdict = { daily: boolean; pauseUntil?: string };

/**
 * Gemini free-tier daily quotas reset at midnight Pacific time, not UTC.
 * Returns the UTC instant of the next Pacific midnight after nowMs.
 */
export function nextPacificMidnightMs(nowMs: number): number {
  const dateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const timeFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const tomorrow = dateFmt.format(new Date(nowMs + 24 * 3600 * 1000));
  const base = Math.floor(nowMs / 3_600_000) * 3_600_000;
  for (let h = -12; h < 36; h += 1) {
    const t = base + h * 3_600_000;
    const s = timeFmt.format(new Date(t)).replace(",", "");
    if (s.startsWith(tomorrow) && / 00:00$/.test(s)) return t;
  }
  return nowMs + 24 * 3600 * 1000;
}

/**
 * Reads a Gemini 429 body and works out whether the daily quota is exhausted
 * and when it resets (RetryInfo.retryDelay when present, else next UTC midnight).
 * A per-minute 429 is NOT a daily quota pause.
 */
export function interpretRateLimit(
  status: number,
  bodyText: string,
  nowMs: number,
): RateLimitVerdict {
  if (status !== 429) return { daily: false };
  const dailySignal = /PerDay|per[\s_-]?day|daily/i.test(bodyText);
  if (!dailySignal) return { daily: false };
  let delaySeconds: number | null = null;
  const m = bodyText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (m) delaySeconds = Math.ceil(Number(m[1]));
  const when = delaySeconds !== null
    ? new Date(nowMs + delaySeconds * 1000)
    : new Date(nextPacificMidnightMs(nowMs));
  return { daily: true, pauseUntil: when.toISOString() };
}

export type QuotaInfo = {
  daily: boolean;
  /** Always set: the moment this key may be used again. */
  pauseUntil: string;
  quotaId?: string;
  quotaValue?: string;
};

/**
 * Full 429 interpretation for one key: how long to pause it and, when Google
 * states them, the real quota id/value that was hit (stored in key_state so
 * the project's actual limits can be reported).
 */
export function parseQuotaFrom429(
  status: number,
  bodyText: string,
  nowMs: number,
): QuotaInfo {
  const daily = /PerDay|per[\s_-]?day|daily/i.test(bodyText);
  const delayMatch = bodyText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  const delaySeconds = delayMatch ? Math.ceil(Number(delayMatch[1])) : null;
  let pauseMs: number;
  if (daily) {
    pauseMs = delaySeconds !== null
      ? nowMs + delaySeconds * 1000
      : nextPacificMidnightMs(nowMs);
  } else {
    pauseMs = nowMs + (delaySeconds !== null ? delaySeconds * 1000 : 60_000);
  }
  const quotaId = bodyText.match(/"quotaId"\s*:\s*"([^"]+)"/)?.[1];
  const quotaValue = bodyText.match(/"quotaValue"\s*:\s*"?(\d+)"?/)?.[1];
  return {
    daily: status === 429 ? daily : false,
    pauseUntil: new Date(pauseMs).toISOString(),
    quotaId,
    quotaValue,
  };
}

/** GEMINI_API_KEYS is a comma-separated list; empty entries are dropped. */
export function parseKeyList(raw: string): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// Paid-tier prices in USD per 1M tokens (aistudio.google.com/docs/pricing,
// checked 2026-12-29). Output price includes thinking tokens.
// gemini-3.5-flash-lite: $0.30 in / $2.50 out.
// gemini-3.8-flash:      $0.75 in / $3.75 out (the 3.x Flash lines double on
// 2027-01-01 - raise these constants then).
export const SOLVE_MODEL = "gemini-3.5-flash-lite";
export const CONFIRM_MODEL = "gemini-3.8-flash";
/** Confirmation models, strongest first; the next one is tried when one is unavailable. */
export const CONFIRM_MODELS: string[] = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
];
export const INPUT_USD_PER_MTOK = 0.3;
export const OUTPUT_USD_PER_MTOK = 2.5;
export const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  [SOLVE_MODEL]: { input: INPUT_USD_PER_MTOK, output: OUTPUT_USD_PER_MTOK },
  [CONFIRM_MODEL]: { input: 0.75, output: 3.75 },
  // gemini-3.6-flash: $0.75 / $3.75 through 2026-12-31, then $1.50 / $7.50.
  "gemini-3.6-flash": { input: 0.75, output: 3.75 },
  // gemini-3.5-flash: $1.50 / $7.50.
  "gemini-3.5-flash": { input: 1.5, output: 7.5 },
};

// Gemini 3.5 Flash-Lite paid tier (kept for callers that pass no model).

export function estimateCostUsd(promptTokens: number, outputTokens: number): number {
  const cost =
    (Math.max(promptTokens, 0) * INPUT_USD_PER_MTOK +
      Math.max(outputTokens, 0) * OUTPUT_USD_PER_MTOK) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Cost of one request against a specific model, using MODEL_PRICES. */
export function estimateCostForModel(
  model: string,
  promptTokens: number,
  outputTokens: number,
): number {
  const price = MODEL_PRICES[model] ?? MODEL_PRICES[SOLVE_MODEL];
  const cost =
    (Math.max(promptTokens, 0) * price.input +
      Math.max(outputTokens, 0) * price.output) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Milliseconds a worker must wait before it may reserve another request. */
export function rateWaitMs(
  windowStartMs: number | null,
  count: number,
  limitPerMinute: number,
  nowMs: number,
): number {
  if (limitPerMinute <= 0) return 0;
  if (windowStartMs === null) return 0;
  const elapsed = nowMs - windowStartMs;
  if (elapsed >= 60_000) return 0;
  if (count < limitPerMinute) return 0;
  return 60_000 - elapsed;
}

/** True when enough time passed since the previous tick (interval 0 = always). */
export function tickAllowed(
  lastTickMs: number | null,
  intervalSeconds: number,
  nowMs: number,
): boolean {
  if (!lastTickMs) return true;
  if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) return true;
  return nowMs - lastTickMs >= intervalSeconds * 1000;
}
