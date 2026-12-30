// Pure (no I/O) structural + comparison checks for the question-verification
// pipeline. Everything here is flag-only: it returns findings, it never
// writes. Structural checks live in code on purpose — they must not depend on
// model judgement.

export type FlagCategory =
  | "missing_text"
  | "option_count"
  | "empty_option"
  | "duplicate_option"
  | "key_mismatch"
  | "broken_latex"
  | "missing_stimulus"
  | "typo"
  | "translation_mismatch"
  | "calculation_error"
  | "answer_mismatch"
  | "explanation_contradiction"
  | "needs_human";

export type Severity = "low" | "medium" | "high";

/** The values allowed by verify_flags_category_check. */
export type DbCategory =
  | "typo"
  | "translation"
  | "calculation"
  | "answer_mismatch"
  | "option_issue"
  | "latex"
  | "explanation"
  | "missing_stimulus"
  | "other";

const DB_CATEGORY: Record<FlagCategory, DbCategory> = {
  missing_text: "other",
  option_count: "option_issue",
  empty_option: "option_issue",
  duplicate_option: "option_issue",
  key_mismatch: "option_issue",
  broken_latex: "latex",
  missing_stimulus: "missing_stimulus",
  typo: "typo",
  translation_mismatch: "translation",
  calculation_error: "calculation",
  answer_mismatch: "answer_mismatch",
  explanation_contradiction: "explanation",
  needs_human: "other",
};

/** Maps the fine-grained check kind onto the verify_flags.category vocabulary. */
export function dbCategory(category: FlagCategory): DbCategory {
  return DB_CATEGORY[category];
}

export type Flag = {
  category: FlagCategory;
  severity: Severity;
  field: string;
  current_value?: string | null;
  suggested_value?: string | null;
  reason: string;
};

export type VerifyOption = {
  id: number;
  text_bn?: string | null;
  text_en?: string | null;
  image_url?: string | null;
  isCorrect?: boolean;
};

export type QuestionBody = {
  text_bn: string;
  text_en: string;
  image_url: string | null;
};

export type VerifyQuestion = {
  id: string;
  subject_id?: string | null;
  type?: string | null;
  status?: string | null;
  /** jsonb object, or a JSON-encoded string of one (some rows are double-encoded). */
  body?: unknown;
  options?: unknown;
  answer?: unknown;
  explanation?: { bn?: string | null; en?: string | null } | null;
  comprehension_id?: string | null;
  revision?: number | null;
  media_id?: string | null;
  content_fingerprint?: string | null;
};

export type StructureContext = { comprehensionBody?: string | null };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const clean = (v: unknown): string =>
  typeof v === "string" ? v.replace(/\u200b|\u200c|\u200d|\ufeff/g, "").trim() : "";

/** Options arrive as an array, as a JSON string, or as null. */
export function parseOptions(raw: unknown): VerifyOption[] {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: VerifyOption[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = Number(item.id);
    if (!Number.isFinite(id)) continue;
    out.push({
      id,
      text_bn: typeof item.text_bn === "string" ? item.text_bn : null,
      text_en: typeof item.text_en === "string" ? item.text_en : null,
      image_url: typeof item.image_url === "string" && item.image_url.trim()
        ? item.image_url.trim()
        : null,
      isCorrect: item.isCorrect === true,
    });
  }
  return out;
}

/** The question body is a jsonb object, but some rows are a JSON-encoded string. */
export function parseBody(raw: unknown): QuestionBody {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  if (!isRecord(value)) return { text_bn: "", text_en: "", image_url: null };
  return {
    text_bn: typeof value.text_bn === "string" ? value.text_bn : "",
    text_en: typeof value.text_en === "string" ? value.text_en : "",
    image_url: typeof value.image_url === "string" && value.image_url.trim()
      ? value.image_url.trim()
      : null,
  };
}

/** Why this item cannot be blind-solved from text, or null when it can. */
export function needsHuman(q: VerifyQuestion): string | null {
  const body = parseBody(q.body);
  if (body.image_url) return "question body has an image";
  if (typeof q.media_id === "string" && q.media_id.length > 0) return "question has attached media";
  for (const o of parseOptions(q.options)) {
    if (o.image_url) return `option ${o.id} has an image`;
  }
  return null;
}

export function normalizeForDup(text: string): string {
  return text
    .replace(/\u200b|\u200c|\u200d|\ufeff/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** The answer jsonb is a number, {correct_option: n} / {ids:[...]}, or null. */
export function extractAnswerIds(answer: unknown): number[] {
  if (typeof answer === "number" && Number.isFinite(answer)) return [answer];
  if (typeof answer === "string" && answer.trim() !== "" && !isNaN(Number(answer))) {
    return [Number(answer)];
  }
  if (Array.isArray(answer)) {
    return answer.map(Number).filter((n) => Number.isFinite(n));
  }
  if (isRecord(answer)) {
    for (const key of ["correct_option", "correct_option_id", "option_id", "id", "ids"]) {
      if (key in answer) {
        const nested = extractAnswerIds(answer[key]);
        if (nested.length > 0) return nested;
      }
    }
  }
  return [];
}

/** Option ids the stored key marks correct: isCorrect flags, else the answer. */
export function keyIds(q: VerifyQuestion): number[] {
  const options = parseOptions(q.options);
  const flagged = options.filter((o) => o.isCorrect === true).map((o) => o.id);
  if (flagged.length > 0) return flagged;
  return extractAnswerIds(q.answer);
}

/** Unbalanced math delimiters or environments in a text field. */
export function latexIssues(text: string): string[] {
  const issues: string[] = [];
  const dollars = (text.match(/(?<!\\)\$/g) ?? []).length;
  if (dollars % 2 === 1) issues.push("unbalanced_dollar");
  const openParen = (text.match(/\\\(/g) ?? []).length;
  const closeParen = (text.match(/\\\)/g) ?? []).length;
  if (openParen !== closeParen) issues.push("unbalanced_paren_math");
  const openBracket = (text.match(/\\\[/g) ?? []).length;
  const closeBracket = (text.match(/\\\]/g) ?? []).length;
  if (openBracket !== closeBracket) issues.push("unbalanced_bracket_math");
  const begins = [...text.matchAll(/\\begin\{([a-zA-Z*]+)\}/g)].map((m) => m[1]);
  const ends = [...text.matchAll(/\\end\{([a-zA-Z*]+)\}/g)].map((m) => m[1]);
  if (
    begins.length !== ends.length ||
    begins.slice().sort().join() !== ends.slice().sort().join()
  ) {
    issues.push("unbalanced_environment");
  }
  return issues;
}

const STIMULUS_REF_BN = /উদ্দীপক/;
const STIMULUS_REF_EN =
  /\b(according to the (stem|passage|text)|read the (passage|following passage)|the (following|given|above) (passage|stem|text|poem|extract))\b/i;

/** Structural defects, computed in code from the question's own fields. */
export function checkStructure(
  q: VerifyQuestion,
  ctx: StructureContext = {},
): Flag[] {
  const flags: Flag[] = [];

  const bodyRaw = parseBody(q.body);
  const bodyBn = clean(bodyRaw.text_bn);
  const bodyEn = clean(bodyRaw.text_en);
  if (!bodyBn && !bodyEn) {
    flags.push({
      category: "missing_text",
      severity: "high",
      field: "body",
      current_value: null,
      reason: "question body has neither text_bn nor text_en",
    });
  } else if (!bodyBn || !bodyEn) {
    flags.push({
      category: "missing_text",
      severity: "medium",
      field: !bodyBn ? "body.text_bn" : "body.text_en",
      current_value: null,
      reason: `question body is missing ${!bodyBn ? "text_bn" : "text_en"}`,
    });
  }

  const options = parseOptions(q.options);
  if (options.length < 2) {
    flags.push({
      category: "option_count",
      severity: "high",
      field: "options",
      current_value: String(options.length),
      reason: `only ${options.length} usable option(s)`,
    });
  } else {
    for (const o of options) {
      const bn = clean(o.text_bn);
      const en = clean(o.text_en);
      if (!bn && !en) {
        flags.push({
          category: "empty_option",
          severity: "medium",
          field: `options[${o.id}]`,
          current_value: null,
          reason: `option ${o.id} has no text`,
        });
      }
    }
    for (const lang of ["text_bn", "text_en"] as const) {
      const seen = new Map<string, number>();
      for (const o of options) {
        const key = normalizeForDup(clean(o[lang]));
        if (!key) continue;
        if (seen.has(key)) {
          flags.push({
            category: "duplicate_option",
            severity: "high",
            field: `options.${lang}`,
            current_value: clean(o[lang]),
            reason: `options ${seen.get(key)} and ${o.id} have identical ${lang} text`,
          });
        } else {
          seen.set(key, o.id);
        }
      }
    }

    const correctIds = options.filter((o) => o.isCorrect === true).map((o) => o.id);
    const answerIds = extractAnswerIds(q.answer);
    if (correctIds.length === 0 && answerIds.length === 0) {
      flags.push({
        category: "key_mismatch",
        severity: "high",
        field: "options",
        current_value: null,
        reason: "no option is marked correct and answer is empty",
      });
    } else if (correctIds.length > 1) {
      flags.push({
        category: "key_mismatch",
        severity: "high",
        field: "options",
        current_value: correctIds.join(","),
        reason: `${correctIds.length} options are marked correct`,
      });
    } else if (correctIds.length === 1 && answerIds.length > 0) {
      const agreed = answerIds.includes(correctIds[0]);
      if (!agreed) {
        flags.push({
          category: "key_mismatch",
          severity: "high",
          field: "answer",
          current_value: answerIds.join(","),
          suggested_value: String(correctIds[0]),
          reason: `answer says option ${answerIds.join(",")} but isCorrect marks option ${correctIds[0]}`,
        });
      }
    }
  }

  const texts: Array<[string, string]> = [
    ["body.text_bn", bodyBn],
    ["body.text_en", bodyEn],
    ["explanation.bn", clean(q.explanation?.bn)],
    ["explanation.en", clean(q.explanation?.en)],
  ];
  for (const o of options) {
    texts.push([`options[${o.id}].text_bn`, clean(o.text_bn)]);
    texts.push([`options[${o.id}].text_en`, clean(o.text_en)]);
  }
  for (const [field, text] of texts) {
    if (!text) continue;
    const issues = latexIssues(text);
    if (issues.length > 0) {
      flags.push({
        category: "broken_latex",
        severity: "medium",
        field,
        current_value: text.slice(0, 120),
        reason: issues.join(", "),
      });
    }
  }

  if (q.comprehension_id) {
    const stimulus = clean(ctx.comprehensionBody);
    if (!stimulus) {
      flags.push({
        category: "missing_stimulus",
        severity: "high",
        field: "comprehension_id",
        current_value: String(q.comprehension_id),
        reason: "question points at a comprehension with no body",
      });
    }
  } else {
    const refersToStimulus =
      STIMULUS_REF_BN.test(bodyBn) || STIMULUS_REF_EN.test(bodyEn);
    if (refersToStimulus) {
      flags.push({
        category: "missing_stimulus",
        severity: "medium",
        field: "comprehension_id",
        current_value: null,
        reason: "stem refers to a passage/stimulus but comprehension_id is null",
      });
    }
  }

  return flags;
}

const NUMERIC_START = /^[-+]?\d/;

/**
 * True when both the model's pick and the stored key option start with a
 * number (plain numeric answers with or without units). Numeric disagreement
 * is weaker evidence than a conceptual one - the solver can slip on
 * arithmetic - so it is flagged as "needs second check", not high.
 */
export function looksNumeric(q: VerifyQuestion, chosenOptionId: number): boolean {
  const options = parseOptions(q.options);
  const textOf = (id: number): string => {
    const o = options.find((x) => x.id === id);
    return o ? clean(o.text_en) || clean(o.text_bn) : "";
  };
  const chosen = textOf(chosenOptionId);
  const key = keyIds(q)[0];
  const keyText = key === undefined ? "" : textOf(key);
  return NUMERIC_START.test(chosen) && NUMERIC_START.test(keyText);
}

/** Every option id the question actually has. */
export function optionIds(q: VerifyQuestion): number[] {
  return parseOptions(q.options).map((o) => o.id);
}

/** Compares what the model solved blind with the stored key. */
export function compareSolve(
  q: VerifyQuestion,
  chosenOptionId: number | null,
): Flag | null {
  if (chosenOptionId === null || !Number.isFinite(chosenOptionId)) return null;
  // A pick that is not one of this question's options is a malformed answer,
  // never evidence that the stored key is wrong.
  if (!optionIds(q).includes(chosenOptionId)) return null;
  const key = keyIds(q);
  if (key.length === 0) return null;
  if (key.includes(chosenOptionId)) return null;
  const numeric = looksNumeric(q, chosenOptionId);
  const base = `blind solve chose option ${chosenOptionId}; stored key says ${key.join(",")}`;
  return {
    category: "answer_mismatch",
    severity: numeric ? "low" : "high",
    field: "options",
    current_value: String(chosenOptionId),
    suggested_value: key.join(","),
    reason: numeric ? `needs second check (numeric): ${base}` : base,
  };
}

export function isEnglishSubject(q: VerifyQuestion): boolean {
  return (q.subject_id ?? "").toLowerCase() === "english";
}

const GRAMMAR_SUBJECTS = new Set(["english", "101", "102"]);

/** Stems that ask the student to find a deliberate error (English, Bangla 1st/2nd). */
const FIND_ERROR_EN =
  /\b(find|identify|spot|locate|detect|choose|select|which|what)\b[^?]{0,80}?\b(error|mistake|incorrect|wrong|misspel\w*|spelling|correct sentence|correct word|correct form)\b/i;
const FIND_ERROR_BN = /(ভুল|অশুদ্ধ|শুদ্ধ বানান|বানানের|শুদ্ধ|বানান|শুদ্ধ বাক্য|অশুদ্ধি)/;

/**
 * True when the item's own text asks the student to spot a deliberate error,
 * so a spelling problem in the text is the question, not a defect.
 */
export function isIntentionalErrorItem(q: VerifyQuestion): boolean {
  const subject = (q.subject_id ?? "").toLowerCase();
  if (!GRAMMAR_SUBJECTS.has(subject)) return false;
  const body = parseBody(q.body);
  return FIND_ERROR_EN.test(body.text_en) || FIND_ERROR_BN.test(body.text_bn);
}

/** True when the item is written once and copied into both language fields. */
export function isSingleLanguage(q: VerifyQuestion): boolean {
  const body = parseBody(q.body);
  if (normalizeForDup(clean(body.text_bn)) !== normalizeForDup(clean(body.text_en))) return false;
  for (const o of parseOptions(q.options)) {
    const bn = normalizeForDup(clean(o.text_bn));
    const en = normalizeForDup(clean(o.text_en));
    if (bn && en && bn !== en) return false;
  }
  return true;
}

/**
 * Rules that suppress model findings, decided per question:
 *  - a find-the-error item may contain deliberate spelling mistakes;
 *  - an item written once in one language has nothing to translate.
 */
export function filterModelFlags(
  q: VerifyQuestion,
  flags: Array<Partial<Flag> & { category: FlagCategory }>,
): Flag[] {
  const intentional = isIntentionalErrorItem(q);
  const singleLanguage = isSingleLanguage(q);
  return flags
    .filter((f) => {
      if (f.category === "typo" && intentional) return false;
      if (f.category === "translation_mismatch" && singleLanguage) return false;
      return true;
    })
    .map((f) => ({
      category: f.category,
      severity: f.severity ?? "medium",
      field: f.field ?? "body",
      current_value: f.current_value ?? null,
      suggested_value: f.suggested_value ?? null,
      reason: f.reason ?? f.category,
    }));
}
