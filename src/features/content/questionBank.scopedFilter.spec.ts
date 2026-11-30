import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Question bank: the reference-filter path.
 *
 * University / unit / shift / year and the data-quality issues are resolved by a
 * SQL semi-join, because one question can hold several reference rows and an
 * embedded join would count it once per row. These tests pin the wiring:
 *
 *   - a reference filter goes through the RPC and never through the browser;
 *   - the page keeps the order the SQL produced;
 *   - the counters are taken from the same filter as the page;
 *   - a filter without reference criteria keeps the original path.
 */

type Row = Record<string, any>;

const state: {
  rpcCalls: Array<{ name: string; params: Row }>;
  pageRows: Row[];
  stats: Row;
  questionRows: Row[];
} = {
  rpcCalls: [],
  pageRows: [],
  stats: {},
  questionRows: [],
};

const createBuilder = (table: string) => {
  const filters: Array<{ op: string; column: string; value: any }> = [];
  let headOnly = false;

  const rows = (): Row[] => {
    if (table === 'questions') return state.questionRows;
    return [];
  };

  const matchedRows = () =>
    rows().filter((row) =>
      filters.every(({ op, column, value }) => {
        if (op === 'in') return (value as any[]).map(String).includes(String(row[column]));
        return String(row[column]) === String(value);
      })
    );

  const builder: any = {
    select: (_columns?: string, options?: Record<string, any>) => {
      if (options?.head) headOnly = true;
      return builder;
    },
    eq: (column: string, value: any) => {
      filters.push({ op: 'eq', column, value });
      return builder;
    },
    in: (column: string, value: any[]) => {
      filters.push({ op: 'in', column, value });
      return builder;
    },
    is: () => builder,
    not: () => builder,
    or: () => builder,
    contains: () => builder,
    order: () => builder,
    range: () => builder,
    limit: () => builder,
    then: (onFulfilled: any, onRejected: any) => {
      const data = matchedRows();

      return Promise.resolve({
        data: headOnly ? null : data,
        count: data.length,
        error: null,
      }).then(onFulfilled, onRejected);
    },
  };

  return builder;
};

const fakeSupabase = {
  from: (table: string) => createBuilder(table),
  rpc: async (name: string, params: Row = {}) => {
    state.rpcCalls.push({ name, params });

    if (name === 'admin_question_bank_filter_page') return { data: state.pageRows, error: null };
    if (name === 'admin_question_bank_filter_stats') return { data: state.stats, error: null };

    return { data: [], error: null };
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

const { getFilteredQuestions } = require('./question.service');

const UNIT_ID = 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca';

beforeEach(() => {
  state.rpcCalls = [];
  state.pageRows = [];
  state.stats = {};
  state.questionRows = [];
});

test('a university/unit filter is resolved by the SQL filter RPC', async () => {
  state.pageRows = [{ question_id: 'q-2', total_count: 42 }];
  state.questionRows = [{ id: 'q-2', subject_id: 'english', status: 'published' }];
  state.stats = { total: 42, published: 42 };

  const result = await getFilteredQuestions(
    { admission_unit_id: UNIT_ID, shift: 'shift-1', exam_year_label: '2024-25', status: 'published' },
    1,
    20
  );

  const pageCall = state.rpcCalls.find((call) => call.name === 'admin_question_bank_filter_page');

  assert.ok(pageCall, 'the page RPC must be used');
  assert.deepEqual(pageCall?.params.p_filter, {
    admission_unit_id: UNIT_ID,
    shift: 'shift-1',
    exam_year_label: '2024-25',
    status: 'published',
  });
  assert.equal(pageCall?.params.p_page, 1);
  assert.equal(pageCall?.params.p_limit, 20);
  assert.equal(pageCall?.params.p_sort, 'newest');
  assert.equal(pageCall?.params.p_direction, 'desc');

  assert.equal(result.pagination.total, 42);
  assert.equal(result.pagination.totalPages, 3);
  assert.equal(result.stats.total, 42);
  assert.equal(result.data.length, 1);
});

test('a data-quality issue is passed through as an issue filter', async () => {
  state.pageRows = [{ question_id: 'q-1', total_count: 1 }];
  state.questionRows = [{ id: 'q-1', subject_id: 'english' }];

  await getFilteredQuestions({ issue: 'no_explanation' }, 1, 20);

  const pageCall = state.rpcCalls.find((call) => call.name === 'admin_question_bank_filter_page');
  assert.equal(pageCall?.params.p_filter.issue, 'no_explanation');
});

test('the page keeps the order the SQL returned, not the read-back order', async () => {
  state.pageRows = [
    { question_id: 'q-3', total_count: 3 },
    { question_id: 'q-1', total_count: 3 },
    { question_id: 'q-2', total_count: 3 },
  ];
  state.questionRows = [
    { id: 'q-1', subject_id: 'english' },
    { id: 'q-2', subject_id: 'english' },
    { id: 'q-3', subject_id: 'english' },
  ];

  const result = await getFilteredQuestions({ admission_unit_id: UNIT_ID }, 1, 20);

  assert.deepEqual(
    result.data.map((row: Row) => row.id),
    ['q-3', 'q-1', 'q-2']
  );
});

test('the counters come from the same filter as the page', async () => {
  state.pageRows = [{ question_id: 'q-1', total_count: 5 }];
  state.questionRows = [{ id: 'q-1' }];
  state.stats = { total: 5, published: 4, draft: 1, withoutExplanation: 5 };

  const result = await getFilteredQuestions({ admission_unit_id: UNIT_ID }, 1, 20);

  const statsCall = state.rpcCalls.find((call) => call.name === 'admin_question_bank_filter_stats');

  assert.ok(statsCall);
  assert.deepEqual(statsCall?.params.p_filter, { admission_unit_id: UNIT_ID });
  assert.equal(result.stats.published, 4);
  assert.equal(result.stats.draft, 1);
  assert.equal(result.stats.withoutExplanation, 5);
});

test('an empty page still reports the exact total', async () => {
  state.pageRows = [];
  state.stats = { total: 0 };

  const result = await getFilteredQuestions({ admission_unit_id: UNIT_ID }, 4, 20);

  assert.deepEqual(result.data, []);
  assert.equal(result.pagination.total, 0);
  assert.equal(result.pagination.page, 4);
  assert.equal(result.pagination.hasNextPage, false);
});

test('"all" and blank values are not sent as filters', async () => {
  state.pageRows = [{ question_id: 'q-1', total_count: 1 }];
  state.questionRows = [{ id: 'q-1' }];

  await getFilteredQuestions({ admission_unit_id: UNIT_ID, shift: 'all', search: '  ' }, 1, 20);

  const pageCall = state.rpcCalls.find((call) => call.name === 'admin_question_bank_filter_page');
  assert.deepEqual(pageCall?.params.p_filter, { admission_unit_id: UNIT_ID });
});

test('a taxonomy-only filter does not use the reference RPC', async () => {
  await getFilteredQuestions({ subject_id: 'english' }, 1, 20);

  assert.equal(
    state.rpcCalls.some((call) => call.name === 'admin_question_bank_filter_page'),
    false,
    'the plain list must stay on its own path'
  );
});
