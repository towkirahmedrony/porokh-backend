import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Exam generation templates: validation and CRUD.
 *
 * A template is a configuration, so the tests that matter are the ones that
 * prove a template cannot smuggle in a question set, a bad subject or a foreign
 * unit.
 */

type Row = Record<string, any>;

const state: {
  examTemplates: Row[];
  examTemplateItems: Row[];
  subjects: Row[];
  admissionUnits: Row[];
} = {
  examTemplates: [],
  examTemplateItems: [],
  subjects: [],
  admissionUnits: [],
};

const matches = (row: Row, filters: Array<{ column: string; value: any }>): boolean =>
  filters.every(({ column, value }) =>
    Array.isArray(value)
      ? value.map(String).includes(String(row[column]))
      : String(row[column]) === String(value)
  );

const createBuilder = (table: string) => {
  const filters: Array<{ column: string; value: any }> = [];
  let pending: { type: 'insert' | 'update'; rows?: Row[]; patch?: Row } | null = null;

  const rows = (): Row[] => {
    if (table === 'exam_templates') return state.examTemplates;
    if (table === 'exam_template_items') return state.examTemplateItems;
    if (table === 'subjects') return state.subjects;
    if (table === 'admission_units') return state.admissionUnits;
    return [];
  };

  const withItems = (template: Row): Row => ({
    ...template,
    // Mimics the embedded select PostgREST returns.
    exam_template_items: state.examTemplateItems.filter((item) => item.template_id === template.id),
  });

  const execute = (): { data: any; error: any } => {
    if (pending?.type === 'insert') {
      // Column defaults the database supplies are mirrored here, otherwise the
      // `is_active` filter in list() would hide every inserted row.
      const inserted = (pending.rows ?? []).map((row, index) => ({
        id: row.id ?? `tpl-${rows().length + index + 1}`,
        ...(table === 'exam_templates' ? { is_active: true } : {}),
        ...row,
      }));
      rows().push(...inserted);
      return { data: inserted, error: null };
    }

    if (pending?.type === 'update') {
      const matched = rows().filter((row) => matches(row, filters));
      matched.forEach((row) => Object.assign(row, pending!.patch));
      return { data: matched, error: null };
    }

    const matched = rows().filter((row) => matches(row, filters));

    if (table === 'exam_templates') return { data: matched.map(withItems), error: null };

    return { data: matched, error: null };
  };

  const builder: any = {
    select: () => builder,
    eq: (column: string, value: any) => {
      filters.push({ column, value });
      return builder;
    },
    in: (column: string, values: any[]) => {
      filters.push({ column, value: values });
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    insert: (values: Row | Row[]) => {
      pending = { type: 'insert', rows: Array.isArray(values) ? values : [values] };
      return builder;
    },
    update: (patch: Row) => {
      pending = { type: 'update', patch };
      return builder;
    },
    delete: () => {
      pending = { type: 'update', patch: {} };
      return builder;
    },
    maybeSingle: () => {
      const result = execute();
      const list = Array.isArray(result.data) ? result.data : [];
      return Promise.resolve({ data: list[0] ?? null, error: result.error });
    },
    single: () => {
      const result = execute();
      const list = Array.isArray(result.data) ? result.data : [];
      return Promise.resolve({ data: list[0] ?? null, error: result.error });
    },
    then: (onFulfilled: any, onRejected: any) => {
      if (pending?.type === 'update' && pending.patch && Object.keys(pending.patch).length === 0) {
        const doomed = rows().filter((row) => matches(row, filters));
        doomed.forEach((row) => rows().splice(rows().indexOf(row), 1));
        return Promise.resolve({ data: doomed, error: null }).then(onFulfilled, onRejected);
      }

      return Promise.resolve(execute()).then(onFulfilled, onRejected);
    },
  };

  return builder;
};

const fakeSupabase = {
  from: (table: string) => createBuilder(table),
  rpc: async () => ({ data: null, error: null }),
};

const require = createRequire(__filename);
const supabaseConfigPath = require.resolve('../../config/supabase');

require.cache[supabaseConfigPath] = {
  id: supabaseConfigPath,
  filename: supabaseConfigPath,
  loaded: true,
  exports: { supabase: fakeSupabase },
} as any;

const { ExamTemplateService, parseTemplateInput } = require('./exam.templates.service');

const UNIT_ID = 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca';
const UNIVERSITY_ID = '5eca8bad-8c2f-49e4-9f54-1a0628325cef';

const templatePayload = (overrides: Row = {}) => ({
  name: 'RU A Unit - Model',
  admission_unit_id: UNIT_ID,
  shift: 'shift-1',
  duration_min: 60,
  distribution: { english: 20, '102': 15 },
  ...overrides,
});

beforeEach(() => {
  state.examTemplates = [];
  state.examTemplateItems = [];
  state.subjects = [
    { id: 'english', name_bn: 'ইংরেজি', name_en: 'English' },
    { id: '102', name_bn: 'বাংলা', name_en: 'Bangla 2nd' },
  ];
  state.admissionUnits = [{ id: UNIT_ID, institution_id: UNIVERSITY_ID }];
});

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

test('a template payload is reduced to its stored configuration', () => {
  const parsed = parseTemplateInput(templatePayload());

  assert.equal(parsed.name, 'RU A Unit - Model');
  assert.equal(parsed.category, 'admission');
  assert.equal(parsed.shift, 'shift-1');
  assert.equal(parsed.distribution.length, 2);
  assert.equal(parsed.show_leaderboard, true);
});

test('a template without a name is rejected', () => {
  assert.throws(() => parseTemplateInput({ distribution: { english: 2 } }), /name is required/);
});

test('a template without a distribution is rejected', () => {
  assert.throws(
    () => parseTemplateInput({ name: 'x', distribution: {} }),
    /at least one subject/
  );
});

test('a template with an unknown shift is rejected', () => {
  assert.throws(() => parseTemplateInput(templatePayload({ shift: 'evening' })), /shift must be one of/);
});

test('a template with a malformed year label is rejected', () => {
  assert.throws(
    () => parseTemplateInput(templatePayload({ exam_year_label: '21-22-23' })),
    /exam_year_label must look like/
  );
});

/* ------------------------------------------------------------------ */
/* CRUD                                                                */
/* ------------------------------------------------------------------ */

test('creating a template stores its items and reports the total', async () => {
  const created = await ExamTemplateService.create(parseTemplateInput(templatePayload()), 'admin-1');

  assert.equal(created.total_questions, 35);
  assert.equal(created.items.length, 2);
  assert.equal(state.examTemplates.length, 1);
  // The unit owns the university, so the template row records it.
  assert.equal(state.examTemplates[0].institution_id, UNIVERSITY_ID);
  assert.equal(state.examTemplateItems.length, 2);
});

test('creating a template with an unknown subject is rejected before any write', async () => {
  await assert.rejects(
    () => ExamTemplateService.create(parseTemplateInput(templatePayload({ distribution: { chem: 3 } })), null),
    (error: any) => error.code === 'SUBJECT_NOT_FOUND'
  );

  assert.equal(state.examTemplates.length, 0);
});

test('creating a template against a foreign unit is rejected', async () => {
  await assert.rejects(
    () =>
      ExamTemplateService.create(
        parseTemplateInput(templatePayload({ institution_id: '9f000000-0000-4000-8000-000000000000' })),
        null
      ),
    (error: any) => error.code === 'ADMISSION_UNIT_MISMATCH'
  );
});

test('duplicating a template copies the configuration, never the questions', async () => {
  const created = await ExamTemplateService.create(parseTemplateInput(templatePayload()), 'admin-1');
  const copy = await ExamTemplateService.duplicate(created.id, 'admin-1');

  assert.equal(copy.name, 'RU A Unit - Model (copy)');
  assert.equal(copy.total_questions, 35);
  assert.equal(state.examTemplates.length, 2);
  // No question id is stored on a template at all.
  assert.deepEqual(Object.keys(state.examTemplateItems[0]).sort(), [
    'id',
    'question_count',
    'sequence',
    'subject_id',
    'template_id',
  ]);
});

test('listing returns only the active templates with their items', async () => {
  await ExamTemplateService.create(parseTemplateInput(templatePayload()), 'admin-1');
  const list = await ExamTemplateService.list();

  assert.equal(list.length, 1);
  assert.equal(list[0].items.length, 2);
});

test('deleting a template removes it', async () => {
  const created = await ExamTemplateService.create(parseTemplateInput(templatePayload()), 'admin-1');

  await ExamTemplateService.remove(created.id);

  assert.equal(state.examTemplates.length, 0);
});
