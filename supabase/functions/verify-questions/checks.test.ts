// Run: node --test supabase/functions/verify-questions/checks.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  checkStructure,
  compareSolve,
  dbCategory,
  filterModelFlags,
  extractAnswerIds,
  isIntentionalErrorItem,
  isSingleLanguage,
  latexIssues,
  keyIds,
  needsHuman,
  normalizeForDup,
  parseBody,
  parseOptions,
} from "./checks.ts";

const opt = (id: number, bn: string, en: string, isCorrect = false) => ({
  id,
  text_bn: bn,
  text_en: en,
  isCorrect,
});

const baseQuestion = (over: Record<string, unknown> = {}) => ({
  id: "q1",
  subject_id: "101",
  type: "mcq",
  status: "published",
  body: { text_bn: "প্রশ্ন?", text_en: "Question?" },
  options: [
    opt(1, "ক", "A"),
    opt(2, "খ", "B", true),
    opt(3, "গ", "C"),
    opt(4, "ঘ", "D"),
  ],
  answer: { correct_option: 2 },
  explanation: { bn: "ব্যাখ্যা", en: "Explanation" },
  comprehension_id: null,
  revision: 1,
  ...over,
});

test("valid question yields no structural flags", () => {
  assert.deepEqual(checkStructure(baseQuestion()), []);
});

test("parseOptions tolerates a JSON-encoded string and junk", () => {
  const json = JSON.stringify([opt(1, "ক", "A", true), opt(2, "খ", "B")]);
  assert.equal(parseOptions(json).length, 2);
  assert.deepEqual(parseOptions(null), []);
  assert.deepEqual(parseOptions("not json"), []);
});

test("normalizeForDup collapses whitespace, zero-width and case", () => {
  assert.equal(normalizeForDup("  A\u200b  B  "), "a b");
  assert.equal(normalizeForDup("Answer."), normalizeForDup("answer."));
});

test("duplicate option text is flagged", () => {
  const q = baseQuestion({
    options: [
      opt(1, "ক", "A", true),
      opt(2, "ক", "A"),
      opt(3, "গ", "C"),
      opt(4, "ঘ", "D"),
    ],
  });
  const flags = checkStructure(q);
  assert.ok(flags.some((f) => f.category === "duplicate_option"));
});

test("empty option text is flagged", () => {
  const q = baseQuestion({
    options: [
      opt(1, "ক", "A", true),
      opt(2, "   ", ""),
      opt(3, "গ", "C"),
      opt(4, "ঘ", "D"),
    ],
  });
  const flags = checkStructure(q);
  assert.ok(flags.some((f) => f.category === "empty_option"));
});

test("fewer than two options is flagged", () => {
  const q = baseQuestion({ options: [opt(1, "ক", "A", true)] });
  assert.ok(checkStructure(q).some((f) => f.category === "option_count"));
});

test("missing body text is flagged", () => {
  const q = baseQuestion({ body: { text_bn: "", text_en: "" } });
  assert.ok(checkStructure(q).some((f) => f.category === "missing_text"));
});

test("key: two correct options is flagged", () => {
  const q = baseQuestion({
    options: [
      opt(1, "ক", "A", true),
      opt(2, "খ", "B", true),
      opt(3, "গ", "C"),
      opt(4, "ঘ", "D"),
    ],
    answer: null,
  });
  assert.ok(checkStructure(q).some((f) => f.category === "key_mismatch"));
});

test("key: no correct option is flagged", () => {
  const q = baseQuestion({
    options: [opt(1, "ক", "A"), opt(2, "খ", "B")],
    answer: null,
  });
  assert.ok(checkStructure(q).some((f) => f.category === "key_mismatch"));
});

test("key: answer number disagreeing with isCorrect is flagged", () => {
  const q = baseQuestion({ answer: { correct_option: 3 } });
  assert.ok(checkStructure(q).some((f) => f.category === "key_mismatch"));
});

test("key: answer object agreeing with isCorrect passes", () => {
  assert.equal(keyIds(baseQuestion())[0], 2);
  assert.deepEqual(extractAnswerIds({ correct_option: 2 }), [2]);
  assert.deepEqual(extractAnswerIds(2), [2]);
  assert.deepEqual(extractAnswerIds(null), []);
});

test("broken latex: unbalanced dollar, parens and environments", () => {
  assert.deepEqual(latexIssues("$x = 1$"), []);
  assert.deepEqual(latexIssues("cost is \\$5"), []);
  assert.deepEqual(latexIssues("\\(x+1\\)"), []);
  assert.ok(latexIssues("$x = 1").includes("unbalanced_dollar"));
  assert.ok(latexIssues("\\(x+1").includes("unbalanced_paren_math"));
  assert.ok(
    latexIssues("\\begin{matrix} a & b").includes("unbalanced_environment"),
  );
  assert.deepEqual(
    latexIssues("\\begin{matrix} a & b \\end{matrix}"),
    [],
  );
});

test("broken latex in an option or explanation is flagged", () => {
  const q = baseQuestion({
    options: [opt(1, "$H_2O", "A", true), opt(2, "খ", "B")],
  });
  assert.ok(checkStructure(q).some((f) => f.category === "broken_latex"));
  const q2 = baseQuestion({
    explanation: { bn: "ব্যাখ্যা", en: "see $x" },
  });
  assert.ok(checkStructure(q2).some((f) => f.category === "broken_latex"));
});

test("missing stimulus: comprehension id with empty body is flagged", () => {
  const q = baseQuestion({ comprehension_id: "c1" });
  const flags = checkStructure(q, { comprehensionBody: null });
  assert.ok(flags.some((f) => f.category === "missing_stimulus"));
});

test("missing stimulus: ref in body with no comprehension is flagged", () => {
  const q = baseQuestion({
    body: { text_bn: "উদ্দীপক অনুসারে উত্তর দাও", text_en: "Answer per the passage" },
  });
  assert.ok(
    checkStructure(q).some((f) => f.category === "missing_stimulus"),
  );
});

test("comprehension present is not flagged", () => {
  const q = baseQuestion({ comprehension_id: "c1" });
  assert.deepEqual(checkStructure(q, { comprehensionBody: "some text" }), []);
});

// --- comparison with the stored key (blind solve) ---

test("compareSolve: model pick matching the key yields no flag", () => {
  assert.equal(compareSolve(baseQuestion(), 2), null);
});

test("compareSolve: model pick disagreeing yields answer_mismatch", () => {
  const flag = compareSolve(baseQuestion(), 3);
  assert.ok(flag);
  assert.equal(flag.category, "answer_mismatch");
  assert.equal(flag.field, "options");
  assert.match(flag.reason, /3/);
});

test("compareSolve: model unable to choose is not a defect", () => {
  assert.equal(compareSolve(baseQuestion(), null), null);
});

// --- english-subject rules and intentional-error suppression ---

test("single-language question: identical bn/en text produces no translation flag", () => {
  const q = baseQuestion({
    subject_id: "english",
    body: { text_bn: "Choose the correct word.", text_en: "Choose the correct word." },
    options: [
      opt(1, "go", "go"),
      opt(2, "goes", "goes", true),
    ],
    answer: null,
  });
  assert.equal(isSingleLanguage(q), true);
  const kept = filterModelFlags(q, [
    { category: "translation_mismatch", field: "body", reason: "identical" },
  ]);
  assert.deepEqual(kept, []);
});

test("non-english subject: translation mismatch from model is kept", () => {
  const q = baseQuestion({
    body: { text_bn: "প্রশ্ন?", text_en: "Different?" },
  });
  const kept = filterModelFlags(q, [
    { category: "translation_mismatch", field: "body", reason: "mismatch" },
  ]);
  assert.equal(kept.length, 1);
});

test("find-the-error item: typo flags are suppressed (intentional errors)", () => {
  const q = baseQuestion({
    subject_id: "english",
    body: {
      text_bn: "Identify the part of the sentence that contains an error.",
      text_en: "Identify the part of the sentence that contains an error.",
    },
  });
  assert.equal(isIntentionalErrorItem(q), true);
  const kept = filterModelFlags(q, [
    { category: "typo", field: "body.text_en", reason: "spelling" },
  ]);
  assert.equal(kept.length, 0);
});

test("ordinary english item: a real typo is still flagged", () => {
  const q = baseQuestion({
    subject_id: "english",
    body: { text_bn: "Who wrote this book?", text_en: "Who wrote this book?" },
  });
  assert.equal(isIntentionalErrorItem(q), false);
  const kept = filterModelFlags(q, [
    { category: "typo", field: "body.text_en", reason: "writen -> written" },
  ]);
  assert.equal(kept.length, 1);
});

test("bangla grammar subject 102 find-the-error item suppresses typos", () => {
  const q = baseQuestion({
    subject_id: "102",
    body: { text_bn: "নিচের কোন বাক্যটি শুদ্ধ?", text_en: "Which sentence is correct?" },
  });
  assert.equal(isIntentionalErrorItem(q), true);
  assert.equal(
    filterModelFlags(q, [{ category: "typo", field: "options.text_bn", reason: "বানান" }])
      .length,
    0,
  );
});

test("non-grammar subject is never treated as an intentional-error item", () => {
  const q = baseQuestion({
    subject_id: "174",
    body: { text_bn: "ভুল উত্তরটি চিহ্নিত কর", text_en: "Mark the wrong answer" },
  });
  assert.equal(isIntentionalErrorItem(q), false);
  assert.equal(
    filterModelFlags(q, [{ category: "typo", field: "body.text_bn", reason: "বানান" }]).length,
    1,
  );
});

test("translation mismatch on a bilingual item is kept", () => {
  const q = baseQuestion({
    subject_id: "english",
    body: { text_bn: "Choose the correct word.", text_en: "Choose the correct word." },
  });
  // default options are bn/en pairs, so the item is not single-language
  assert.equal(isSingleLanguage(q), false);
  const kept = filterModelFlags(q, [
    { category: "translation_mismatch", field: "body", reason: "mismatch" },
  ]);
  assert.equal(kept.length, 1);
});

test("parseBody decodes a JSON-string body and its image", () => {
  const raw = JSON.stringify({ text_bn: "প্রশ্ন?", text_en: "Q?", image_url: "https://x/i.png" });
  assert.deepEqual(parseBody(raw), {
    text_bn: "প্রশ্ন?",
    text_en: "Q?",
    image_url: "https://x/i.png",
  });
  assert.deepEqual(parseBody("not json"), { text_bn: "", text_en: "", image_url: null });
});

test("string-encoded body no longer raises a false missing_text", () => {
  const q = baseQuestion({
    body: JSON.stringify({ text_bn: "প্রশ্ন?", text_en: "Question?", image_url: null }),
  });
  assert.deepEqual(checkStructure(q), []);
});

test("needsHuman: body image, option image and attached media", () => {
  assert.equal(needsHuman(baseQuestion()), null);
  assert.ok(
    needsHuman(baseQuestion({ body: { text_bn: "ক", text_en: "A", image_url: "https://x/b.png" } })),
  );
  assert.ok(
    needsHuman(baseQuestion({
      options: [
        { id: 1, text_bn: "ক", text_en: "A", image_url: "https://x/o.png", isCorrect: true },
        { id: 2, text_bn: "খ", text_en: "B" },
      ],
      answer: null,
    })),
  );
  assert.ok(needsHuman(baseQuestion({ media_id: "11111111-1111-1111-1111-111111111111" })));
});

test("compareSolve ignores an option id that does not exist", () => {
  // options are 1..4; 5 is a hallucinated id, not evidence of a wrong key
  assert.equal(compareSolve(baseQuestion(), 5), null);
  assert.equal(compareSolve(baseQuestion(), 0), null);
});

test("non-english subject: typo flags are kept", () => {
  const q = baseQuestion();
  const kept = filterModelFlags(q, [
    { category: "typo", field: "body.text_bn", reason: "spelling" },
  ]);
  assert.equal(kept.length, 1);
});

test("every check kind maps onto a verify_flags.category value", () => {
  const allowed = new Set([
    "typo",
    "translation",
    "calculation",
    "answer_mismatch",
    "option_issue",
    "latex",
    "explanation",
    "missing_stimulus",
    "other",
  ]);
  for (const category of [
    "missing_text",
    "option_count",
    "empty_option",
    "duplicate_option",
    "key_mismatch",
    "broken_latex",
    "missing_stimulus",
    "typo",
    "translation_mismatch",
    "calculation_error",
    "answer_mismatch",
    "explanation_contradiction",
  ] as const) {
    assert.ok(allowed.has(dbCategory(category)), category);
  }
});

test("numeric answer mismatch is low severity and marked needs second check", () => {
  const q = baseQuestion({
    options: [
      opt(1, "০.৭০", "0.70"),
      opt(2, "৭.০", "7.0", true),
      opt(3, "০.৬৩", "0.63"),
      opt(4, "৬.৩", "6.3"),
    ],
    answer: null,
  });
  const flag = compareSolve(q, 1);
  assert.ok(flag);
  assert.equal(flag.severity, "low");
  assert.match(flag.reason, /^needs second check \(numeric\)/);
});

test("non-numeric answer mismatch stays high", () => {
  const flag = compareSolve(baseQuestion(), 3);
  assert.ok(flag);
  assert.equal(flag.severity, "high");
  assert.ok(!flag.reason.includes("needs second check"));
});

test("algebraic options are not treated as numeric", () => {
  const q = baseQuestion({
    options: [opt(1, "n − 1", "n − 1", true), opt(2, "n − 2", "n − 2")],
    answer: null,
  });
  const flag = compareSolve(q, 2);
  assert.ok(flag);
  assert.equal(flag.severity, "high");
});
