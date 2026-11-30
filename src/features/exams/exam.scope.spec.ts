import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Exam catalog: university and unit filtering.
 *
 * The university is reached through the paper's admission unit, so the filter is
 * an embed predicate on a many-to-one join. Unlike the question reference table,
 * that join can never multiply a row, so the exact count stays exact. These tests
 * pin the parsing, the filter that is actually sent, and the unit labels that
 * come back on the rows.
 */

type Row = Record<string, any>;

const UNIT_ID = 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca';
const UNIVERSITY_ID = '5eca8bad-8c2f-49e4-9f54-1a0628325cef';

const state: {
  papers: Row[];
  selects: string[];
  filters: Array<{ column: string; value: any }>;
  count: number | null;
} = {
  papers: [],
  selects: [],
  filters: [],
  count: null,
};

const createBuilder = () => {
  let range: [number, number] | null = null;

  const matched = () =>
    state.papers.filter((paper) =>
      state.filters.every(({ column, value }) => {
        if (column === 'admission_units.institution_id') {
          return paper.admission_units?.institution_id === value;
        }

        return String(paper[column]) === String(value);
      })
    );

  const builder: any = {
    select: (columns: string, options?: Row) => {
      state.selects.push(columns);
      if (options?.count === 'exact') state.count = 0;
      return builder;
    },
    eq: (column: string, value: any) => {
      state.filters.push({ column, value });
      return builder;
    },
    or: () => builder,
    gt: () => builder,
    lt: () => builder,
    in: () => builder,
    order: () => builder,
    limit: () => builder,
    range: (from: number, to: number) => {
      range = [from, to];
      return builder;
    },
    then: (onFulfilled: any, onRejected: any) => {
      const rows = matched();
      const sliced = range ? rows.slice(range[0], range[1] + 1) : rows;

      if (state.count !== null) state.count = rows.length;

      return Promise.resolve({ data: sliced, count: rows.length, error: null }).then(
        onFulfilled,
        onRejected
      );
    },
  };

  return builder;
};

const fakeSupabase = { from: () => createBuilder(), rpc: async () => ({ data: [], error: null }) };

const require = createRequire(__filename);
const supabaseConfigPath = require.resolve('../../config/supabase');

require.cache[supabaseConfigPath] = {
  id: supabaseConfigPath,
  filename: supabaseConfigPath,
  loaded: true,
  exports: { supabase: fakeSupabase },
} as any;

const { parseExamAdminQuery } = require('./exams.admin.query');
const { ExamAdminService } = require('./exams.admin.service');

const paper = (overrides: Row = {}): Row => ({
  id: 'paper-1',
  title: 'Paper',
  title_en: null,
  category: 'admission',
  track: null,
  subject_id: null,
  exam_type: 'practice',
  duration_min: 60,
  total_marks: 100,
  pass_mark: 40,
  is_published: true,
  is_premium: false,
  start_time: null,
  end_time: null,
  result_publish_time: null,
  admission_unit_id: UNIT_ID,
  exam_year_label: '2024-25',
  meta_data: {},
  created_at: '2026-11-30T00:00:00Z',
  updated_at: '2026-11-30T00:00:00Z',
  ...overrides,
});

beforeEach(() => {
  state.papers = [];
  state.selects = [];
  state.filters = [];
  state.count = null;
});

/* ------------------------------------------------------------------ */
/* Query parsing                                                       */
/* ------------------------------------------------------------------ */

test('a well-formed university id is accepted', () => {
  const query = parseExamAdminQuery({ university_id: UNIVERSITY_ID });

  assert.equal(query.university_id, UNIVERSITY_ID);
  assert.equal(query.admission_unit_id, '');
});

test('a malformed university id is rejected instead of returning an empty page', () => {
  assert.throws(() => parseExamAdminQuery({ university_id: 'not-a-uuid' }), /must be a uuid/);
  assert.throws(() => parseExamAdminQuery({ admission_unit_id: '123' }), /must be a uuid/);
});

test('an absent scope leaves both filters empty', () => {
  const query = parseExamAdminQuery({});

  assert.equal(query.university_id, '');
  assert.equal(query.admission_unit_id, '');
});

/* ------------------------------------------------------------------ */
/* List filtering                                                      */
/* ------------------------------------------------------------------ */

test('a university filter reads the unit embed and keeps the exact count', async () => {
  state.papers = [
    paper({ id: 'a', admission_units: { institution_id: UNIVERSITY_ID, code: 'a', name_bn: 'এ ইউনিট', name_en: 'Unit A' } }),
    paper({ id: 'b', admission_unit_id: null, admission_units: null }),
  ];

  const result = await ExamAdminService.getAllExams(
    parseExamAdminQuery({ university_id: UNIVERSITY_ID, status: 'all' })
  );

  // The embed must be inner-joined: PostgREST filters on a referenced table's
  // column leave the parent row in place unless the select carries `!inner`, so
  // a plain embed would return every paper under any university filter.
  assert.ok(
    state.selects[0].includes('admission_units!inner(institution_id'),
    'the university filter needs admission_units!inner in the select'
  );
  assert.deepEqual(
    state.filters.find((filter) => filter.column === 'admission_units.institution_id'),
    { column: 'admission_units.institution_id', value: UNIVERSITY_ID }
  );

  // Only the paper whose unit belongs to that university is returned.
  assert.equal(result.total, 1);
  assert.equal(result.items[0].id, 'a');
  assert.equal(result.items[0].admission_unit.name_en, 'Unit A');
  // The raw PostgREST key is dropped, so the row contract stays "a paper".
  assert.equal(result.items[0].admission_units, undefined);
});

test('a unit filter targets the paper column directly', async () => {
  state.papers = [
    paper({ id: 'a', admission_units: { institution_id: UNIVERSITY_ID, code: 'a', name_bn: 'এ', name_en: 'A' } }),
    paper({ id: 'b', admission_unit_id: 'other-unit', admission_units: { institution_id: UNIVERSITY_ID, code: 'b', name_bn: 'খ', name_en: 'B' } }),
  ];

  const result = await ExamAdminService.getAllExams(
    parseExamAdminQuery({ admission_unit_id: UNIT_ID, status: 'all' })
  );

  assert.deepEqual(
    state.filters.find((filter) => filter.column === 'admission_unit_id'),
    { column: 'admission_unit_id', value: UNIT_ID }
  );
  assert.equal(result.total, 1);
  assert.equal(result.items[0].id, 'a');
});

test('an unscoped list keeps the plain select and no embed filter', async () => {
  state.papers = [paper()];

  await ExamAdminService.getAllExams(parseExamAdminQuery({ status: 'all' }));

  assert.equal(state.selects[0].includes('admission_units('), false);
  assert.equal(
    state.filters.some((filter) => filter.column.startsWith('admission_units')),
    false
  );
});

test('rows without a unit pass through untouched', async () => {
  state.papers = [paper({ admission_unit_id: null })];

  const result = await ExamAdminService.getAllExams(parseExamAdminQuery({ status: 'all' }));

  assert.equal(result.items[0].admission_unit, undefined);
});
