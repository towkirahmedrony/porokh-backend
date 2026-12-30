// Run: node --test supabase/functions/verify-questions/payload.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCheckPayload,
  buildSolvePayload,
  checkFlagsFromModel,
  parseCheckResponse,
  parseSolveResponse,
  solveFlagsFromModel,
  normalizeTypoField,
} from "./payload.ts";

const q = (i: number) => ({
  id: `id-${i}`,
  subject_id: "101",
  type: "mcq",
  status: "published",
  body: { text_bn: `প্রশ্ন ${i}`, text_en: `Question ${i}` },
  options: [
    { id: 1, text_bn: "ক", text_en: "A", isCorrect: false },
    { id: 2, text_bn: "খ", text_en: "B", isCorrect: true },
  ],
  answer: { correct_option: 2 },
  explanation: { bn: "SECRET_EXPLANATION_BN", en: "SECRET_EXPLANATION_EN" },
  comprehension_id: null,
  revision: 1,
});

test("solve payload never contains isCorrect, answer or explanation", () => {
  const payload = buildSolvePayload([q(1), q(2)]);
  const text = JSON.stringify(payload);
  assert.ok(!text.includes("isCorrect"));
  assert.ok(!text.includes("SECRET_EXPLANATION"));
  assert.ok(!text.includes("correct_option"));
  assert.ok(!text.includes('"answer"'));
  assert.ok(text.includes("প্রশ্ন 1"));
  assert.ok(text.includes("Question 2"));
  // refs are opaque labels, never question ids
  assert.ok(!text.includes("id-1"));
});

test("check payload carries explanation and key for the explanation check", () => {
  const payload = buildCheckPayload([q(1)], { q1: "full" });
  const text = JSON.stringify(payload);
  assert.ok(text.includes("SECRET_EXPLANATION_EN"));
  assert.ok(text.includes("correct_option_id"));
  assert.ok(text.includes('"full"'));
});

test("check payload marks strong-verifier questions as typos_translation only", () => {
  const payload = buildCheckPayload([q(1), q(2)], {
    q1: "typos_translation",
    q2: "full",
  });
  const text = JSON.stringify(payload);
  assert.ok(text.includes("typos_translation"));
  // and omits the explanation for the scoped question, in code not prompt
  const parsed = JSON.parse(text) as { questions: Array<Record<string, unknown>> };
  assert.equal(parsed.questions[0].scope, "typos_translation");
  assert.equal(parsed.questions[0].explanation, undefined);
});

test("parseSolveResponse accepts a valid payload", () => {
  const body = JSON.stringify({
    results: [
      { ref: "q1", chosen_option_id: 2, working: "" },
      { ref: "q2", chosen_option_id: null, working: "uncertain" },
    ],
  });
  const out = parseSolveResponse(body, ["q1", "q2"]);
  assert.ok(out);
  assert.equal(out.get("q1")?.chosen_option_id, 2);
  assert.equal(out.get("q2")?.chosen_option_id, null);
});

test("parseSolveResponse rejects invalid or incomplete output", () => {
  assert.equal(parseSolveResponse("not json", ["q1"]), null);
  assert.equal(parseSolveResponse('{"results":[]}', ["q1"]), null);
  assert.equal(
    parseSolveResponse(
      JSON.stringify({ results: [{ ref: "q1", chosen_option_id: "two" }] }),
      ["q1"],
    ),
    null,
  );
  assert.equal(
    parseSolveResponse(
      JSON.stringify({
        results: [{ ref: "q1", chosen_option_id: 1.5 }],
      }),
      ["q1"],
    ),
    null,
  );
});

test("parseCheckResponse requires the structured booleans", () => {
  const valid = {
    ref: "q1",
    typos: [{ field: "body", lang: "bn", excerpt: "ভুল", suggestion: "শুদ্ধ" }],
    translation_issues: [],
    explanation_agrees: false,
    explanation_detail: "explanation argues for option 2",
    calculation_correct: true,
    calculation_detail: "",
  };
  const parsed = parseCheckResponse(JSON.stringify({ results: [valid] }), ["q1"]);
  assert.ok(parsed);
  assert.equal(parsed.get("q1")?.typos.length, 1);
  assert.equal(parsed.get("q1")?.explanation_agrees, false);
  assert.equal(parseCheckResponse("nope", ["q1"]), null);
  assert.equal(parseCheckResponse(JSON.stringify({ results: [] }), ["q1"]), null);
  // Missing boolean -> invalid, never a pass.
  const missingBool = { ...valid } as Record<string, unknown>;
  delete missingBool.explanation_agrees;
  assert.equal(parseCheckResponse(JSON.stringify({ results: [missingBool] }), ["q1"]), null);
  const stringBool = { ...valid, calculation_correct: "yes" };
  assert.equal(parseCheckResponse(JSON.stringify({ results: [stringBool] }), ["q1"]), null);
});

test("code decides explanation/calculation flags from the booleans", () => {
  const base = {
    ref: "q1",
    typos: [],
    translation_issues: [],
    explanation_agrees: true,
    explanation_detail: "",
    calculation_correct: true,
    calculation_detail: "",
  };
  assert.deepEqual(checkFlagsFromModel(base, "full"), []);
  // detail text alone never creates a flag when the verdict says all is fine
  assert.deepEqual(
    checkFlagsFromModel({ ...base, explanation_detail: "looks wrong", calculation_detail: "hmm" }, "full"),
    [],
  );
  const bad = checkFlagsFromModel(
    {
      ...base,
      explanation_agrees: false,
      explanation_detail: "explanation picks option 2, key is option 3",
      calculation_correct: false,
      calculation_detail: "2+2=5",
    },
    "full",
  );
  assert.ok(bad.some((f) => f.category === "explanation_contradiction"));
  assert.ok(bad.some((f) => f.category === "calculation_error"));
});

test("model result maps to flags and strong scope drops explanation/calculation", () => {
  const model = {
    ref: "q1",
    typos: [{ field: "body", lang: "bn" as const, excerpt: "x", suggestion: "y" }],
    translation_issues: [{ field: "body", problem: "mismatch" }],
    explanation_agrees: false,
    explanation_detail: "contradicts",
    calculation_correct: false,
    calculation_detail: "2+2=5",
  };
  const full = checkFlagsFromModel(model, "full");
  assert.ok(full.some((f) => f.category === "typo"));
  assert.ok(full.some((f) => f.category === "translation_mismatch"));
  assert.ok(full.some((f) => f.category === "explanation_contradiction"));
  assert.ok(full.some((f) => f.category === "calculation_error"));
  const scoped = checkFlagsFromModel(model, "typos_translation");
  assert.ok(!scoped.some((f) => f.category === "explanation_contradiction"));
  assert.ok(!scoped.some((f) => f.category === "calculation_error"));
  assert.ok(scoped.some((f) => f.category === "typo"));
  assert.ok(scoped.some((f) => f.category === "translation_mismatch"));
});

test("solve result maps to answer_mismatch through checks.compareSolve", () => {
  const question = q(1);
  const ok = solveFlagsFromModel(question, { ref: "q1", chosen_option_id: 2, working: "" });
  assert.deepEqual(ok, []);
  const bad = solveFlagsFromModel(question, { ref: "q1", chosen_option_id: 1, working: "" });
  assert.equal(bad.length, 1);
  assert.equal(bad[0].category, "answer_mismatch");
});

test("typo field names stay inside the body/explanation/options vocabulary", () => {
  assert.equal(normalizeTypoField("body", "bn"), "body.text_bn");
  assert.equal(normalizeTypoField("explanation", "en"), "explanation.text_en");
  assert.equal(normalizeTypoField("options", "bn"), "options.text_bn");
  assert.equal(normalizeTypoField("text_bn", "bn"), "body.text_bn");
  assert.equal(normalizeTypoField("nonsense", "en"), "body.text_en");
});

test("solve payload carries the passage for a comprehension question", () => {
  const passage = "When we think of intelligent members of the animal kingdom...";
  const question = { ...q(1), comprehension_id: "c-1" };
  const payload = buildSolvePayload([question], { "id-1": passage });
  assert.equal(payload.questions[0].passage, passage);
  // no comprehension -> no passage field at all
  const plain = buildSolvePayload([q(2)], {});
  assert.equal(plain.questions[0].passage, undefined);
});

test("check payload carries the passage too", () => {
  const passage = "Passage text";
  const question = { ...q(1), comprehension_id: "c-1" };
  const payload = buildCheckPayload([question], { q1: "full" }, { "id-1": passage });
  assert.equal(payload.questions[0].passage, passage);
});

test("solve payload reads a JSON-string body instead of sending blanks", () => {
  const question = {
    ...q(1),
    body: JSON.stringify({ text_bn: "প্রশ্ন ১", text_en: "Question 1", image_url: null }),
  };
  const payload = buildSolvePayload([question]);
  assert.equal(payload.questions[0].body_bn, "প্রশ্ন ১");
  assert.equal(payload.questions[0].body_en, "Question 1");
});

test("solve payload refs follow the requested prefix", () => {
  const solveBatch = buildSolvePayload([q(1), q(2)], {}, "s");
  assert.deepEqual(solveBatch.questions.map((x) => x.ref), ["s1", "s2"]);
  const confirmBatch = buildSolvePayload([q(3)], {}, "c");
  assert.deepEqual(confirmBatch.questions.map((x) => x.ref), ["c1"]);
  const checkBatch = buildCheckPayload([q(1)], { q1: "full" });
  assert.deepEqual(checkBatch.questions.map((x) => x.ref), ["q1"]);
});
