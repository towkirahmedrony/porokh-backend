// Run: node --test supabase/functions/verify-questions/pipeline.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  allConfirmModelsPaused,
  confirmDisagreement,
  confirmFailureOutcome,
  confirmModelOrder,
  isVerifiableQuestion,
  MAX_CONFIRM_FAILURES,
  planBatch,
  unconfirmedFlag,
} from "./pipeline.ts";

const opt = (id: number, isCorrect = false) => ({
  id,
  text_bn: `ক${id}`,
  text_en: `A${id}`,
  isCorrect,
});

const question = (over: Record<string, unknown> = {}) => ({
  id: "q1",
  subject_id: "101",
  type: "mcq",
  status: "published",
  body: { text_bn: "প্রশ্ন?", text_en: "Question?" },
  options: [opt(1), opt(2, true), opt(3), opt(4)],
  answer: null,
  explanation: null,
  comprehension_id: null,
  revision: 1,
  ...over,
});

test("planBatch blind-solves text-only items and flags image items for a human", () => {
  const plain = question({ id: "plain" });
  const withImage = question({
    id: "img",
    body: { text_bn: "প্রশ্ন?", text_en: "Question?", image_url: "https://x/b.png" },
  });
  const plan = planBatch([plain, withImage], [false, false]);
  assert.deepEqual([...plan.humans], [1]);
  assert.deepEqual(plan.solve, [0]);
  assert.equal(plan.humanReasons.get("img")?.startsWith("question body has an image"), true);
  // human items are not asked for explanation/calculation verdicts
  assert.equal(plan.scopes.q1, "full");
  assert.equal(plan.scopes.q2, "typos_translation");
});

test("planBatch scopes a strongly verified item to typos_translation", () => {
  const plan = planBatch([question({ id: "a" }), question({ id: "b" })], [true, false]);
  assert.equal(plan.scopes.q1, "typos_translation");
  assert.equal(plan.scopes.q2, "full");
});

test("isVerifiableQuestion skips deleted and non-MCQ rows", () => {
  assert.equal(isVerifiableQuestion(question()), true);
  assert.equal(isVerifiableQuestion(question({ type: "written" })), false);
  assert.equal(isVerifiableQuestion(question({ deleted_at: "2026-12-29T00:00:00Z" })), false);
  assert.equal(isVerifiableQuestion(undefined), false);
});

test("confirmDisagreement needs a second model to disagree with the key", () => {
  const q = question(); // option 2 is the key
  assert.equal(confirmDisagreement(q, 2), false); // agrees with the key
  assert.equal(confirmDisagreement(q, 3), true); // also disagrees -> confirmed
  assert.equal(confirmDisagreement(q, null), false); // no answer -> unconfirmed
  assert.equal(confirmDisagreement(q, 9), false); // hallucinated id -> unconfirmed
});

test("a failed confirmation is deferred twice, then flagged unconfirmed", () => {
  assert.equal(MAX_CONFIRM_FAILURES, 3);
  assert.equal(confirmFailureOutcome(0), "defer");
  assert.equal(confirmFailureOutcome(1), "defer");
  assert.equal(confirmFailureOutcome(2), "flag_unconfirmed");
  assert.equal(confirmFailureOutcome(5), "flag_unconfirmed");
});

test("the unconfirmed flag is low severity and says so", () => {
  const base = {
    category: "answer_mismatch" as const,
    severity: "high" as const,
    field: "options",
    current_value: "3",
    suggested_value: "2",
    reason: "blind solve chose option 3; stored key says 2",
  };
  const flag = unconfirmedFlag(base, 3);
  assert.equal(flag.severity, "low");
  assert.match(flag.reason, /^unconfirmed after 3 failed confirmations/);
  assert.match(flag.reason, /stored key says 2/);
});

test("confirm model order drops blanks and keeps the fallback", () => {
  assert.deepEqual(confirmModelOrder(["a", "", "b"]), ["a", "b"]);
  assert.deepEqual(confirmModelOrder([]), []);
});

test("all confirm models paused -> mismatch is flagged unconfirmed now", () => {
  const now = Date.UTC(2026, 11, 29, 12, 0, 0);
  const models = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash"];
  assert.equal(allConfirmModelsPaused(models, {}, now), false);
  assert.equal(
    allConfirmModelsPaused(models, { "gemini-3.8-flash": now + 1000 }, now),
    false,
  );
  const all = Object.fromEntries(models.map((m) => [m, now + 1000]));
  assert.equal(allConfirmModelsPaused(models, all, now), true);
  assert.equal(allConfirmModelsPaused([], all, now), false);
});

test("unconfirmed flag can carry a reason note", () => {
  const base = {
    category: "answer_mismatch" as const,
    severity: "high" as const,
    field: "options",
    reason: "blind solve chose option 3; stored key says 2",
  };
  const flag = unconfirmedFlag(base, 0, "confirm quota exhausted");
  assert.equal(flag.severity, "low");
  assert.match(flag.reason, /^unconfirmed \(confirm quota exhausted\)/);
});
