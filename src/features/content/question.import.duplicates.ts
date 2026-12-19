/**
 * Duplicate pre-check for the Question Importer.
 *
 * Every question of a paper is checked in ONE call to the
 * `check_question_duplicates` RPC (see `question.import.mapper` for the
 * request/response mapping). This module holds only the pure part: turning the
 * RPC rows into a decision that the import service and the admin preview can
 * both read without touching the database.
 */

export type DuplicateCheckStatus =
  | 'new'
  | 'exact_duplicate'
  | 'same_stem_diff_options'
  | 'no_text';

export interface DuplicateMatch {
  id: string;
  slug: string | null;
  subject_id: string | null;
  chapter_id: string | null;
  status: string | null;
  match: 'exact' | 'stem';
  stem_bn: string | null;
  stem_en: string | null;
  correct_bn: string | null;
  correct_en: string | null;
}

export interface DuplicateCheckRow {
  /** 0-based position in the submitted batch. */
  item_index: number;
  status: DuplicateCheckStatus;
  matches: DuplicateMatch[];
}

export interface DuplicateDecision {
  index: number;
  status: DuplicateCheckStatus;
  /** Canonical existing question, set for `exact_duplicate` only. */
  existing_question_id?: string;
  matches: DuplicateMatch[];
}

export interface DuplicateReport {
  new: number;
  exact_duplicate: number;
  same_stem_diff_options: number;
  no_text: number;
  /** Existing ids the paper can link instead of inserting, in batch order. */
  exact_duplicate_ids: string[];
  /** Pairs that need a human decision, in batch order. */
  same_stem: Array<{
    index: number;
    existing_question_id: string;
    existing_correct_bn: string | null;
    existing_stem_bn: string | null;
  }>;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STATUS_SET: ReadonlySet<string> = new Set([
  'new',
  'exact_duplicate',
  'same_stem_diff_options',
  'no_text',
]);

const asText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const normalizeMatch = (value: unknown): DuplicateMatch | null => {
  const record = asRecord(value);
  const id = asText(record?.id);
  if (!id || !UUID_PATTERN.test(id)) return null;

  return {
    id,
    slug: asText(record?.slug),
    subject_id: asText(record?.subject_id),
    chapter_id: asText(record?.chapter_id),
    status: asText(record?.status),
    match: record?.match === 'stem' ? 'stem' : 'exact',
    stem_bn: asText(record?.stem_bn),
    stem_en: asText(record?.stem_en),
    correct_bn: asText(record?.correct_bn),
    correct_en: asText(record?.correct_en),
  };
};

/** Groups the RPC rows by status, keeping the paper's order. */
export const buildDuplicateReport = (decisions: DuplicateDecision[]): DuplicateReport => {
  const report: DuplicateReport = {
    new: 0,
    exact_duplicate: 0,
    same_stem_diff_options: 0,
    no_text: 0,
    exact_duplicate_ids: [],
    same_stem: [],
  };

  for (const decision of decisions) {
    report[decision.status] += 1;

    if (decision.status === 'exact_duplicate' && decision.existing_question_id) {
      report.exact_duplicate_ids.push(decision.existing_question_id);
    }

    if (decision.status === 'same_stem_diff_options') {
      const candidate = decision.matches.find((match) => match.match === 'stem');
      if (candidate) {
        report.same_stem.push({
          index: decision.index,
          existing_question_id: candidate.id,
          existing_correct_bn: candidate.correct_bn,
          existing_stem_bn: candidate.stem_bn,
        });
      }
    }
  }

  return report;
};

/**
 * Turns the RPC result into one decision per submitted question.
 *
 * `exact_duplicate` reuses the canonical id from an `exact` match. When the RPC
 * reports only `stem` matches the answer key is left to the reviewer, so no id
 * is picked. Errors thrown for a failed item become `no_text`-free failures:
 * they are reported by the caller, never silently inserted.
 */
export const decideDuplicates = (
  indexes: number[],
  rows: DuplicateCheckRow[]
): DuplicateDecision[] => {
  const byIndex = new Map<number, DuplicateCheckRow>();

  for (const row of rows) {
    if (!Number.isInteger(row.item_index)) continue;
    if (!STATUS_SET.has(row.status)) continue;
    byIndex.set(row.item_index, row);
  }

  return indexes.map((index) => {
    const row = byIndex.get(index);

    if (!row) {
      return { index, status: 'no_text' as const, matches: [] };
    }

    const matches = (Array.isArray(row.matches) ? row.matches : [])
      .map(normalizeMatch)
      .filter((match): match is DuplicateMatch => match !== null);

    if (row.status === 'exact_duplicate') {
      const exact = matches.find((match) => match.match === 'exact');
      return {
        index,
        status: 'exact_duplicate' as const,
        matches,
        ...(exact ? { existing_question_id: exact.id } : {}),
      };
    }

    return { index, status: row.status, matches };
  });
};

/** Compares the injected answer with the existing question's, normalised. */
export const sameAnswerText = (left: unknown, right: unknown): boolean => {
  const clean = (value: unknown): string => {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).replace(/\s+/g, '').trim().toLowerCase();
  };

  return clean(left) !== '' && clean(left) === clean(right);
};
