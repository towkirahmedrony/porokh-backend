
import { supabase } from '../../config/supabase';
import * as m from './studentIntelligence.metrics';
import type { SIPInput, SIHistoryRow, SIDetailRow, SILabel } from './studentIntelligence.metrics';
import type { StudentIntelligenceOptions } from './studentIntelligence.types';

/** Loader reuses progress.service patterns: fetchAllPages(PAGE 500), chunk IN 100. */
const IN_BATCH_SIZE = 100, PAGE_SIZE = 500;
type AnyObj = Record<string, any>;
const asArray = (v: unknown): AnyObj[] => (Array.isArray(v) ? (v as AnyObj[]) : []);
const fail = (scope: string, e: { message?: string } | null): never => { throw new Error(`Student intelligence ${scope} failed: ${e?.message ?? 'unknown error'}`); };
const MAX_ROWS_GUARD = 10000;
const fetchAllPages = async (scope: string, run: (f: number, t: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>, maxRows: number = MAX_ROWS_GUARD): Promise<AnyObj[]> => {
  const rows: AnyObj[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) fail(scope, error);
    const page = asArray(data); rows.push(...page);
    if (rows.length > maxRows) throw new Error('Student intelligence ' + scope + ' exceeded max rows guard (' + maxRows + ')');
    if (page.length < PAGE_SIZE) return rows;
  }
};
const chunk = <T,>(items: T[], size: number): T[][] => { const b: T[][] = []; for (let i = 0; i < items.length; i += size) b.push(items.slice(i, i + size)); return b; };
const toNum = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const toStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

const loadHistory = async (userId: string, opts?: StudentIntelligenceOptions): Promise<SIHistoryRow[]> => {
  // Same Dhaka-day bounds the pure metrics apply, pushed down to the query.
  const fromIso = opts?.from ? new Date(m.toRangeStartMs(opts.from)).toISOString() : null;
  const toIso = opts?.to ? new Date(m.toEndOfDayMs(opts.to)).toISOString() : null;
  const makeQuery = () => {
    let q = supabase.from('exam_history')
      .select('id, user_id, exam_id, score, total_marks, correct_count, wrong_count, skipped_count, time_taken, submitted_at, created_at, status, practice_mode')
      .eq('user_id', userId)
      .order('submitted_at', { ascending: true, nullsFirst: true }).order('id', { ascending: true });
    if (fromIso) q = q.gte('submitted_at', fromIso);
    if (toIso) q = q.lte('submitted_at', toIso);
    return q;
  };
  const data = await fetchAllPages('history', (from, to) => makeQuery().range(from, to));
  // Defense-in-depth: service-role client bypasses RLS, so re-assert ownership in code.
  return data.filter((r) => String(r.user_id) === userId).map((r) => ({
    id: String(r.id), exam_id: r.exam_id ?? null, score: toNum(r.score), total_marks: toNum(r.total_marks),
    correct_count: toNum(r.correct_count), wrong_count: toNum(r.wrong_count), skipped_count: toNum(r.skipped_count),
    time_taken: toNum(r.time_taken), submitted_at: r.submitted_at ?? null, created_at: r.created_at ?? null,
    status: r.status ?? null, practice_mode: r.practice_mode ?? null,
  }));
};

const loadDetails = async (historyIds: string[]): Promise<SIDetailRow[]> => {
  const rows: SIDetailRow[] = []; const allowed = new Set(historyIds);
  for (const batch of chunk(historyIds, IN_BATCH_SIZE)) {
    const data = await fetchAllPages('details', (from, to) =>
      supabase.from('exam_history_details')
        .select('id, created_at, exam_history_id, question_id, is_correct, questions ( subject_id, chapter_id, topic_id )')
        .in('exam_history_id', batch)
        .order('exam_history_id', { ascending: true }).order('question_id', { ascending: true }).order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to));
    for (const row of data) {
      const hid = String(row.exam_history_id);
      if (!allowed.has(hid)) continue;
      const q = Array.isArray(row.questions) ? row.questions[0] : row.questions;
      rows.push({ exam_history_id: hid, question_id: String(row.question_id), is_correct: typeof row.is_correct === 'boolean' ? row.is_correct : null, subject_id: q?.subject_id ?? null, chapter_id: q?.chapter_id ?? null, topic_id: q?.topic_id ?? null });
    }
  }
  return rows;
};

const loadLabels = async <T extends string>(table: string, ids: string[], extra: string): Promise<SILabel[]> => {
  if (!ids.length) return [];
  const { data, error } = await supabase.from(table).select(extra ? `id, ${extra}, name_bn, name_en` : 'id, name_bn, name_en').in('id', ids);
  if (error) fail(table, error);
  return asArray(data).map((r) => ({ id: String(r.id), name_bn: toStr(r.name_bn), name_en: r.name_en ?? null, ...(extra.includes('subject_id') ? { subject_id: r.subject_id ?? null } : {}), ...(extra.includes('chapter_id') ? { chapter_id: r.chapter_id ?? null } : {}) }));
};

const loadInput = async (userId: string, opts?: StudentIntelligenceOptions): Promise<SIPInput> => {
  const history = await loadHistory(userId, opts);
  const hids = history.map((r) => r.id);
  const details = hids.length ? await loadDetails(hids) : [];
  const uniq = (vals: (string | null)[]) => [...new Set(vals.filter((v): v is string => Boolean(v)))];
  const examIds = uniq(history.map((r) => r.exam_id));
  const [subjects, chapters, topics, examRows] = await Promise.all([
    loadLabels('subjects', uniq(details.map((d) => d.subject_id)), ''),
    loadLabels('chapters', uniq(details.map((d) => d.chapter_id)), 'subject_id'),
    loadLabels('topics', uniq(details.map((d) => d.topic_id)), 'chapter_id'),
    (async (): Promise<SILabel[]> => {
      if (!examIds.length) return [];
      const { data, error } = await supabase.from('exam_papers').select('id, title').in('id', examIds);
      if (error) fail('exam_papers', error);
      return asArray(data).map((r) => ({ id: String(r.id), name_bn: toStr(r.title), name_en: null }));
    })(),
  ]);
  // subject_id may be embedded in details but topic's subject via chapter needs chapters loaded; metrics handles via detailSubjectByTopic.
  return { history, details, subjects, chapters, topics, examTitles: examRows, now: Date.now() };
};

const APPROVED = 'full_name, class_level, "group", education_board, batch_year, hsc_batch, hsc_group, admission_targets, total_xp, current_streak';
export const getStudentProfile = async (userId: string) => {
  let res = await supabase.from('profiles').select(`id, ${APPROVED}`).eq('id', userId).maybeSingle();
  if (res.error && ((res.error as any).code === '42703' || (res.error as any).code === 'PGRST204')) {
    res = await supabase.from('profiles').select('id, full_name, "group", education_board, batch_year, hsc_batch, hsc_group, admission_targets, total_xp, current_streak').eq('id', userId).maybeSingle();
  }
  if (res.error) fail('profile', res.error);
  const row = res.data && String((res.data as any).id) === userId ? res.data : null;
  const profile = m.getStudentProfile(row as any);
  return { profile, meta: { data_status: profile ? 'available' as const : 'no_data' as const, records_considered: null, records_unit: 'attempts' as const, period: null, generated_at: new Date().toISOString() } };
};

export const getExamHistory = async (userId: string, opts?: StudentIntelligenceOptions) => m.getExamHistory(await loadInput(userId, opts), opts);
export const getPerformanceSummary = async (userId: string, opts?: StudentIntelligenceOptions) => m.getPerformanceSummary(await loadInput(userId, opts), opts);
export const getProgressTrend = async (userId: string, opts?: StudentIntelligenceOptions) => m.getProgressTrend(await loadInput(userId, opts), opts);
export const getAccuracyTrend = getProgressTrend;
export const getStudyActivity = async (userId: string, opts?: StudentIntelligenceOptions) => m.getStudyActivity(await loadInput(userId, opts), opts);
export const getSubjectPerformance = async (userId: string, opts?: StudentIntelligenceOptions) => m.getSubjectPerformance(await loadInput(userId, opts), opts);
export const getTopicPerformance = async (userId: string, opts?: StudentIntelligenceOptions) => m.getTopicPerformance(await loadInput(userId, opts), opts);
export const getTopicWeakness = async (userId: string, opts?: StudentIntelligenceOptions) => m.getTopicWeakness(await loadInput(userId, opts), opts);
export const getTopicStrength = async (userId: string, opts?: StudentIntelligenceOptions) => m.getTopicStrength(await loadInput(userId, opts), opts);
export const getExamComparison = async (userId: string, opts?: StudentIntelligenceOptions) => m.getExamComparison(await loadInput(userId, opts), opts);
