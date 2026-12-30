// Model request/response plumbing. The blind-solve payload is built from a
// whitelist (body + option text) so the key and explanation cannot leak into
// the solving step; the check payload is a separate request that does include
// them. Anything malformed here becomes a failure, never a pass.

import {
  compareSolve,
  parseBody,
  parseOptions,
  type Flag,
  type FlagCategory,
  type VerifyQuestion,
} from "./checks.ts";

export type StepScope = "full" | "typos_translation";

type SolveModelQuestion = {
  ref: string;
  body_bn: string;
  body_en: string;
  passage?: string;
  options: Array<{ id: number; text_bn: string; text_en: string }>;
};

type CheckModelQuestion = {
  ref: string;
  scope: StepScope;
  body_bn: string;
  body_en: string;
  passage?: string;
  options: Array<{ id: number; text_bn: string; text_en: string }>;
  correct_option_ids: number[];
  explanation?: { bn: string; en: string };
};

export type SolveModelResult = {
  ref: string;
  chosen_option_id: number | null;
  working: string;
};

export type CheckModelResult = {
  ref: string;
  typos: Array<{ field: string; lang: "bn" | "en"; excerpt: string; suggestion: string }>;
  translation_issues: Array<{ field: string; problem: string }>;
  /** Required structured verdicts: the model answers booleans, code decides flags. */
  explanation_agrees: boolean;
  explanation_detail: string;
  calculation_correct: boolean;
  calculation_detail: string;
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");

const refFor = (index: number, prefix = "q"): string => `${prefix}${index + 1}`;

/**
 * Solving payload: ONLY the stem, the passage it belongs to and the option
 * text. No key, no explanation.
 */
export function buildSolvePayload(
  questions: VerifyQuestion[],
  /** Question id -> comprehension body, for questions that belong to a passage. */
  stimuli: Record<string, string | null> = {},
  /** Ref prefix: the solve batch, the confirm batch and the check batch each use their own. */
  refPrefix = "q",
): {
  task: string;
  questions: SolveModelQuestion[];
} {
  return {
    task:
      "Solve each multiple-choice question independently. For each question pick the " +
      "single option id you believe is correct. If you genuinely cannot tell, use null. " +
      "When a passage is given, answer from that passage. " +
      "Use the working field only for arithmetic that the question requires.",
    questions: questions.map((q, i) => {
      const body = parseBody(q.body);
      const passage = q.comprehension_id ? text(stimuli[q.id]) : "";
      const entry: SolveModelQuestion = {
        ref: refFor(i, refPrefix),
        body_bn: body.text_bn,
        body_en: body.text_en,
        options: parseOptions(q.options).map((o) => ({
          id: o.id,
          text_bn: text(o.text_bn),
          text_en: text(o.text_en),
        })),
      };
      if (passage) entry.passage = passage;
      return entry;
    }),
  };
}

/**
 * Check payload: separate request that may see the key and explanation, used
 * only for typos, translation, explanation-contradiction and calculation.
 * Scoped (strong-verifier) questions carry no explanation at all in code.
 */
export function buildCheckPayload(
  questions: VerifyQuestion[],
  scopes: Record<string, StepScope>,
  stimuli: Record<string, string | null> = {},
): { task: string; questions: CheckModelQuestion[] } {
  return {
    task:
      "Check each question. typos: spelling errors with the exact excerpt and its " +
      "correction. translation_issues: text_bn and text_en genuinely disagree in " +
      "meaning. explanation_agrees: true when the explanation supports the correct " +
      "option, false only when it contradicts it or argues for a different option. " +
      "calculation_correct: true when every number in the stem, options and " +
      "explanation is arithmetically right, false only when a calculation is actually " +
      "wrong (correct working must be true). Put a short quoted justification in " +
      "explanation_detail / calculation_detail when the verdict is false; leave them " +
      "empty otherwise. Empty arrays mean no issue. When scope is typos_translation " +
      "only typos and translation_issues count; still set both booleans to true.",
    questions: questions.map((q, i) => {
      const ref = refFor(i);
      const scope = scopes[ref] ?? "full";
      const body = parseBody(q.body);
      const passage = q.comprehension_id ? text(stimuli[q.id]) : "";
      const entry: CheckModelQuestion = {
        ref,
        scope,
        body_bn: body.text_bn,
        body_en: body.text_en,
        options: parseOptions(q.options).map((o) => ({
          id: o.id,
          text_bn: text(o.text_bn),
          text_en: text(o.text_en),
        })),
        correct_option_ids: parseOptions(q.options)
          .filter((o) => o.isCorrect === true)
          .map((o) => o.id),
      };
      if (passage) entry.passage = passage;
      if (scope === "full") {
        entry.explanation = {
          bn: text(q.explanation?.bn),
          en: text(q.explanation?.en),
        };
      }
      return entry;
    }),
  };
}

export const SOLVE_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    results: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          ref: { type: "STRING" },
          chosen_option_id: { type: "INTEGER", nullable: true },
          working: { type: "STRING" },
        },
        required: ["ref", "chosen_option_id"],
      },
    },
  },
  required: ["results"],
} as const;

export const CHECK_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    results: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          ref: { type: "STRING" },
          typos: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                field: { type: "STRING", enum: ["body", "explanation", "options"] },
                lang: { type: "STRING", enum: ["bn", "en"] },
                excerpt: { type: "STRING" },
                suggestion: { type: "STRING" },
              },
              required: ["field", "lang", "excerpt", "suggestion"],
            },
          },
          translation_issues: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                field: { type: "STRING" },
                problem: { type: "STRING" },
              },
              required: ["field", "problem"],
            },
          },
          explanation_agrees: { type: "BOOLEAN" },
          explanation_detail: { type: "STRING" },
          calculation_correct: { type: "BOOLEAN" },
          calculation_detail: { type: "STRING" },
        },
        required: [
          "ref",
          "typos",
          "translation_issues",
          "explanation_agrees",
          "explanation_detail",
          "calculation_correct",
          "calculation_detail",
        ],
      },
    },
  },
  required: ["results"],
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const parseJsonObject = (raw: string): Record<string, unknown> | null => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/** Returns null on any malformed or incomplete model output. */
export function parseSolveResponse(
  raw: string,
  expectedRefs: string[],
): Map<string, SolveModelResult> | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  if (!Array.isArray(obj.results)) return null;
  const out = new Map<string, SolveModelResult>();
  for (const item of obj.results) {
    if (!isRecord(item)) return null;
    const ref = text(item.ref);
    if (!expectedRefs.includes(ref)) return null;
    const chosen = item.chosen_option_id;
    let chosenOptionId: number | null = null;
    if (chosen !== null && chosen !== undefined) {
      if (typeof chosen !== "number" || !Number.isInteger(chosen)) return null;
      chosenOptionId = chosen;
    }
    if (out.has(ref)) return null;
    out.set(ref, {
      ref,
      chosen_option_id: chosenOptionId,
      working: text(item.working),
    });
  }
  if (out.size !== expectedRefs.length) return null;
  return out;
}

/** Returns null on any malformed or incomplete model output. */
export function parseCheckResponse(
  raw: string,
  expectedRefs: string[],
): Map<string, CheckModelResult> | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  if (!Array.isArray(obj.results)) return null;
  const out = new Map<string, CheckModelResult>();
  for (const item of obj.results) {
    if (!isRecord(item)) return null;
    const ref = text(item.ref);
    if (!expectedRefs.includes(ref)) return null;
    const typos = item.typos;
    const translation = item.translation_issues;
    if (!Array.isArray(typos) || !Array.isArray(translation)) return null;
    if (
      typeof item.explanation_agrees !== "boolean" ||
      typeof item.calculation_correct !== "boolean" ||
      typeof item.explanation_detail !== "string" ||
      typeof item.calculation_detail !== "string"
    ) {
      return null;
    }
    const parsedTypos: CheckModelResult["typos"] = [];
    for (const t of typos) {
      if (!isRecord(t)) return null;
      const lang = text(t.lang);
      if (lang !== "bn" && lang !== "en") return null;
      parsedTypos.push({
        field: text(t.field),
        lang,
        excerpt: text(t.excerpt),
        suggestion: text(t.suggestion),
      });
    }
    const parsedTranslation: Array<{ field: string; problem: string }> = [];
    for (const entry of translation) {
      if (!isRecord(entry)) return null;
      parsedTranslation.push({ field: text(entry.field), problem: text(entry.problem) });
    }
    if (out.has(ref)) return null;
    out.set(ref, {
      ref,
      typos: parsedTypos,
      translation_issues: parsedTranslation,
      explanation_agrees: item.explanation_agrees,
      explanation_detail: text(item.explanation_detail),
      calculation_correct: item.calculation_correct,
      calculation_detail: text(item.calculation_detail),
    });
  }
  if (out.size !== expectedRefs.length) return null;
  return out;
}

type ModelFlag = Pick<Flag, "category" | "severity" | "field" | "current_value" | "suggested_value" | "reason">;

/** Keeps typo field names inside the body/explanation/options vocabulary. */
export function normalizeTypoField(field: string, lang: "bn" | "en"): string {
  const f = (field || "body").trim().toLowerCase();
  if (f === "body" || f === "explanation") return `${f}.text_${lang}`;
  if (f === "option" || f === "options") return `options.text_${lang}`;
  if (/^text_(bn|en)$/.test(f)) return `body.${f}`;
  if (f.startsWith("body.") || f.startsWith("explanation.") || f.startsWith("options")) {
    return f;
  }
  return `body.text_${lang}`;
}

/** Turns one blind-solve result into answer_mismatch flags (via the key). */
export function solveFlagsFromModel(
  q: VerifyQuestion,
  result: SolveModelResult,
): ModelFlag[] {
  const flag = compareSolve(q, result.chosen_option_id);
  return flag ? [flag] : [];
}

/** Turns one check result into flags, honouring the question's scope. */
export function checkFlagsFromModel(
  result: CheckModelResult,
  scope: StepScope,
): ModelFlag[] {
  const flags: ModelFlag[] = [];
  const push = (
    category: FlagCategory,
    field: string,
    reason: string,
    currentValue: string | null = null,
    suggestedValue: string | null = null,
  ) => {
    if (!reason.trim()) return;
    flags.push({
      category,
      severity: "medium",
      field,
      current_value: currentValue,
      suggested_value: suggestedValue,
      reason,
    });
  };
  for (const t of result.typos) {
    push(
      "typo",
      normalizeTypoField(t.field, t.lang),
      t.excerpt + (t.suggestion ? ` -> ${t.suggestion}` : ""),
      t.excerpt,
      t.suggestion || null,
    );
  }
  for (const issue of result.translation_issues) {
    push("translation_mismatch", issue.field || "body", issue.problem);
  }
  if (scope === "full") {
    if (result.explanation_agrees === false) {
      push(
        "explanation_contradiction",
        "explanation",
        result.explanation_detail.trim() || "explanation contradicts the stored answer",
      );
    }
    if (result.calculation_correct === false) {
      push(
        "calculation_error",
        "explanation",
        result.calculation_detail.trim() || "a calculation in the item is wrong",
      );
    }
  }
  return flags;
}
