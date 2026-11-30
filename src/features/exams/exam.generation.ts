/**
 * Automatic exam generation: the contract, the arithmetic and the messages.
 *
 * Everything here is pure. The selection itself is a database function
 * (`admin_pick_exam_questions`), the authorisation is the admin route's, and
 * this module owns the rules in between: what a generation request may contain,
 * what a shortfall looks like, and what gets written to generation_meta.
 *
 * Keeping it dependency-free means the full matrix - shortfall, duplicate ids,
 * marks, window, unknown subject - is unit tested without a database.
 */

import {
  ADMISSION_EXAM_MODES,
  MAX_EXAM_QUESTIONS,
  MAX_EXAM_DURATION_MIN,
  MAX_QUESTION_MARKS,
  MIN_EXAM_DURATION_MIN,
  MIN_QUESTION_MARKS,
  MODEL_TEST_TRACKS,
  ExamAuthoringError,
  type AdmissionExamMode,
} from './exam.authoring';

type AnyObject = Record<string, unknown>;

/** The generator builds admission papers; other categories stay manual. */
export const GENERATOR_CATEGORIES = ['admission'] as const;

/** Mirrors the CHECK constraint on question_institution_references.shift. */
export const SHIFT_VALUES = ['shift-1', 'shift-2', 'shift-3', 'shift-4'] as const;
export type ShiftValue = (typeof SHIFT_VALUES)[number];

/** One generation request may target at most this many subjects. */
export const MAX_DISTRIBUTION_SUBJECTS = 20;

/** Fields the client may send. Anything else is rejected, not ignored. */
const GENERATION_FIELDS = [
  'title',
  'title_en',
  'category',
  'track',
  'exam_type',
  'admission_unit_id',
  'admission_university_id',
  'shift',
  'exam_year_label',
  'exam_session',
  'paper_set',
  'exam_mode',
  'distribution',
  'duration_min',
  'marks_per_question',
  'default_negative_marks',
  'pass_mark',
  'is_premium',
  'show_leaderboard',
  'instructions',
  'instructions_en',
  'start_time',
  'end_time',
  'result_publish_time',
  'is_published',
  'template_id',
] as const;

const REQUIRED_ON_GENERATE = ['title', 'admission_unit_id', 'distribution', 'duration_min'] as const;

export interface ExamGenerationScope {
  admission_unit_id: string;
  /** Validation only: the unit owns the university relationship. */
  admission_university_id: string | null;
  shift: ShiftValue | null;
  exam_year_label: string | null;
  exam_session: string | null;
  paper_set: string | null;
}

export interface ExamGenerationDistributionItem {
  subject_id: string;
  question_count: number;
}

export interface ExamGenerationConfig {
  title: string;
  title_en: string | null;
  category: string;
  track: string | null;
  exam_type: string | null;
  exam_mode: AdmissionExamMode;
  scope: ExamGenerationScope;
  distribution: ExamGenerationDistributionItem[];
  duration_min: number;
  marks_per_question: number;
  default_negative_marks: number;
  pass_mark: number;
  is_premium: boolean;
  show_leaderboard: boolean;
  instructions: string | null;
  instructions_en: string | null;
  start_time: string | null;
  end_time: string | null;
  result_publish_time: string | null;
  is_published: boolean;
  template_id: string | null;
}

export interface SubjectAvailability {
  subject_id: string;
  total_count: number;
  eligible_count: number;
  with_answer_count: number;
}

export interface DistributionAssessmentItem {
  subject_id: string;
  requested: number;
  available: number;
  shortfall: number;
}

export interface DistributionAssessment {
  items: DistributionAssessmentItem[];
  total_requested: number;
  total_available: number;
  has_shortfall: boolean;
  /** True when the request can be built exactly as written. */
  achievable: boolean;
  /** Human-readable, per-subject messages for the UI. */
  messages: string[];
}

const isPlainObject = (value: unknown): value is AnyObject =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Annotated (not inferred) so TypeScript treats a call to it as an assertion and
// narrows the value that was just checked.
const fail: (message: string, code?: string, details?: unknown) => never = (
  message,
  code = 'VALIDATION_FAILED',
  details
) => {
  throw new ExamAuthoringError(message, 400, code, details);
};

const readString = (
  source: AnyObject,
  field: string,
  { required = false, max = 500 }: { required?: boolean; max?: number } = {}
): string | null => {
  const raw = source[field];

  if (raw === undefined || raw === null) {
    if (required) fail(`${field} is required`, 'VALIDATION_FAILED', { field });
    return null;
  }

  if (typeof raw !== 'string') fail(`${field} must be a string`, 'VALIDATION_FAILED', { field });

  const value = raw.trim();

  if (!value) {
    if (required) fail(`${field} must not be blank`, 'VALIDATION_FAILED', { field });
    return null;
  }

  if (value.length > max) fail(`${field} must be at most ${max} characters`, 'VALIDATION_FAILED', { field });

  return value;
};

const readBoolean = (source: AnyObject, field: string, fallback: boolean): boolean => {
  const raw = source[field];

  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'boolean') fail(`${field} must be true or false`, 'VALIDATION_FAILED', { field });

  return raw;
};

const readNumber = (
  source: AnyObject,
  field: string,
  { required = false, min, max }: { required?: boolean; min?: number; max?: number }
): number | null => {
  const raw = source[field];

  if (raw === undefined || raw === null || raw === '') {
    if (required) fail(`${field} is required`, 'VALIDATION_FAILED', { field });
    return null;
  }

  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());

  if (!Number.isFinite(value)) fail(`${field} must be a number`, 'VALIDATION_FAILED', { field });
  if (min !== undefined && value < min) fail(`${field} must be at least ${min}`, 'VALIDATION_FAILED', { field });
  if (max !== undefined && value > max) fail(`${field} must be at most ${max}`, 'VALIDATION_FAILED', { field });

  return value;
};

/** Accepts an ISO timestamp or an empty value; anything else is rejected. */
const readTimestamp = (source: AnyObject, field: string): string | null => {
  const raw = source[field];

  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') fail(`${field} must be an ISO timestamp`, 'VALIDATION_FAILED', { field });

  const parsed = Date.parse(raw);

  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();

  // Same leniency the manual wizard has: a datetime-local value.
  const local = Date.parse(raw.replace(' ', 'T'));

  if (Number.isNaN(local)) fail(`${field} is not a valid timestamp`, 'VALIDATION_FAILED', { field });

  return new Date(local).toISOString();
};

/**
 * Validates an admission window the same way manual authoring does: both ends or
 * neither, end after start, publish after end.
 */
export const assertGenerationWindow = (
  startIso: string | null,
  endIso: string | null,
  publishIso: string | null
): void => {
  if (Boolean(startIso) !== Boolean(endIso)) {
    fail('Provide both start and end time, or leave both empty', 'INVALID_WINDOW');
  }

  const start = startIso ? Date.parse(startIso) : null;
  const end = endIso ? Date.parse(endIso) : null;
  const publish = publishIso ? Date.parse(publishIso) : null;

  if (start !== null && end !== null && end <= start) {
    fail('End time must be after the start time', 'INVALID_WINDOW');
  }

  if (publish !== null) {
    if (publish < Date.now()) fail('Result publish time is in the past', 'INVALID_WINDOW');
    if (end !== null && publish < end) {
      fail('Result publish time must not be before the exam window ends', 'INVALID_WINDOW');
    }
  }
};

/**
 * Reads the subject distribution.
 *
 * Accepted shapes: `{ "<subject_id>": <count> }` and
 * `[{ subject_id, question_count }]`. Blank/zero entries are dropped so the
 * builder can hold an empty row while the admin is still typing; a negative or
 * fractional count is an error, never a silent round.
 */
export const parseDistribution = (input: unknown): ExamGenerationDistributionItem[] => {
  if (input === undefined || input === null) fail('distribution is required', 'DISTRIBUTION_REQUIRED');

  const collected: ExamGenerationDistributionItem[] = [];

  const push = (subjectId: unknown, count: unknown) => {
    if (typeof subjectId !== 'string' || !subjectId.trim()) {
      fail('Every distribution row needs a subject', 'DISTRIBUTION_INVALID');
    }

    const subject = subjectId.trim();

    if (count === undefined || count === null || count === '') return;

    const value = typeof count === 'number' ? count : Number(String(count).trim());

    if (!Number.isFinite(value)) {
      fail(`Question count for ${subject} must be a number`, 'DISTRIBUTION_INVALID', { subject_id: subject });
    }

    if (value === 0) return;

    if (value < 0) {
      fail(`Question count for ${subject} cannot be negative`, 'DISTRIBUTION_INVALID', { subject_id: subject });
    }

    if (!Number.isInteger(value)) {
      fail(`Question count for ${subject} must be a whole number`, 'DISTRIBUTION_INVALID', { subject_id: subject });
    }

    collected.push({ subject_id: subject, question_count: value });
  };

  if (Array.isArray(input)) {
    for (const row of input) {
      if (!isPlainObject(row)) fail('Every distribution row must be an object', 'DISTRIBUTION_INVALID');
      push(row.subject_id ?? row.subjectId ?? row.subject, row.question_count ?? row.count ?? row.questions);
    }
  } else if (isPlainObject(input)) {
    for (const [subject, count] of Object.entries(input)) push(subject, count);
  } else {
    fail('distribution must be an object or an array', 'DISTRIBUTION_INVALID');
  }

  if (collected.length === 0) fail('Add at least one subject with a question count', 'DISTRIBUTION_EMPTY');

  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const item of collected) {
    if (seen.has(item.subject_id)) duplicates.add(item.subject_id);
    seen.add(item.subject_id);
  }

  if (duplicates.size > 0) {
    fail('The same subject appears twice in the distribution', 'DISTRIBUTION_DUPLICATE_SUBJECT', {
      subject_ids: [...duplicates],
    });
  }

  if (collected.length > MAX_DISTRIBUTION_SUBJECTS) {
    fail(`At most ${MAX_DISTRIBUTION_SUBJECTS} subjects can be generated in one paper`, 'DISTRIBUTION_TOO_LARGE');
  }

  const total = collected.reduce((sum, item) => sum + item.question_count, 0);

  if (total > MAX_EXAM_QUESTIONS) {
    fail(`An exam can hold at most ${MAX_EXAM_QUESTIONS} questions, this one asks for ${total}`, 'TOO_MANY_QUESTIONS');
  }

  return collected;
};

export const totalQuestionsFromDistribution = (
  distribution: ExamGenerationDistributionItem[]
): number => distribution.reduce((sum, item) => sum + item.question_count, 0);

/** The shape the selection RPC expects: { subject_id: count }. */
export const distributionToRpcObject = (
  distribution: ExamGenerationDistributionItem[]
): Record<string, number> =>
  Object.fromEntries(distribution.map((item) => [item.subject_id, item.question_count]));

/**
 * Compares a requested distribution against what the bank can supply.
 *
 * A shortfall is never rounded away: the requested count stays as written and
 * the assessment reports the gap so the UI can name the subject and the number.
 */
export const assessDistribution = (
  distribution: ExamGenerationDistributionItem[],
  availability: SubjectAvailability[]
): DistributionAssessment => {
  const bySubject = new Map(availability.map((row) => [row.subject_id, row]));
  const messages: string[] = [];

  const items = distribution.map((item) => {
    const row = bySubject.get(item.subject_id);
    const available = row ? Number(row.eligible_count) : 0;
    const shortfall = Math.max(item.question_count - available, 0);

    if (shortfall > 0) {
      messages.push(
        `You asked for ${item.question_count} ${item.subject_id} question(s), but only ${available} eligible question(s) match the selected university, unit, shift and year.`
      );
    }

    return { subject_id: item.subject_id, requested: item.question_count, available, shortfall };
  });

  const totalRequested = items.reduce((sum, item) => sum + item.requested, 0);
  const totalAvailable = items.reduce((sum, item) => sum + item.available, 0);
  const hasShortfall = items.some((item) => item.shortfall > 0);

  return {
    items,
    total_requested: totalRequested,
    total_available: totalAvailable,
    has_shortfall: hasShortfall,
    achievable: !hasShortfall && totalRequested > 0,
    messages,
  };
};

/** Marks and pass mark derived from the question count, never from the client. */
export const computeExamTotals = (
  config: Pick<ExamGenerationConfig, 'marks_per_question' | 'pass_mark'>,
  questionCount: number
): { total_marks: number; pass_mark: number } => {
  const total = round2(config.marks_per_question * questionCount);

  return { total_marks: total, pass_mark: Math.min(round2(config.pass_mark), total) };
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Parses a generation request into a normalised config.
 *
 * Rejects unknown fields instead of ignoring them: a typo in `distibution` must
 * not silently generate a paper from nothing.
 */
export const parseGenerationConfig = (input: unknown): ExamGenerationConfig => {
  if (!isPlainObject(input)) fail('A JSON object body is required');

  const unknown = Object.keys(input).filter(
    (key) => !(GENERATION_FIELDS as readonly string[]).includes(key)
  );

  if (unknown.length > 0) {
    fail(`Unknown field(s): ${unknown.join(', ')}`, 'UNKNOWN_FIELD', { fields: unknown });
  }

  const missing = REQUIRED_ON_GENERATE.filter((field) => input[field] === undefined || input[field] === null);

  if (missing.length > 0) {
    fail(`Missing required field(s): ${missing.join(', ')}`, 'VALIDATION_FAILED', { missing_fields: missing });
  }

  const category = readString(input, 'category', { max: 32 }) ?? 'admission';

  if (!(GENERATOR_CATEGORIES as readonly string[]).includes(category)) {
    fail(
      `Automatic generation builds admission papers; ${category} papers are created with the manual builder`,
      'CATEGORY_NOT_SUPPORTED'
    );
  }

  const admissionUnitId = readString(input, 'admission_unit_id', { required: true, max: 64 }) as string;
  const title = readString(input, 'title', { required: true, max: 200 }) as string;

  const shiftRaw = readString(input, 'shift', { max: 16 });

  if (shiftRaw && !(SHIFT_VALUES as readonly string[]).includes(shiftRaw)) {
    fail(`shift must be one of: ${SHIFT_VALUES.join(', ')}`, 'INVALID_SHIFT', { shift: shiftRaw });
  }

  const examYearLabel = readString(input, 'exam_year_label', { max: 32 });

  if (examYearLabel && !/^\d{4}(-\d{2})?$/.test(examYearLabel)) {
    fail('exam_year_label must look like 2024 or 2024-25', 'INVALID_YEAR_LABEL', {
      exam_year_label: examYearLabel,
    });
  }

  const examModeRaw = readString(input, 'exam_mode', { max: 32 }) ?? 'model_test';

  if (!(ADMISSION_EXAM_MODES as readonly string[]).includes(examModeRaw)) {
    fail(`exam_mode must be one of: ${ADMISSION_EXAM_MODES.join(', ')}`, 'INVALID_EXAM_MODE');
  }

  const track = readString(input, 'track', { max: 32 });

  if (track && !(MODEL_TEST_TRACKS as readonly string[]).includes(track)) {
    fail(`track must be one of: ${MODEL_TEST_TRACKS.join(', ')}`, 'INVALID_TRACK');
  }

  const duration = readNumber(input, 'duration_min', {
    required: true,
    min: MIN_EXAM_DURATION_MIN,
    max: MAX_EXAM_DURATION_MIN,
  }) as number;

  if (!Number.isInteger(duration)) fail('duration_min must be a whole number of minutes');

  const marksPerQuestion = readNumber(input, 'marks_per_question', {
    min: MIN_QUESTION_MARKS,
    max: MAX_QUESTION_MARKS,
  }) ?? 1;

  const negativeMarks = readNumber(input, 'default_negative_marks', { min: 0, max: MAX_QUESTION_MARKS }) ?? 0;

  if (negativeMarks > marksPerQuestion) {
    fail('Negative marks cannot exceed marks per question', 'INVALID_MARKS');
  }

  const passMark = readNumber(input, 'pass_mark', { min: 0, max: MAX_QUESTION_MARKS * MAX_EXAM_QUESTIONS }) ?? 0;
  const distribution = parseDistribution(input.distribution);
  const questionTotal = totalQuestionsFromDistribution(distribution);

  if (passMark > marksPerQuestion * questionTotal) {
    fail(
      `Pass mark (${passMark}) is higher than the exam total (${round2(marksPerQuestion * questionTotal)})`,
      'INVALID_PASS_MARK'
    );
  }

  const startTime = readTimestamp(input, 'start_time');
  const endTime = readTimestamp(input, 'end_time');
  const resultPublishTime = readTimestamp(input, 'result_publish_time');

  assertGenerationWindow(startTime, endTime, resultPublishTime);

  return {
    title,
    title_en: readString(input, 'title_en', { max: 200 }),
    category,
    track,
    exam_type: readString(input, 'exam_type', { max: 32 }),
    exam_mode: examModeRaw as AdmissionExamMode,
    scope: {
      admission_unit_id: admissionUnitId,
      admission_university_id: readString(input, 'admission_university_id', { max: 64 }),
      shift: (shiftRaw ?? null) as ShiftValue | null,
      exam_year_label: examYearLabel,
      exam_session: readString(input, 'exam_session', { max: 64 }),
      paper_set: readString(input, 'paper_set', { max: 64 }),
    },
    distribution,
    duration_min: duration,
    marks_per_question: marksPerQuestion,
    default_negative_marks: negativeMarks,
    pass_mark: round2(passMark),
    is_premium: readBoolean(input, 'is_premium', false),
    show_leaderboard: readBoolean(input, 'show_leaderboard', true),
    instructions: readString(input, 'instructions', { max: 4000 }),
    instructions_en: readString(input, 'instructions_en', { max: 4000 }),
    start_time: startTime,
    end_time: endTime,
    result_publish_time: resultPublishTime,
    is_published: readBoolean(input, 'is_published', false),
    template_id: readString(input, 'template_id', { max: 64 }),
  };
};

/**
 * Rejects a repeated question id.
 *
 * The database enforces this too (exam_paper_questions has a unique index on
 * (exam_id, question_id)); this check exists so the admin gets a named error
 * instead of a constraint violation halfway through a save.
 */
export const assertNoDuplicateQuestions = (questionIds: string[]): void => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const id of questionIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }

  if (duplicates.size > 0) {
    fail('The same question was selected twice', 'DUPLICATE_QUESTIONS', {
      question_ids: [...duplicates],
    });
  }
};

/**
 * Verifies an explicitly supplied question set against the requested
 * distribution. Used when the admin edits the automatic selection by hand.
 */
export const assertSelectionMatchesDistribution = (
  distribution: ExamGenerationDistributionItem[],
  selection: Array<{ subject_id: string | null }>
): void => {
  const counts = new Map<string, number>();

  for (const item of selection) {
    const subject = item.subject_id ?? '';

    if (!subject) {
      fail('Every selected question must belong to a subject', 'QUESTION_WITHOUT_SUBJECT');
    }

    counts.set(subject, (counts.get(subject) ?? 0) + 1);
  }

  const problems: Array<{ subject_id: string; requested: number; selected: number }> = [];

  for (const item of distribution) {
    const selected = counts.get(item.subject_id) ?? 0;

    if (selected !== item.question_count) {
      problems.push({ subject_id: item.subject_id, requested: item.question_count, selected });
    }
  }

  const unexpected = [...counts.keys()].filter(
    (subject) => !distribution.some((item) => item.subject_id === subject)
  );

  if (problems.length > 0 || unexpected.length > 0) {
    fail(
      'The selected questions do not match the requested subject distribution',
      'SELECTION_MISMATCH',
      { subjects: problems, unexpected_subjects: unexpected }
    );
  }
};

/** The audit record written to exam_papers.generation_meta. */
export const buildGenerationMeta = (
  config: ExamGenerationConfig,
  { adminId, generatedAt }: { adminId: string | null; generatedAt: string }
): Record<string, unknown> => ({
  mode: 'auto',
  template_id: config.template_id,
  filters: {
    admission_unit_id: config.scope.admission_unit_id,
    shift: config.scope.shift,
    exam_year_label: config.scope.exam_year_label,
    exam_session: config.scope.exam_session,
    paper_set: config.scope.paper_set,
  },
  distribution: config.distribution,
  marks_per_question: config.marks_per_question,
  generated_at: generatedAt,
  generated_by: adminId,
});
