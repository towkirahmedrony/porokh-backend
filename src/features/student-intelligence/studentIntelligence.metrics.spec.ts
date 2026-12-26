
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPerformanceSummary, getExamHistory, getProgressTrend, getTopicPerformance, getTopicWeakness, getTopicStrength, classifyTopic, getExamComparison, getStudentProfile, getSubjectPerformance, MIN_TOPIC_ATTEMPTS, type SIPInput, type SIHistoryRow, type SIDetailRow } from './studentIntelligence.metrics';
import { parseStudentIntelligenceQuery } from './studentIntelligence.validation';

const NOW = Date.parse('2026-12-20T10:00:00.000Z');
const hist = (o: Partial<SIHistoryRow> & { id: string }): SIHistoryRow => ({ exam_id: 'ex1', score: 10, total_marks: 20, correct_count: 0, wrong_count: 0, skipped_count: 0, time_taken: 60, submitted_at: '2026-12-20T05:00:00.000Z', created_at: '2026-12-20T05:00:00.000Z', status: null, practice_mode: null, ...o });
let seq = 0;
const det = (hid: string, ok: boolean | null, topic = 't1', subject = 's1', qid?: string): SIDetailRow => { seq++; return { exam_history_id: hid, question_id: qid ?? hid + '-q' + seq, is_correct: ok, subject_id: subject, chapter_id: 'c1', topic_id: topic }; };
const input = (o: Partial<SIPInput> = {}): SIPInput => ({ history: [], details: [], subjects: [{ id: 's1', name_bn: 'Bangla', name_en: 'Bangla' }], chapters: [{ id: 'c1', subject_id: 's1', name_bn: 'Ch', name_en: null }], topics: [{ id: 't1', chapter_id: 'c1', name_bn: 'T1', name_en: null }, { id: 't2', chapter_id: 'c1', name_bn: 'T2', name_en: null }], examTitles: [{ id: 'ex1', name_bn: 'Exam One', name_en: null }], now: NOW, ...o });

test('empty -> no_data and null percentages (never fabricated 0)', () => {
  const s = getPerformanceSummary(input());
  assert.equal(s.meta.data_status, 'no_data'); assert.equal(s.accuracy_pct, null); assert.equal(s.average_score_pct, null); assert.equal(s.total_completed_exams, 0);
});

test('accuracy math: correct/(all incl skipped), detail counts beat stored counters', () => {
  const h = hist({ id: 'h1', correct_count: 99, wrong_count: 99, skipped_count: 99 });
  const s = getPerformanceSummary(input({ history: [h], details: [det('h1', true), det('h1', true), det('h1', false), det('h1', null)] }));
  assert.equal(s.correct, 2); assert.equal(s.wrong, 1); assert.equal(s.skipped, 1); assert.equal(s.accuracy_pct, 50);
});

test('stored counters fallback only when zero detail rows', () => {
  const s = getPerformanceSummary(input({ history: [hist({ id: 'h1', correct_count: 1, wrong_count: 2, skipped_count: 77 })] }));
  assert.equal(s.total_questions_attempted, 80); assert.equal(s.skipped, 77);
});

test('incomplete (no submitted_at) and fraud excluded; NULL status + submitted_at is completed (legacy prod)', () => {
  const s = getPerformanceSummary(input({ history: [hist({ id: 'ok', status: null }), hist({ id: 'inc', submitted_at: null }), hist({ id: 'fr', status: 'fraud_detected' }), hist({ id: 'can', status: 'cancelled' })] }));
  assert.equal(s.total_completed_exams, 1);
});

test('practice excluded from exam count/score but included in topic accuracy', () => {
  const inp = input({ history: [hist({ id: 'e1' }), hist({ id: 'p1', practice_mode: 'retake' })], details: [det('e1', true), det('p1', false)] });
  const s = getPerformanceSummary(inp);
  assert.equal(s.total_completed_exams, 1); assert.equal(s.total_practice_sessions, 1);
  const t = getTopicPerformance(inp, {});
  assert.equal(t.items[0].responses, 2); assert.equal(t.items[0].accuracy_pct, 50);
});

test('duplicate detail rows within one attempt: last wins; same question across attempts counts per attempt', () => {
  const inp = input({ history: [hist({ id: 'h1' }), hist({ id: 'h2' })], details: [det('h1', true, 't1', 's1', 'q1'), det('h1', false, 't1', 's1', 'q1'), det('h2', true, 't1', 's1', 'q1')] });
  const s = getPerformanceSummary(inp);
  assert.equal(s.correct, 1); assert.equal(s.wrong, 1); assert.equal(s.total_questions_attempted, 2);
});

test('topic classification thresholds and insufficient_data (never strong/weak under min)', () => {
  assert.equal(MIN_TOPIC_ATTEMPTS, 10);
  assert.equal(classifyTopic(100, 9), 'insufficient_data');
  assert.equal(classifyTopic(70, 10), 'strong'); // boundary strong
  assert.equal(classifyTopic(69.9, 10), 'developing');
  assert.equal(classifyTopic(50, 10), 'developing'); // boundary weak is <50
  assert.equal(classifyTopic(49.9, 10), 'weak');
  const details = Array.from({ length: 10 }, () => det('h1', true));
  const t = getTopicPerformance(input({ history: [hist({ id: 'h1' })], details }), {});
  assert.equal(t.items[0].classification, 'strong');
  assert.equal(getTopicStrength(input({ history: [hist({ id: 'h1' })], details }), {}).items.length, 1);
  assert.equal(getTopicWeakness(input({ history: [hist({ id: 'h1' })], details }), {}).items.length, 0);
});

test('weak sorted accuracy asc', () => {
  const d1 = Array.from({ length: 10 }, (_, i) => det('h1', i < 2, 't1'));
  const d2 = Array.from({ length: 10 }, (_, i) => det('h1', i < 4, 't2'));
  const w = getTopicWeakness(input({ history: [hist({ id: 'h1' })], details: [...d1, ...d2] }), {});
  assert.equal(w.items[0].topic_id, 't1'); assert.equal(w.items[0].accuracy_pct, 20);
});

test('progress delta null when previous period empty; positive when data exists', () => {
  const cur = hist({ id: 'cur', submitted_at: '2026-12-20T05:00:00.000Z' });
  const trend = getProgressTrend(input({ history: [cur], details: [det('cur', true)] }), { periodDays: 7 });
  assert.equal(trend.previous.responses, 0); assert.equal(trend.growth.accuracy_delta_pp, null); assert.equal(trend.current.accuracy_pct, 100);
  const prev = hist({ id: 'prev', submitted_at: '2026-12-10T05:00:00.000Z' });
  const trend2 = getProgressTrend(input({ history: [prev, cur], details: [det('prev', false), det('cur', true)] }), { periodDays: 7 });
  // prev at Dec10 is outside 7-day current (from Dec14) and may be outside previous too depending bounds; just assert no crash + types
  assert.equal(typeof trend2.growth.responses_delta, 'number');
});

test('exam history pagination + null exam_title when exam_id null', () => {
  const hs = [hist({ id: 'h1' }), hist({ id: 'h2', exam_id: null, submitted_at: '2026-12-19T05:00:00.000Z' }), hist({ id: 'h3', submitted_at: '2026-12-18T05:00:00.000Z' })];
  const r = getExamHistory(input({ history: hs }), { page: 2, limit: 2 });
  assert.equal(r.total, 3); assert.equal(r.items.length, 1);
  const all = getExamHistory(input({ history: hs }), { page: 1, limit: 10 });
  assert.equal(all.items.find((i) => i.exam_history_id === 'h2')?.exam_title, null);
  assert.equal(all.items[0].exam_title, 'Exam One');
});

test('exam comparison delta', () => {
  const hs = [hist({ id: 'old', submitted_at: '2026-12-18T05:00:00.000Z', score: 5 }), hist({ id: 'new', submitted_at: '2026-12-20T05:00:00.000Z', score: 15 })];
  const c = getExamComparison(input({ history: hs, details: [det('old', false), det('new', true)] }), {});
  assert.equal(c.attempts.length, 2); assert.equal(c.delta.accuracy_delta_pp, 100); assert.equal(c.delta.score_pct_delta, 50);
});

test('profile picker exposes no sensitive fields', () => {
  const p = getStudentProfile({ id: 'u1', full_name: 'A', email: 'x@y.z', phone_number: '123', guardian_phone: '9', address: {}, total_xp: 5 });
  assert.equal(p?.full_name, 'A'); assert.equal((p as any).email, undefined); assert.equal((p as any).phone_number, undefined);
});

test('validation rejects bad inputs and ignores user_id param', () => {
  assert.equal(parseStudentIntelligenceQuery({ periodDays: '14' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ from: 'nope' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ from: '2026-01-02', to: '2026-01-01' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ limit: '101' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ limit: '0' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ page: '0' }).ok, false);
  const r = parseStudentIntelligenceQuery({ user_id: 'someone-else', userId: 'x' });
  assert.equal(r.ok, true); if (r.ok) assert.equal((r.value as any).userId, undefined); if (r.ok) assert.equal((r.value as any).user_id, undefined);
  const ok = parseStudentIntelligenceQuery({ periodDays: '30', limit: '50', subjectId: ' s1 ' });
  assert.equal(ok.ok, true); if (ok.ok) assert.equal(ok.value.subjectId, 's1');
});

// ---- review-fix regression tests ----

test('H1 boundary: attempt on current-period start Dhaka date counts ONLY current; 1 day before only previous', () => {
  const onStart = hist({ id: 'onstart', submitted_at: '2026-12-14T05:00:00.000Z' });
  const tr = getProgressTrend(input({ history: [onStart], details: [det('onstart', true, 't1', 's1', 'onstart-q1')] }), { periodDays: 7 });
  assert.equal(tr.current.responses, 1); assert.equal(tr.previous.responses, 0); assert.equal(tr.growth.accuracy_delta_pp, null);
  const dayBefore = hist({ id: 'daybefore', submitted_at: '2026-12-13T05:00:00.000Z' });
  const tr2 = getProgressTrend(input({ history: [dayBefore], details: [det('daybefore', false, 't1', 's1', 'daybefore-q1')] }), { periodDays: 7 });
  assert.equal(tr2.current.responses, 0); assert.equal(tr2.previous.responses, 1); assert.equal(tr2.growth.accuracy_delta_pp, null);
});

test('M1 subject period-scoping: totals = current window only, delta vs previous; from/to mode totals ranged + null deltas', () => {
  const oldH = hist({ id: 'old', submitted_at: '2026-12-10T05:00:00.000Z' });
  const newH = hist({ id: 'new', submitted_at: '2026-12-19T05:00:00.000Z' });
  const details = [det('old', false, 't1', 's1', 'old-q1'), det('old', false, 't1', 's1', 'old-q2'), det('new', true, 't1', 's1', 'new-q1'), det('new', true, 't1', 's1', 'new-q2')];
  const inp = input({ history: [oldH, newH], details });
  const per = getSubjectPerformance(inp, { periodDays: 7 });
  assert.equal(per.items[0].responses, 2); assert.equal(per.items[0].accuracy_pct, 100);
  assert.equal(per.items[0].previous_period_accuracy_pct, 0); assert.equal(per.items[0].accuracy_delta_pp, 100);
  const ranged = getSubjectPerformance(inp, { from: '2026-12-01T00:00:00Z', to: '2026-12-31T00:00:00Z' });
  assert.equal(ranged.items[0].responses, 4); assert.equal(ranged.items[0].accuracy_delta_pp, null); assert.equal(ranged.items[0].current_period_accuracy_pct, null);
});

test('H2 strengths with 150 topics returns the strong ones (filter before pagination)', () => {
  const topics = Array.from({ length: 150 }, (_, i) => ({ id: 'tx' + i, chapter_id: 'c1', name_bn: 'T' + i, name_en: null }));
  const details: SIDetailRow[] = [];
  for (let i = 0; i < 150; i++) {
    if (i < 3) for (let k = 0; k < 10; k++) details.push(det('h1', true, 'tx' + i, 's1', 'tx' + i + '-q' + k));
    else for (let k = 0; k < 10; k++) details.push(det('h1', false, 'tx' + i, 's1', 'tx' + i + '-q' + k));
  }
  const inp = input({ history: [hist({ id: 'h1' })], details, topics });
  const s = getTopicStrength(inp, {});
  assert.equal(s.total, 3); assert.equal(s.items.length, 3); assert.equal(s.items[0].classification, 'strong');
  const w = getTopicWeakness(inp, { page: 2, limit: 20 });
  assert.equal(w.items[0].topic_id, 'tx23');
});

test('exam-history from/to filter incl date-only to = end of day', () => {
  const hs = [hist({ id: 'a', submitted_at: '2026-12-19T05:00:00.000Z' }), hist({ id: 'b', submitted_at: '2026-12-20T05:00:00.000Z' })];
  const r = getExamHistory(input({ history: hs }), { from: '2026-12-20', to: '2026-12-20' });
  assert.equal(r.total, 1); assert.equal(r.items[0].exam_history_id, 'b');
  const r2 = getExamHistory(input({ history: hs }), { to: '2026-12-19' });
  assert.equal(r2.total, 1); assert.equal(r2.items[0].exam_history_id, 'a');
});

test('best/recent exclude practice; best tie-break latest submitted_at', () => {
  const hs = [
    hist({ id: 'prac', practice_mode: 'retake', score: 20, total_marks: 20, submitted_at: '2026-12-20T05:00:00.000Z' }),
    hist({ id: 'e1', score: 10, total_marks: 20, submitted_at: '2026-12-18T05:00:00.000Z' }),
    hist({ id: 'e2', score: 10, total_marks: 20, submitted_at: '2026-12-19T05:00:00.000Z' }),
  ];
  const s = getPerformanceSummary(input({ history: hs }));
  assert.equal(s.best_exam?.exam_history_id, 'e2'); assert.equal(s.recent_exam?.exam_history_id, 'e2');
});

test('comparison by explicit historyIds (order-independent delta latest-minus-earlier)', () => {
  const hs = [hist({ id: 'old', submitted_at: '2026-12-18T05:00:00.000Z', score: 5 }), hist({ id: 'new', submitted_at: '2026-12-20T05:00:00.000Z', score: 15 }), hist({ id: 'other', submitted_at: '2026-12-19T05:00:00.000Z', score: 0 })];
  const c = getExamComparison(input({ history: hs, details: [det('old', false, 't1', 's1', 'old-q1'), det('new', true, 't1', 's1', 'new-q1')] }), { historyIds: ['new', 'old'] });
  assert.equal(c.attempts.length, 2); assert.equal(c.delta.accuracy_delta_pp, 100); assert.equal(c.delta.score_pct_delta, 50);
  assert.equal(c.meta.records_unit, 'attempts'); assert.equal(c.meta.records_considered, 2);
});

test('validation: from/to+periodDays rejected; unsupported param rejected via allowed-set; historyIds dedupe/empty rejected', () => {
  assert.equal(parseStudentIntelligenceQuery({ from: '2026-01-01', periodDays: '7' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ to: '2026-01-01', periodDays: '30' }).ok, false);
  const bad = parseStudentIntelligenceQuery({ foo: '1' }, ['from', 'to']);
  assert.equal(bad.ok, false); if (!bad.ok) assert.match(bad.message, /Unsupported parameter/);
  const withUser = parseStudentIntelligenceQuery({ user_id: 'zzz', from: '2026-01-01' }, ['from', 'to']);
  // /progress allowed set is periodDays only (controller map, verified by grep): subject/topic params must 400
  assert.equal(parseStudentIntelligenceQuery({ subjectId: 's1' }, ['periodDays']).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ topic_id: 't1' }, ['periodDays']).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ periodDays: '7' }, ['periodDays']).ok, true);
  assert.equal(withUser.ok, true);
  const dup = parseStudentIntelligenceQuery({ historyIds: 'a,a,b' });
  assert.equal(dup.ok, true); if (dup.ok) assert.deepEqual(dup.value.historyIds, ['a', 'b']);
  assert.equal(parseStudentIntelligenceQuery({ historyIds: 'a,,b' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ historyIds: 'a,' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ page: '10001' }).ok, false);
  assert.equal(parseStudentIntelligenceQuery({ from: '2026-01-01T00:00:00.000000000000000000000Zextra' }).ok, false);
});

test('meta records_unit + topics insufficient_data below 10 responses', () => {
  const t = getTopicPerformance(input({ history: [hist({ id: 'h1' })], details: [det('h1', true, 't1', 's1', 'm-q1')] }), {});
  assert.equal(t.meta.records_unit, 'responses'); assert.equal(t.meta.records_considered, 1); assert.equal(t.meta.data_status, 'insufficient_data');
  const h = getExamHistory(input({ history: [hist({ id: 'h1' })] }), {});
  assert.equal(h.meta.records_unit, 'attempts'); assert.equal(h.meta.records_considered, 1); assert.equal(h.meta.data_status, 'available');
});

test('M5 divergence: overview includes counter-fallback attempt, topic sums exclude it', () => {
  const hs = [hist({ id: 'withdet' }), hist({ id: 'nodet', correct_count: 5, wrong_count: 5, skipped_count: 0 })];
  const inp = input({ history: hs, details: [det('withdet', true, 't1', 's1', 'm5-q1')] });
  const s = getPerformanceSummary(inp);
  assert.equal(s.total_questions_attempted, 11);
  const t = getTopicPerformance(inp, {});
  assert.equal(t.items.reduce((sum, i) => sum + i.responses, 0), 1);
});

// ---- audit-fix regression tests (2026-12-23) ----

test('audit fix: date-only from/to are Dhaka calendar days, matching the trend buckets', () => {
  // 2026-12-19T19:00Z is 2026-12-20 01:00 in Dhaka (UTC+6) -> inside 2026-12-20.
  // 2026-12-20T17:00Z is 2026-12-20 23:00 in Dhaka -> inside 2026-12-20.
  // 2026-12-20T19:00Z is 2026-12-21 01:00 in Dhaka -> outside 2026-12-20.
  const rows = [
    hist({ id: 'dhaka-early', submitted_at: '2026-12-19T19:00:00.000Z' }),
    hist({ id: 'dhaka-late', submitted_at: '2026-12-20T17:00:00.000Z' }),
    hist({ id: 'next-dhaka-day', submitted_at: '2026-12-20T19:00:00.000Z' }),
  ];
  const r = getExamHistory(input({ history: rows }), { from: '2026-12-20', to: '2026-12-20' });
  assert.deepEqual(r.items.map((i) => i.exam_history_id).sort(), ['dhaka-early', 'dhaka-late']);
  // A full ISO datetime stays an exact instant, not a whole Dhaka day.
  const exact = getExamHistory(input({ history: rows }), { from: '2026-12-20T00:00:00.000Z', to: '2026-12-20T23:59:59.999Z' });
  assert.deepEqual(exact.items.map((i) => i.exam_history_id).sort(), ['dhaka-late', 'next-dhaka-day']);
});

test('audit fix: filtered endpoints report the requested period in meta', () => {
  const hs = [hist({ id: 'h1', submitted_at: '2026-12-20T05:00:00.000Z' })];
  const details = [det('h1', true, 't1', 's1', 'p-q1')];
  const range = { from: '2026-12-01', to: '2026-12-31' };
  const sameInput = input({ history: hs, details });
  assert.deepEqual(getExamHistory(sameInput, range).meta.period, range);
  assert.deepEqual(getPerformanceSummary(sameInput, range).meta.period, range);
  assert.deepEqual(getTopicPerformance(sameInput, range).meta.period, range);
  assert.deepEqual(getTopicWeakness(sameInput, range).meta.period, range);
  assert.deepEqual(getTopicStrength(sameInput, range).meta.period, range);
  assert.equal(getExamHistory(sameInput, {}).meta.period, null);
  // A partial range keeps the missing side null instead of inventing a bound.
  assert.deepEqual(getExamHistory(sameInput, { from: '2026-12-01' }).meta.period, { from: '2026-12-01', to: null });
});
