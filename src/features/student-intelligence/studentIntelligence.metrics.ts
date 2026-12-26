
/**
 * Pure deterministic student-intelligence aggregations.
 * Inputs are rows already scoped to ONE user by the loader (service role
 * client, eq user_id=JWT sub). No DB access here -> unit-testable.
 *
 * Rules (aligned with progress.metrics):
 * - accuracy_pct = correct / (correct+wrong+skipped); null when denominator 0.
 * - average_score_pct = mean(score/total_marks*100) over non-practice scored
 *   completed attempts.
 * - practice_mode non-null = practice: excluded from exam counts/score trend,
 *   INCLUDED in question-level subject/topic accuracy and study activity.
 * - completed: submitted_at NOT NULL (parseable) AND status distinct from
 *   'fraud_detected'/'cancelled'. Legacy prod rows have status NULL + submitted_at set.
 * - Counters vs details (verified prod discrepancy): detail-derived counts are
 *   source of truth when an attempt has >=1 detail row; stored counters are
 *   fallback only for attempts with zero detail rows. (Prod: 1/12 rows had
 *   counters 1/2/77=80 vs 75 detail rows 1/2/72.)
 * - Duplicate detail rows for same (history_id, question_id) within one
 *   attempt: keep LAST row in input order. Same question across DIFFERENT
 *   attempts counts once per attempt (details are per-attempt rows).
 *
 * M5 divergence: overview totals INCLUDE counter-fallback attempts that have
 * no detail rows; subject/topic sums cover detail rows only, so they may differ.
 */
import { dhakaDateKey } from '../progress/progress.metrics';
import type { DataStatus, StudentIntelligenceOptions, StudentProfile, intelligenceMeta } from './studentIntelligence.types';

export const MIN_TOPIC_ATTEMPTS = 10;
export const STRONG_ACCURACY_PCT = 70;
export const WEAK_ACCURACY_PCT = 50;
export const MIN_EXAMS_FOR_AVAILABLE = 3;

export interface SIHistoryRow {
  id: string; exam_id: string | null; score: number | null; total_marks: number | null;
  correct_count: number | null; wrong_count: number | null; skipped_count: number | null;
  time_taken: number | null; submitted_at: string | null; created_at: string | null;
  status: string | null; practice_mode: string | null;
}
export interface SIDetailRow {
  exam_history_id: string; question_id: string; is_correct: boolean | null;
  subject_id: string | null; chapter_id: string | null; topic_id: string | null;
}
export interface SILabel { id: string; name_bn: string | null; name_en: string | null; subject_id?: string | null; chapter_id?: string | null; }
export interface SIPInput {
  history: SIHistoryRow[]; details: SIDetailRow[];
  subjects: SILabel[]; chapters: SILabel[]; topics: SILabel[];
  examTitles: SILabel[]; profile?: Record<string, unknown> | null; now?: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const pct = (part: number, whole: number): number | null => (whole > 0 ? round2((part / whole) * 100) : null);
const num = (v: unknown): number | null => { const n = Number(v); return v !== null && v !== undefined && Number.isFinite(n) ? n : null; };
const EXCLUDED_STATUS = new Set(['fraud_detected', 'cancelled']);
export const isCompletedAttempt = (r: SIHistoryRow): boolean =>
  Boolean(r.submitted_at) && !Number.isNaN(Date.parse(r.submitted_at as string)) && !EXCLUDED_STATUS.has(String(r.status ?? '').toLowerCase());
export const isPracticeAttempt = (r: SIHistoryRow): boolean => Boolean(r.practice_mode);
const attemptTs = (r: SIHistoryRow): number => Date.parse(r.submitted_at || r.created_at || '');

/**
 * records_considered unit is explicit via records_unit ('responses'|'attempts').
 * data_status: 'no_data' when records is 0 (or null); when opts.minResponses is
 * set, 'insufficient_data' while records < minResponses, else 'available'.
 * Legacy opts.examCount kept for compatibility: exams < MIN_EXAMS_FOR_AVAILABLE -> insufficient_data.
 */
export const buildMeta = (records: number | null, period: intelligenceMeta['period'], now: number, opts?: { examCount?: number; unit?: 'responses' | 'attempts'; minResponses?: number }): intelligenceMeta => {
  let data_status: DataStatus = 'available';
  if (records === null || records === 0) data_status = 'no_data';
  else if (opts?.minResponses !== undefined && records < opts.minResponses) data_status = 'insufficient_data';
  else if (opts?.examCount !== undefined && opts.examCount < MIN_EXAMS_FOR_AVAILABLE) data_status = 'insufficient_data';
  return { data_status, records_considered: records, records_unit: opts?.unit ?? 'responses', period: period ?? null, generated_at: new Date(now).toISOString() };
};
const noMeta = (now: number): intelligenceMeta => buildMeta(0, null, now);

/** Approved profile fields only - never email/phone/guardian/address. */
export const getStudentProfile = (row: Record<string, unknown> | null | undefined): StudentProfile | null => {
  if (!row) return null;
  const str = (k: string) => (typeof row[k] === 'string' && (row[k] as string).trim() ? (row[k] as string) : null);
  const targets = Array.isArray(row.admission_targets) ? (row.admission_targets as unknown[]).filter((x): x is string => typeof x === 'string') : [];
  return {
    id: String(row.id ?? ''), full_name: str('full_name'), class_level: str('class_level'),
    group: str('group'), education_board: str('education_board'), batch_year: str('batch_year'),
    hsc_batch: str('hsc_batch'), hsc_group: str('hsc_group'), admission_targets: targets,
    total_xp: num(row.total_xp) ?? 0, current_streak: num(row.current_streak) ?? 0,
  };
};

const dedupeDetails = (details: SIDetailRow[]): SIDetailRow[] => {
  const map = new Map<string, SIDetailRow>();
  for (const d of details) map.set(d.exam_history_id + '|' + d.question_id, d); // last wins
  return [...map.values()];
};

interface Counts { correct: number; wrong: number; skipped: number; responses: number; }
const detailCounts = (details: SIDetailRow[]) => {
  const byHistory = new Map<string, Counts>();
  const byHistorySubject = new Map<string, Counts>();
  const byHistoryTopic = new Map<string, Counts>();
  const bump = (m: Map<string, Counts>, k: string, ok: boolean | null) => {
    const c = m.get(k) ?? { correct: 0, wrong: 0, skipped: 0, responses: 0 };
    c.responses++; if (ok === true) c.correct++; else if (ok === false) c.wrong++; else c.skipped++;
    m.set(k, c);
  };
  for (const d of details) {
    bump(byHistory, d.exam_history_id, d.is_correct);
    if (d.subject_id) bump(byHistorySubject, d.exam_history_id + '|' + d.subject_id, d.is_correct);
    if (d.topic_id) bump(byHistoryTopic, d.exam_history_id + '|' + d.topic_id, d.is_correct);
  }
  return { byHistory, byHistorySubject, byHistoryTopic };
};

/** Effective counts: detail-derived if any details for the attempt, else stored counters. */
const effectiveCounts = (r: SIHistoryRow, byHistory: Map<string, Counts>): Counts => {
  const d = byHistory.get(r.id);
  if (d && d.responses > 0) return d;
  const c = Math.max(0, Math.trunc(num(r.correct_count) ?? 0));
  const w = Math.max(0, Math.trunc(num(r.wrong_count) ?? 0));
  const s = Math.max(0, Math.trunc(num(r.skipped_count) ?? 0));
  return { correct: c, wrong: w, skipped: s, responses: c + w + s };
};

const scorePct = (r: SIHistoryRow): number | null => {
  const sc = num(r.score), tm = num(r.total_marks);
  return sc !== null && tm !== null && tm > 0 ? round2((sc / tm) * 100) : null;
};
/**
 * Range bounds are Dhaka calendar days for date-only input (YYYY-MM-DD), the
 * same day definition the trend buckets use; full ISO datetimes stay exact.
 * Dhaka is UTC+6 all year (no DST), so a Dhaka day starts 6h before UTC midnight.
 */
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const toRangeStartMs = (from: string): number => {
  const t = Date.parse(from);
  return DATE_ONLY.test(from.trim()) ? t - DHAKA_OFFSET_MS : t;
};
export const toEndOfDayMs = (to: string): number => {
  const t = Date.parse(to);
  return DATE_ONLY.test(to.trim()) ? t + 86_399_999 - DHAKA_OFFSET_MS : t;
};
const inRange = (r: SIHistoryRow, opts?: StudentIntelligenceOptions | null): boolean => {
  const t = Date.parse(r.submitted_at || r.created_at || '');
  if (Number.isNaN(t)) return false;
  if (opts?.from && t < toRangeStartMs(opts.from)) return false;
  if (opts?.to && t > toEndOfDayMs(opts.to)) return false;
  return true;
};
const rangePeriod = (opts?: StudentIntelligenceOptions | null): intelligenceMeta['period'] =>
  opts?.from || opts?.to ? { from: opts.from ?? null, to: opts.to ?? null } : null;

interface Prepared { completed: SIHistoryRow[]; details: SIDetailRow[]; byHistory: Map<string, Counts>; titles: Map<string, string | null>; now: number; }
const prepare = (input: SIPInput, opts?: StudentIntelligenceOptions | null, includePractice = true): Prepared => {
  const now = input.now ?? Date.now();
  const details = dedupeDetails(input.details ?? []);
  const { byHistory } = detailCounts(details);
  let completed = (input.history ?? []).filter(isCompletedAttempt).filter((r) => inRange(r, opts));
  if (!includePractice) completed = completed.filter((r) => !isPracticeAttempt(r));
  return { completed, details, byHistory, titles: new Map((input.examTitles ?? []).map((t) => [t.id, t.name_bn ?? (t as any).title ?? null])), now };
};

const summarizeRows = (rows: SIHistoryRow[], byHistory: Map<string, Counts>) => {
  const examRows = rows.filter((r) => !isPracticeAttempt(r));
  let correct = 0, wrong = 0, skipped = 0, attempted = 0;
  for (const r of rows) { const c = effectiveCounts(r, byHistory); correct += c.correct; wrong += c.wrong; skipped += c.skipped; attempted += c.responses; }
  const pcts = examRows.map(scorePct).filter((v): v is number => v !== null);
  const avg = pcts.length ? round2(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null;
  const best = examRows.map((r) => ({ row: r, pct: scorePct(r) })).filter((e): e is { row: SIHistoryRow; pct: number } => e.pct !== null).sort((a, b) => b.pct - a.pct || attemptTs(b.row) - attemptTs(a.row) || b.row.id.localeCompare(a.row.id))[0] ?? null;
  const recent = [...examRows].sort((a, b) => attemptTs(b) - attemptTs(a) || b.id.localeCompare(a.id))[0] ?? null;
  return { examRows, correct, wrong, skipped, attempted, avg, best, recent };
};

export const getPerformanceSummary = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const p = prepare(input, opts);
  const s = summarizeRows(p.completed, p.byHistory);
  const period = rangePeriod(opts);
  const toExam = (r: SIHistoryRow | null) => r ? { exam_history_id: r.id, exam_id: r.exam_id, exam_date: r.submitted_at || r.created_at, score_pct: scorePct(r), score: num(r.score), total_marks: num(r.total_marks) } : null;
  return {
    total_completed_exams: s.examRows.length,
    total_practice_sessions: p.completed.filter(isPracticeAttempt).length,
    total_questions_attempted: s.attempted,
    correct: s.correct, wrong: s.wrong, skipped: s.skipped,
    accuracy_pct: pct(s.correct, s.attempted),
    average_score_pct: s.avg,
    best_exam: toExam(s.best?.row ?? null),
    recent_exam: toExam(s.recent),
    meta: buildMeta(s.attempted, period, p.now, { unit: 'responses', minResponses: MIN_TOPIC_ATTEMPTS }),
  };
};

export const getExamHistory = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const p = prepare(input, opts);
  const page = opts?.page ?? 1, limit = opts?.limit ?? 20;
  let rows = [...p.completed].sort((a, b) => attemptTs(b) - attemptTs(a));
  if (opts?.examId) rows = rows.filter((r) => r.exam_id === opts.examId || r.id === opts.examId);
  const items = rows.map((r) => {
    const c = effectiveCounts(r, p.byHistory);
    return {
      exam_history_id: r.id, exam_id: r.exam_id, exam_title: r.exam_id ? (p.titles.get(r.exam_id) ?? null) : null,
      exam_date: r.submitted_at || r.created_at, is_practice: isPracticeAttempt(r), practice_mode: r.practice_mode,
      total_questions: c.responses, attempted: c.responses, correct: c.correct, wrong: c.wrong, skipped: c.skipped,
      score: num(r.score), total_marks: num(r.total_marks), score_pct: scorePct(r),
      accuracy_pct: pct(c.correct, c.responses), time_taken_sec: num(r.time_taken),
    };
  });
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit, meta: buildMeta(items.length, rangePeriod(opts), p.now, { unit: 'attempts' }) };
};

const shiftDateKey = (key: string, deltaDays: number): string => {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};
/**
 * Dhaka CALENDAR-date windows (never ms arithmetic on a non-midnight instant):
 * current = [endKey-(periodDays-1) .. endKey]; previous = the day before
 * current.start minus (periodDays-1) .. day before current.start. No overlap.
 */
const periodBounds = (now: number, periodDays: number) => {
  const endKey = dhakaDateKey(new Date(now).toISOString()) ?? '';
  const startKey = shiftDateKey(endKey, -(periodDays - 1));
  const prevEndKey = shiftDateKey(startKey, -1);
  const prevStartKey = shiftDateKey(prevEndKey, -(periodDays - 1));
  return { startKey, endKey, prevStartKey, prevEndKey };
};
const emptyDay = (date: string) => ({ date, exams: 0, practice_sessions: 0, responses: 0, correct: 0, wrong: 0, skipped: 0 });
const nextKey = (key: string) => { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

export const getProgressTrend = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const periodDays = opts?.periodDays ?? 30;
  const now = input.now ?? Date.now();
  const base = prepare(input, null);
  const b = periodBounds(now, periodDays);
  const days: ReturnType<typeof emptyDay>[] = [];
  for (let k = b.startKey; k <= b.endKey; k = nextKey(k)) days.push(emptyDay(k));
  const dayIdx = new Map(days.map((d, i) => [d.date, i]));
  const agg = (rows: SIHistoryRow[]) => summarizeRows(rows, base.byHistory);
  const curRows = base.completed.filter((r) => { const k = dhakaDateKey(r.submitted_at || r.created_at); return k !== null && k >= b.startKey && k <= b.endKey; });
  const prevRows = base.completed.filter((r) => { const k = dhakaDateKey(r.submitted_at || r.created_at); return k !== null && k >= b.prevStartKey && k <= b.prevEndKey; });
  for (const r of base.completed) {
    const k = dhakaDateKey(r.submitted_at || r.created_at); if (!k || !dayIdx.has(k)) continue;
    const day = days[dayIdx.get(k)!]; const c = effectiveCounts(r, base.byHistory);
    if (isPracticeAttempt(r)) day.practice_sessions++; else day.exams++;
    day.responses += c.responses; day.correct += c.correct; day.wrong += c.wrong; day.skipped += c.skipped;
  }
  const cur = agg(curRows), prev = agg(prevRows);
  const curAcc = pct(cur.correct, cur.attempted), prevAcc = pct(prev.correct, prev.attempted);
  const delta = (a: number | null, c: number | null) => (a === null || c === null ? null : round2(c - a));
  return {
    period_days: periodDays, daily: days,
    current: { exams: cur.examRows.length, practice_sessions: curRows.filter(isPracticeAttempt).length, responses: cur.attempted, correct: cur.correct, accuracy_pct: curAcc, avg_score_pct: cur.avg },
    previous: { exams: prev.examRows.length, practice_sessions: prevRows.filter(isPracticeAttempt).length, responses: prev.attempted, correct: prev.correct, accuracy_pct: prevAcc, avg_score_pct: prev.avg },
    growth: { accuracy_delta_pp: delta(prevAcc, curAcc), avg_score_delta_pp: delta(prev.avg, cur.avg), responses_delta: cur.attempted - prev.attempted, exams_delta: cur.examRows.length - prev.examRows.length },
    meta: buildMeta(cur.attempted, { from: b.startKey, to: b.endKey }, now, { unit: 'responses' }),
  };
};
export const getAccuracyTrend = getProgressTrend;

export const getStudyActivity = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const t = getProgressTrend(input, opts);
  return { period_days: t.period_days, days: t.daily.map((d) => ({ date: d.date, exams: d.exams, practice_sessions: d.practice_sessions, responses: d.responses, correct: d.correct })), meta: t.meta };
};

/**
 * M1 semantics: with periodDays, TOTALS are scoped to the CURRENT Dhaka
 * period window and deltas compare current vs previous equal-length window.
 * Without periodDays (from/to or unbounded), totals are scoped to from/to
 * (prepare filter) and all delta/current/previous fields are null.
 * Subjects with only previous-period activity are excluded in periodDays mode.
 */
export const getSubjectPerformance = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const now = input.now ?? Date.now();
  const periodDays = opts?.periodDays ?? null;
  const p = prepare(input, periodDays ? null : opts);
  const b = periodDays ? periodBounds(now, periodDays) : null;
  const histById = new Map(p.completed.map((r) => [r.id, r]));
  interface SubjAcc { correct: number; wrong: number; skipped: number; responses: number; hist: Set<string>; curC: number; curR: number; prevC: number; prevR: number; }
  const bySubject = new Map<string, SubjAcc>();
  for (const d of p.details) {
    const h = histById.get(d.exam_history_id); if (!h || !d.subject_id) continue;
    if (opts?.subjectId && d.subject_id !== opts.subjectId) continue;
    const k = dhakaDateKey(h.submitted_at || h.created_at);
    const inCur = b !== null && k !== null && k >= b.startKey && k <= b.endKey;
    const inPrev = b !== null && k !== null && k >= b.prevStartKey && k <= b.prevEndKey;
    if (b && !inCur && !inPrev) continue;
    const e = bySubject.get(d.subject_id) ?? { correct: 0, wrong: 0, skipped: 0, responses: 0, hist: new Set<string>(), curC: 0, curR: 0, prevC: 0, prevR: 0 };
    if (b && inPrev && !inCur) {
      if (d.is_correct === true) e.prevC++;
      e.prevR++;
    } else {
      e.responses++; e.hist.add(d.exam_history_id); e.curR++;
      if (d.is_correct === true) { e.correct++; e.curC++; } else if (d.is_correct === false) e.wrong++; else e.skipped++;
    }
    bySubject.set(d.subject_id, e);
  }
  const labels = new Map((input.subjects ?? []).map((s) => [s.id, s]));
  const items = [...bySubject.entries()]
    .filter(([, e]) => !b || e.responses > 0)
    .map(([subjectId, e]) => {
      const curAcc = b ? pct(e.curC, e.curR) : null;
      const prevAcc = b ? pct(e.prevC, e.prevR) : null;
      return {
        subject_id: subjectId, name_bn: labels.get(subjectId)?.name_bn ?? subjectId, name_en: labels.get(subjectId)?.name_en ?? null,
        attempted: e.responses, responses: e.responses, correct: e.correct, wrong: e.wrong, skipped: e.skipped,
        accuracy_pct: pct(e.correct, e.responses), exam_participation: e.hist.size,
        current_period_accuracy_pct: curAcc, previous_period_accuracy_pct: prevAcc,
        accuracy_delta_pp: curAcc === null || prevAcc === null ? null : round2(curAcc - prevAcc),
      };
    })
    .sort((a, b2) => b2.responses - a.responses);
  const period = b ? { from: b.startKey, to: b.endKey } : rangePeriod(opts);
  return { items, meta: buildMeta(items.reduce((s, i) => s + i.responses, 0), period, now, { unit: 'responses' }) };
};


type TopicClass = 'strong' | 'weak' | 'developing' | 'insufficient_data';
export const classifyTopic = (accuracy: number | null, responses: number, minAttempts = MIN_TOPIC_ATTEMPTS): TopicClass => {
  if (responses < minAttempts || accuracy === null) return 'insufficient_data';
  if (accuracy >= STRONG_ACCURACY_PCT) return 'strong';
  if (accuracy < WEAK_ACCURACY_PCT) return 'weak';
  return 'developing';
};

const topicsMeta = (totalResponses: number, now: number, period: intelligenceMeta['period']): intelligenceMeta =>
  buildMeta(totalResponses, period, now, { unit: 'responses', minResponses: MIN_TOPIC_ATTEMPTS });

/** All topics (every classification incl. insufficient_data), accuracy asc. Unpaginated. */
const collectTopics = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const p = prepare(input, opts);
  const histById = new Map(p.completed.map((r) => [r.id, r]));
  const topicMap = new Map<string, Counts & { last: number; hist: Set<string> }>();
  for (const d of p.details) {
    const h = histById.get(d.exam_history_id); if (!h || !d.topic_id) continue;
    if (opts?.topicId && d.topic_id !== opts.topicId) continue;
    if (opts?.subjectId && d.subject_id !== opts.subjectId) continue;
    const e = topicMap.get(d.topic_id) ?? { correct: 0, wrong: 0, skipped: 0, responses: 0, last: 0, hist: new Set<string>() };
    e.responses++; e.hist.add(d.exam_history_id); e.last = Math.max(e.last, attemptTs(h));
    if (d.is_correct === true) e.correct++; else if (d.is_correct === false) e.wrong++; else e.skipped++;
    topicMap.set(d.topic_id, e);
  }
  const topics = new Map((input.topics ?? []).map((t) => [t.id, t]));
  const chapters = new Map((input.chapters ?? []).map((c) => [c.id, c]));
  const subjects = new Map((input.subjects ?? []).map((s) => [s.id, s]));
  const detailSubjectByTopic = new Map<string, string | null>();
  for (const d of p.details) if (d.topic_id && d.subject_id && !detailSubjectByTopic.has(d.topic_id)) detailSubjectByTopic.set(d.topic_id, d.subject_id);
  return [...topicMap.entries()].map(([topicId, e]) => {
    const topic = topics.get(topicId); const chapter = topic?.chapter_id ? chapters.get(topic.chapter_id) : undefined;
    const subjectId = detailSubjectByTopic.get(topicId) ?? chapter?.subject_id ?? null;
    const subject = subjectId ? subjects.get(subjectId) : undefined;
    const acc = pct(e.correct, e.responses);
    return {
      topic_id: topicId, topic_name_bn: topic?.name_bn ?? null, topic_name_en: topic?.name_en ?? null,
      chapter_id: topic?.chapter_id ?? null, chapter_name_bn: chapter?.name_bn ?? null, chapter_name_en: chapter?.name_en ?? null,
      subject_id: subjectId, subject_name_bn: subject?.name_bn ?? null, subject_name_en: subject?.name_en ?? null,
      responses: e.responses, attempted: e.responses, correct: e.correct, wrong: e.wrong, skipped: e.skipped,
      accuracy_pct: acc, classification: classifyTopic(acc, e.responses),
      last_attempted_at: e.last ? new Date(e.last).toISOString() : null, exam_participation: e.hist.size,
    };
  }).sort((a, b2) => (a.accuracy_pct ?? 101) - (b2.accuracy_pct ?? 101) || b2.responses - a.responses);
};

export const getTopicPerformance = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const now = input.now ?? Date.now();
  const all = collectTopics(input, opts);
  const page = opts?.page ?? 1, limit = opts?.limit ?? 50;
  return { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit, meta: topicsMeta(all.reduce((s, i) => s + i.responses, 0), now, rangePeriod(opts)) };
};

// H2: filter the classified set FIRST over ALL topics, sort, then paginate
// with the caller's page/limit (never a forced page-1 slice first).
const topicSubset = (input: SIPInput, opts: StudentIntelligenceOptions | undefined, classification: TopicClass, asc: boolean) => {
  const now = input.now ?? Date.now();
  const all = collectTopics(input, opts);
  const filtered = all.filter((i) => i.classification === classification)
    .sort((a, b) => (asc ? (a.accuracy_pct ?? 0) - (b.accuracy_pct ?? 0) : (b.accuracy_pct ?? 0) - (a.accuracy_pct ?? 0)) || b.responses - a.responses);
  const page = opts?.page ?? 1, limit = opts?.limit ?? 20;
  return { items: filtered.slice((page - 1) * limit, page * limit), total: filtered.length, page, limit, meta: topicsMeta(all.reduce((s, i) => s + i.responses, 0), now, rangePeriod(opts)) };
};

export const getTopicWeakness = (input: SIPInput, opts?: StudentIntelligenceOptions) => topicSubset(input, opts, 'weak', true);
export const getTopicStrength = (input: SIPInput, opts?: StudentIntelligenceOptions) => topicSubset(input, opts, 'strong', false);


export const getExamComparison = (input: SIPInput, opts?: StudentIntelligenceOptions) => {
  const p = prepare(input, null, false);
  const sorted = [...p.completed].sort((a, b) => attemptTs(b) - attemptTs(a));
  let picked: SIHistoryRow[] = [];
  const ids = opts?.historyIds?.length ? opts.historyIds : opts?.historyId ? [opts.historyId] : [];
  if (ids.length) picked = ids.map((id) => p.completed.find((r) => r.id === id)).filter((r): r is SIHistoryRow => Boolean(r));
  else if (opts?.examId) picked = sorted.filter((r) => r.exam_id === opts.examId || r.id === opts.examId).slice(0, 2);
  else picked = sorted.slice(0, 2);
  const attempts = picked.map((r) => {
    const c = effectiveCounts(r, p.byHistory);
    return {
      exam_history_id: r.id, exam_id: r.exam_id, exam_title: r.exam_id ? (p.titles.get(r.exam_id) ?? null) : null,
      exam_date: r.submitted_at || r.created_at, total_questions: c.responses, correct: c.correct, wrong: c.wrong, skipped: c.skipped,
      score: num(r.score), total_marks: num(r.total_marks), score_pct: scorePct(r), accuracy_pct: pct(c.correct, c.responses), time_taken_sec: num(r.time_taken),
    };
  });
  const delta = (a: number | null, b: number | null) => (a === null || b === null ? null : round2(b - a));
  // delta = latest minus earlier (attempts[0] is most recent when picked unsorted-by-id case: sort desc for delta)
  const chrono = [...attempts].sort((a, b) => Date.parse(String(b.exam_date)) - Date.parse(String(a.exam_date)));
  return {
    attempts,
    delta: chrono.length >= 2 ? { accuracy_delta_pp: delta(chrono[1].accuracy_pct, chrono[0].accuracy_pct), score_pct_delta: delta(chrono[1].score_pct, chrono[0].score_pct) } : { accuracy_delta_pp: null, score_pct_delta: null },
    meta: buildMeta(attempts.length, null, p.now, { unit: 'attempts' }),
  };
};
export { noMeta };
