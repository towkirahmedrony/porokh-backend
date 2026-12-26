
import { SchemaType, type FunctionDeclaration, type Schema } from '@google/generative-ai';
import type { StudentIntelligenceOptions } from '../student-intelligence/studentIntelligence.types';
import {
  getAccuracyTrend,
  getExamComparison,
  getExamHistory,
  getPerformanceSummary,
  getProgressTrend,
  getStudentProfile,
  getStudyActivity,
  getSubjectPerformance,
  getTopicPerformance,
  getTopicStrength,
  getTopicWeakness,
} from '../student-intelligence/studentIntelligence.service';

/** Handlers injected by userId (JWT only, never from model args). */
export type ToolHandler = (userId: string, opts: StudentIntelligenceOptions) => Promise<unknown>;
export interface ToolHandlers {
  getStudentProfile: ToolHandler;
  getPerformanceSummary: ToolHandler;
  getExamHistory: ToolHandler;
  getProgressTrend: ToolHandler;
  getAccuracyTrend: ToolHandler;
  getStudyActivity: ToolHandler;
  getSubjectPerformance: ToolHandler;
  getTopicPerformance: ToolHandler;
  getTopicWeakness: ToolHandler;
  getTopicStrength: ToolHandler;
  getExamComparison: ToolHandler;
}

export const defaultToolHandlers: ToolHandlers = {
  getStudentProfile: (u) => getStudentProfile(u),
  getPerformanceSummary: (u, o) => getPerformanceSummary(u, o),
  getExamHistory: (u, o) => getExamHistory(u, o),
  getProgressTrend: (u, o) => getProgressTrend(u, o),
  getAccuracyTrend: (u, o) => getAccuracyTrend(u, o),
  getStudyActivity: (u, o) => getStudyActivity(u, o),
  getSubjectPerformance: (u, o) => getSubjectPerformance(u, o),
  getTopicPerformance: (u, o) => getTopicPerformance(u, o),
  getTopicWeakness: (u, o) => getTopicWeakness(u, o),
  getTopicStrength: (u, o) => getTopicStrength(u, o),
  getExamComparison: (u, o) => getExamComparison(u, o),
};

const TOOL_LIMIT_CAP = 20;
const EXAM_HISTORY_CAP = 10;
const PERIOD_DAYS = [7, 30, 90] as const;
type PeriodDays = (typeof PERIOD_DAYS)[number];

const S = (description: string): Schema => ({ type: SchemaType.STRING, description });
const I = (description: string): Schema => ({ type: SchemaType.INTEGER, description });
const PERIOD_SCHEMA: Schema = { type: SchemaType.INTEGER, description: 'Window length in days: 7, 30 or 90. Defaults to 30.', enum: [7, 30, 90] } as unknown as Schema;

interface ToolSpec {
  name: string;
  description: string;
  properties: Record<string, Schema>;
  allowed: string[];
  handler: keyof ToolHandlers;
  /** default the period window when neither an explicit period nor a date range is given */
  defaultPeriod?: boolean;
}

const FROM_PROP = () => S('ISO date start (YYYY-MM-DD or ISO datetime), inclusive');
const TO_PROP = () => S('ISO date end (YYYY-MM-DD or ISO datetime), inclusive');
const LIMIT_PROP = () => I('Max items to return, 1-20. Defaults to 10.');
const PAGE_PROP = () => I('Page number starting at 1. Defaults to 1.');

const SPECS: ToolSpec[] = [
  { name: 'get_student_profile', handler: 'getStudentProfile', allowed: [], properties: {},
    description: 'Get the logged-in student profile (name, class, group, board, batch, XP, streak). Use when asked who the student is or their class/batch. Do not use for marks, accuracy or history questions.' },
  { name: 'get_performance_summary', handler: 'getPerformanceSummary', allowed: ['from', 'to'], properties: { from: FROM_PROP(), to: TO_PROP() },
    description: 'Overall exam totals and average accuracy/score for the student, optionally in a date range. Use for "how am I doing overall", total exams/questions or average score. Do not use for per-subject/topic breakdowns or trends over time.' },
  { name: 'get_exam_history', handler: 'getExamHistory', allowed: ['from', 'to', 'examId', 'page', 'limit'], properties: { from: FROM_PROP(), to: TO_PROP(), examId: S('Exam paper id to filter'), page: PAGE_PROP(), limit: LIMIT_PROP() },
    description: 'List the student past completed exam attempts, newest first. Use for recent exams, exam dates or scores of specific attempts. Do not use for aggregated accuracy (use get_performance_summary).' },
  { name: 'get_progress_trend', handler: 'getProgressTrend', allowed: ['periodDays'], properties: { periodDays: PERIOD_SCHEMA }, defaultPeriod: true,
    description: 'Accuracy and average-score trend for the current window versus the previous equal-length window, with daily counts. Use for improvement/decline, growth or progress over time. Do not use for a single subject (use get_subject_performance).' },
  { name: 'get_accuracy_trend', handler: 'getAccuracyTrend', allowed: ['periodDays'], properties: { periodDays: PERIOD_SCHEMA }, defaultPeriod: true,
    description: 'Same underlying data as progress trend, focused on accuracy change current vs previous window. Use only when the student asks specifically about accuracy trend/change.' },
  { name: 'get_subject_performance', handler: 'getSubjectPerformance', allowed: ['from', 'to', 'periodDays', 'subjectId'], properties: { from: FROM_PROP(), to: TO_PROP(), periodDays: PERIOD_SCHEMA, subjectId: S('Subject id to filter to one subject') }, defaultPeriod: true,
    description: 'Per-subject totals/accuracy, optionally current vs previous window deltas. Use for a named subject or subject comparison. periodDays and from/to are mutually exclusive - pass one or the other, never both.' },
  { name: 'get_topic_performance', handler: 'getTopicPerformance', allowed: ['from', 'to', 'subjectId', 'topicId', 'page', 'limit'], properties: { from: FROM_PROP(), to: TO_PROP(), subjectId: S('Subject id filter'), topicId: S('Topic id filter'), page: PAGE_PROP(), limit: LIMIT_PROP() },
    description: 'Per-topic attempts/accuracy/classification. Use for a topic or topic list in a subject. Topics with too little data are classified insufficient_data - report that, do not label them weak/strong.' },
  { name: 'get_topic_weakness', handler: 'getTopicWeakness', allowed: ['from', 'to', 'subjectId', 'page', 'limit'], properties: { from: FROM_PROP(), to: TO_PROP(), subjectId: S('Subject id filter'), page: PAGE_PROP(), limit: LIMIT_PROP() },
    description: 'Weakest classified topics (low accuracy, enough attempts), worst first. Use for "which topics should I improve / weakest topics". Do not use periodDays; use from/to if a range is wanted.' },
  { name: 'get_topic_strength', handler: 'getTopicStrength', allowed: ['from', 'to', 'subjectId', 'page', 'limit'], properties: { from: FROM_PROP(), to: TO_PROP(), subjectId: S('Subject id filter'), page: PAGE_PROP(), limit: LIMIT_PROP() },
    description: 'Strongest classified topics (high accuracy, enough attempts), best first. Use for "which topics am I good at / strongest topics". Do not use periodDays.' },
  { name: 'get_exam_comparison', handler: 'getExamComparison', allowed: ['historyIds', 'historyId', 'examId'], properties: {
      historyIds: { type: SchemaType.ARRAY, description: 'Exactly the exam attempt (history) ids to compare - up to 2. Get ids from get_exam_history first.', items: { type: SchemaType.STRING } },
      historyId: S('Single exam attempt id'),
      examId: S('Exam paper id whose attempts should be compared'),
    },
    description: 'Compare two exam attempts (or attempts of one exam paper) with deltas. Use for "compare my last two exams". First call get_exam_history if attempt ids are not already known from this conversation.' },
  { name: 'get_study_activity', handler: 'getStudyActivity', allowed: ['periodDays'], properties: { periodDays: PERIOD_SCHEMA }, defaultPeriod: true,
    description: 'Daily study activity (exams/practice/responses per day) for the window. Use for "how much did I study", daily habit or consistency questions. Do not use for accuracy trends (use get_progress_trend).' },
];

export const TOOL_DECLARATIONS: FunctionDeclaration[] = SPECS.map((s) => ({
  name: s.name,
  description: s.description,
  parameters: { type: SchemaType.OBJECT, properties: s.properties },
}));

const invalid = (message: string) => ({ error: 'invalid_arguments', message });
const MAX_ID = 128;

const parseId = (v: unknown): string | null | 'invalid' => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return 'invalid';
  const t = v.trim();
  if (!t) return null;
  return t.length > MAX_ID ? 'invalid' : t;
};

/** Runtime validation: never trust the model schema. Unknown keys (incl. any user identity keys) are stripped. */
export const validateToolArgs = (
  spec: ToolSpec,
  rawArgs: unknown,
): { ok: true; opts: StudentIntelligenceOptions } | { ok: false; error: ReturnType<typeof invalid> } => {
  const args: Record<string, unknown> = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
    ? (rawArgs as Record<string, unknown>) : {};
  const allowed = new Set(spec.allowed);
  // Only allowlisted keys survive. userId/user_id/studentId/id-shaped keys are NOT allowlisted anywhere, so they are dropped here and can never reach a handler.
  const pick = (k: string) => (allowed.has(k) ? args[k] : undefined);

  const opts: StudentIntelligenceOptions = {};
  let hasDateRange = false;
  let hasPeriod = false;

  if (allowed.has('from') || allowed.has('to')) {
    for (const key of ['from', 'to'] as const) {
      const v = pick(key);
      if (v === undefined || v === null || v === '') continue;
      if (typeof v !== 'string' || v.trim().length > 40 || Number.isNaN(Date.parse(v.trim()))) {
        return { ok: false, error: invalid(`Invalid ${key} date; use an ISO date`) };
      }
      opts[key] = v.trim();
      hasDateRange = true;
    }
    if (opts.from && opts.to && Date.parse(opts.from) > Date.parse(opts.to)) {
      return { ok: false, error: invalid('from must be before or equal to to') };
    }
  }

  if (allowed.has('periodDays')) {
    const v = pick('periodDays');
    if (v !== undefined && v !== null) {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isInteger(n) || !(PERIOD_DAYS as readonly number[]).includes(n)) {
        return { ok: false, error: invalid('periodDays must be one of 7, 30, 90') };
      }
      opts.periodDays = n as PeriodDays;
      hasPeriod = true;
    }
  }

  // Phase-1 forbids from/to + periodDays together on subjects; reject rather than guess.
  if (hasDateRange && hasPeriod) {
    return { ok: false, error: invalid('from/to and periodDays cannot be used together; pass only one') };
  }
  if (spec.defaultPeriod && !hasPeriod && !hasDateRange) opts.periodDays = 30;

  if (allowed.has('page')) {
    const v = pick('page');
    if (v !== undefined && v !== null) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) return { ok: false, error: invalid('page must be an integer >= 1') };
      opts.page = n;
    }
  }
  if (allowed.has('limit')) {
    const v = pick('limit');
    if (v === undefined || v === null) opts.limit = 10;
    else {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > TOOL_LIMIT_CAP) return { ok: false, error: invalid(`limit must be an integer between 1 and ${TOOL_LIMIT_CAP}`) };
      opts.limit = n;
    }
  }

  for (const key of ['subjectId', 'topicId', 'examId', 'historyId'] as const) {
    if (!allowed.has(key)) continue;
    const id = parseId(pick(key));
    if (id === 'invalid') return { ok: false, error: invalid(`${key} is invalid`) };
    if (id) opts[key] = id;
  }

  if (allowed.has('historyIds')) {
    const v = pick('historyIds');
    if (v !== undefined && v !== null) {
      if (!Array.isArray(v)) return { ok: false, error: invalid('historyIds must be an array of up to 2 ids') };
      const ids: string[] = [];
      for (const raw of v) {
        const id = parseId(raw);
        if (id === 'invalid' || id === null) return { ok: false, error: invalid('historyIds contains an invalid id') };
        if (!ids.includes(id)) ids.push(id);
      }
      if (ids.length > 2) return { ok: false, error: invalid('historyIds accepts at most 2 ids') };
      if (ids.length) opts.historyIds = ids;
    }
  }
  return { ok: true, opts };
};

const truncateResult = (spec: ToolSpec, result: unknown): unknown => {
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const items = (result as { items?: unknown }).items;
    const cap = spec.name === 'get_exam_history' ? EXAM_HISTORY_CAP : TOOL_LIMIT_CAP;
    if (Array.isArray(items) && items.length > cap) return { ...(result as object), items: items.slice(0, cap) };
  }
  return result;
};

export interface ToolRegistry {
  declarations: FunctionDeclaration[];
  names: string[];
  execute: (userId: string, name: string, args: Record<string, unknown>) => Promise<unknown>;
}

export const createToolRegistry = (handlers: ToolHandlers = defaultToolHandlers): ToolRegistry => {
  const byName = new Map(SPECS.map((s) => [s.name, s]));
  return {
    declarations: TOOL_DECLARATIONS,
    names: SPECS.map((s) => s.name),
    execute: async (userId, name, args) => {
      const spec = byName.get(name);
      if (!spec) return { error: 'unknown_tool', message: 'That data request is not available.' };
      const checked = validateToolArgs(spec, args);
      if (!checked.ok) return checked.error;
      try {
        // userId is the server-injected JWT identity parameter - the first arg only. Model args can never override it (validateToolArgs strips every identity key).
        const result = await handlers[spec.handler](userId, checked.opts);
        return truncateResult(spec, result);
      } catch {
        return { error: 'tool_execution_failed', message: 'That data could not be loaded right now.' };
      }
    },
  };
};

export const defaultToolRegistry = createToolRegistry();
