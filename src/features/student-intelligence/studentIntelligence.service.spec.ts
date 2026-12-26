import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Phase 1 loader checks against a fake Supabase client (no network, no real
 * database). Verifies the security boundary that cannot be seen from the pure
 * metrics: every query is scoped to the verified JWT user, foreign rows are
 * dropped even if the client returned them, and date-only ranges are pushed
 * down as Dhaka-day bounds.
 */

type Row = Record<string, any>;

type Query = {
  table: string;
  columns: string;
  filters: Array<{ type: 'eq' | 'in' | 'gte' | 'lte'; column: string; value: any }>;
  range: [number, number] | null;
};

const state: {
  exam_history: Row[];
  exam_history_details: Row[];
  questions: Row[];
  subjects: Row[];
  chapters: Row[];
  topics: Row[];
  exam_papers: Row[];
  profiles: Row[];
  queries: Query[];
  /** Simulates a client that returns another student's row despite the filter. */
  injectForeignHistoryRow: Row | null;
} = {
  exam_history: [],
  exam_history_details: [],
  questions: [],
  subjects: [],
  chapters: [],
  topics: [],
  exam_papers: [],
  profiles: [],
  queries: [],
  injectForeignHistoryRow: null,
};

const reset = () => {
  state.exam_history = [];
  state.exam_history_details = [];
  state.questions = [];
  state.subjects = [];
  state.chapters = [];
  state.topics = [];
  state.exam_papers = [];
  state.profiles = [];
  state.queries = [];
  state.injectForeignHistoryRow = null;
};

const project = (row: Row, columns: string): Row => {
  if (columns.trim() === '*') return row;
  const picked: Row = {};
  columns
    .split(',')
    .map((c) => c.trim())
    .forEach((c) => {
      if (c in row) picked[c] = row[c];
    });
  return picked;
};

const fakeSupabase = {
  from(table: string) {
    const query: Query = { table, columns: '*', filters: [], range: null };
    let single = false;

    const matches = (row: Row): boolean =>
      query.filters.every((f) => {
        if (f.type === 'eq') return String(row[f.column]) === String(f.value);
        if (f.type === 'in') return (f.value as unknown[]).some((v) => String(v) === String(row[f.column]));
        const ts = Date.parse(row[f.column]);
        if (Number.isNaN(ts)) return false;
        return f.type === 'gte' ? ts >= Date.parse(f.value) : ts <= Date.parse(f.value);
      });

    const builder: any = {
      select: (columns = '*') => {
        query.columns = columns;
        return builder;
      },
      eq: (column: string, value: any) => {
        query.filters.push({ type: 'eq', column, value });
        return builder;
      },
      in: (column: string, value: any[]) => {
        query.filters.push({ type: 'in', column, value });
        return builder;
      },
      gte: (column: string, value: any) => {
        query.filters.push({ type: 'gte', column, value });
        return builder;
      },
      lte: (column: string, value: any) => {
        query.filters.push({ type: 'lte', column, value });
        return builder;
      },
      order: () => builder,
      range: (from: number, to: number) => {
        query.range = [from, to];
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return builder;
      },
      single: () => {
        single = true;
        return builder;
      },
      then: (onFulfilled: any, onRejected: any) => {
        state.queries.push(query);
        let rows = ((state as unknown as Record<string, Row[]>)[table] ?? []).filter(matches);

        if (table === 'exam_history' && state.injectForeignHistoryRow) {
          rows = [...rows, state.injectForeignHistoryRow];
        }
        if (table === 'exam_history_details' && query.columns.includes('questions')) {
          rows = rows.map((row) => ({
            ...row,
            questions: state.questions.find((q) => String(q.id) === String(row.question_id)) ?? null,
          }));
        }
        if (query.range) rows = rows.slice(query.range[0], query.range[1] + 1);

        const data = single ? (rows[0] ?? null) : rows;
        return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
      },
    };
    return builder;
  },
};

const require = createRequire(__filename);
const supabaseConfigPath = require.resolve('../../config/supabase');
require.cache[supabaseConfigPath] = {
  id: supabaseConfigPath,
  filename: supabaseConfigPath,
  loaded: true,
  exports: { supabase: fakeSupabase },
} as any;

const service = require('./studentIntelligence.service');

const seed = () => {
  reset();
  state.subjects = [{ id: 's1', name_bn: 'পদার্থবিজ্ঞান', name_en: 'Physics' }];
  state.chapters = [{ id: 'c1', subject_id: 's1', name_bn: 'অধ্যায় ১', name_en: 'Chapter 1' }];
  state.topics = [{ id: 't1', chapter_id: 'c1', name_bn: 'ভেক্টর', name_en: 'Vectors' }];
  state.questions = [{ id: 'q1', subject_id: 's1', chapter_id: 'c1', topic_id: 't1' }];
  state.exam_papers = [{ id: 'e1', title: 'Model Test 1' }];
  state.exam_history = [
    {
      id: 'h-own', user_id: 'user-a', exam_id: 'e1', score: 1, total_marks: 2,
      correct_count: 1, wrong_count: 0, skipped_count: 0, time_taken: 60,
      submitted_at: '2026-12-20T05:00:00.000Z', created_at: '2026-12-20T04:00:00.000Z',
      status: 'passed', practice_mode: null,
    },
    {
      id: 'h-other', user_id: 'user-b', exam_id: 'e1', score: 2, total_marks: 2,
      correct_count: 2, wrong_count: 0, skipped_count: 0, time_taken: 60,
      submitted_at: '2026-12-20T06:00:00.000Z', created_at: '2026-12-20T05:00:00.000Z',
      status: 'passed', practice_mode: null,
    },
  ];
  state.exam_history_details = [
    { id: 'd1', exam_history_id: 'h-own', question_id: 'q1', is_correct: true, created_at: '2026-12-20T05:00:00.000Z' },
  ];
};

test('loader: every history read is filtered by the verified user id', async () => {
  seed();
  const summary = await service.getPerformanceSummary('user-a', {});

  const historyQuery = state.queries.find((q) => q.table === 'exam_history');
  assert.ok(historyQuery, 'history was queried');
  assert.ok(
    historyQuery!.filters.some((f) => f.type === 'eq' && f.column === 'user_id' && f.value === 'user-a'),
    'exam_history must be filtered by user_id = JWT user',
  );
  assert.equal(summary.total_completed_exams, 1);
  assert.equal(summary.correct, 1);
});

test('loader: a foreign row returned by the client is dropped before any aggregation', async () => {
  seed();
  state.injectForeignHistoryRow = {
    id: 'h-leak', user_id: 'user-b', exam_id: 'e1', score: 2, total_marks: 2,
    correct_count: 2, wrong_count: 0, skipped_count: 0, time_taken: 60,
    submitted_at: '2026-12-20T07:00:00.000Z', created_at: '2026-12-20T06:00:00.000Z',
    status: 'passed', practice_mode: null,
  };

  const history = await service.getExamHistory('user-a', {});
  assert.deepEqual(history.items.map((i: any) => i.exam_history_id), ['h-own']);

  // Details are requested only for the JWT user's own history ids.
  const detailsQuery = state.queries.find((q) => q.table === 'exam_history_details');
  const inFilter = detailsQuery!.filters.find((f) => f.type === 'in');
  assert.deepEqual(inFilter!.value, ['h-own']);
});

test('loader: another student\'s history id cannot be compared or counted', async () => {
  seed();
  const comparison = await service.getExamComparison('user-a', { historyIds: ['h-other'] });
  assert.equal(comparison.attempts.length, 0);
  assert.equal(comparison.delta.accuracy_delta_pp, null);
});

test('loader: date-only from/to are pushed down as Dhaka calendar-day bounds', async () => {
  seed();
  await service.getExamHistory('user-a', { from: '2026-12-20', to: '2026-12-20' });

  const historyQuery = state.queries.find((q) => q.table === 'exam_history');
  const gte = historyQuery!.filters.find((f) => f.type === 'gte');
  const lte = historyQuery!.filters.find((f) => f.type === 'lte');
  assert.equal(gte!.value, '2026-12-19T18:00:00.000Z', 'Dhaka day starts 18:00Z the day before');
  assert.equal(lte!.value, '2026-12-20T17:59:59.999Z', 'Dhaka day ends 17:59:59.999Z');
});

test('loader: profile exposes approved fields only and never asks for email or phone', async () => {
  seed();
  state.profiles = [
    {
      id: 'user-a', full_name: 'Test Student', class_level: 'HSC', group: 'Science',
      education_board: 'Dhaka', batch_year: '2026', hsc_batch: '2026', hsc_group: 'Science',
      admission_targets: ['BUET'], total_xp: 120, current_streak: 3,
      email: 'student@example.com', phone_number: '01700000000', guardian_phone: '01800000000',
      address: { city: 'Dhaka' },
    },
  ];

  const result = await service.getStudentProfile('user-a');
  const profileQuery = state.queries.find((q) => q.table === 'profiles');
  assert.ok(!profileQuery!.columns.includes('email'));
  assert.ok(!profileQuery!.columns.includes('phone'));
  assert.ok(!profileQuery!.columns.includes('address'));
  assert.equal(result.profile.full_name, 'Test Student');
  assert.equal(result.profile.total_xp, 120);
  assert.equal((result.profile as any).email, undefined);
  assert.equal((result.profile as any).guardian_phone, undefined);
});

test('loader: no history returns no_data metadata instead of zeros', async () => {
  seed();
  state.exam_history = [];
  state.exam_history_details = [];
  const summary = await service.getPerformanceSummary('user-with-nothing', {});
  assert.equal(summary.meta.data_status, 'no_data');
  assert.equal(summary.accuracy_pct, null);
  assert.equal(summary.average_score_pct, null);
  assert.equal(summary.total_completed_exams, 0);
});
