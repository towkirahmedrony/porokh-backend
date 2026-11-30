import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Automatic exam generation against a fake Supabase client.
 *
 * The database predicates are covered by the SQL themselves (verified against
 * the live bank); what is tested here is the service contract around them:
 *
 *   - a shortfall blocks creation instead of producing a shorter paper;
 *   - a repeated question id never reaches the table;
 *   - a failed link insert rolls the paper back, so no empty exam survives;
 *   - subject regeneration keeps the questions it is told to keep;
 *   - an explicit (hand-edited) selection is re-verified server-side.
 */

type Row = Record<string, any>;

const state: {
  admissionUnits: Row[];
  institutions: Row[];
  questions: Row[];
  subjects: Row[];
  examPapers: Row[];
  examPaperQuestions: Row[];
  pool: Row[];
  picks: Row[];
  scopeCheck: Row[];
  excludeSeen: string[][];
  failLinkInsert: boolean;
  failPaperInsert: boolean;
} = {
  admissionUnits: [],
  institutions: [],
  questions: [],
  subjects: [],
  examPapers: [],
  examPaperQuestions: [],
  pool: [],
  picks: [],
  scopeCheck: [],
  excludeSeen: [],
  failLinkInsert: false,
  failPaperInsert: false,
};

const UNIT_ID = 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca';
const UNIVERSITY_ID = '5eca8bad-8c2f-49e4-9f54-1a0628325cef';

const matches = (row: Row, filters: Array<{ op: string; column: string; value: any }>): boolean =>
  filters.every(({ op, column, value }) => {
    if (op === 'in') return (value as any[]).map(String).includes(String(row[column]));

    return String(row[column]) === String(value);
  });

const createBuilder = (table: string) => {
  const filters: Array<{ op: string; column: string; value: any }> = [];
  let pending: { type: 'insert'; rows: Row[] } | { type: 'update'; patch: Row } | null = null;

  const rows = (): Row[] => {
    if (table === 'admission_units') return state.admissionUnits;
    if (table === 'institutions') return state.institutions;
    if (table === 'questions') return state.questions;
    if (table === 'subjects') return state.subjects;
    if (table === 'exam_papers') return state.examPapers;
    if (table === 'exam_paper_questions') return state.examPaperQuestions;
    return [];
  };

  const execute = (): { data: any; error: any } => {
    if (pending?.type === 'insert') {
      if (table === 'exam_papers' && state.failPaperInsert) {
        return { data: null, error: { message: 'paper insert failed' } };
      }

      if (table === 'exam_paper_questions' && state.failLinkInsert) {
        return { data: null, error: { message: 'link insert failed' } };
      }

      const inserted = pending.rows.map((row) => ({ id: row.id ?? `row-${rows().length + 1}`, ...row }));
      rows().push(...inserted);
      return { data: inserted, error: null };
    }

    if (pending?.type === 'update') {
      const matched = rows().filter((row) => matches(row, filters));
      matched.forEach((row) => Object.assign(row, pending!.patch));
      return { data: matched, error: null };
    }

    return { data: rows().filter((row) => matches(row, filters)), error: null };
  };

  const builder: any = {
    select: () => builder,
    eq: (column: string, value: any) => {
      filters.push({ op: 'eq', column, value });
      return builder;
    },
    in: (column: string, value: any[]) => {
      filters.push({ op: 'in', column, value });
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
      // The delete itself is applied on await; `eq()` chains after it.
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
      if (pending?.type === 'update' && Object.keys(pending.patch).length === 0) {
        // A bare delete: drop the matching rows.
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
  rpc: async (name: string, params: Row = {}) => {
    if (name === 'admin_admission_question_pool') return { data: state.pool, error: null };
    if (name === 'admin_pick_exam_questions') {
      state.excludeSeen.push((params.p_exclude ?? []) as string[]);
      const requested = Object.entries((params.p_distribution ?? {}) as Record<string, number>);
      const wanted = new Map(requested.map(([subject, count]) => [subject, Number(count)]));
      const taken = new Map<string, number>();
      const data: Row[] = [];

      for (const row of state.picks) {
        const subject = String(row.subject_id);
        const limit = wanted.get(subject);
        if (limit === undefined) continue;

        const used = taken.get(subject) ?? 0;
        if (used >= limit) continue;

        taken.set(subject, used + 1);
        data.push({ subject_id: subject, question_id: row.question_id, subject_rank: used + 1 });
      }

      return { data, error: null };
    }
    if (name === 'admin_question_scope_check') return { data: state.scopeCheck, error: null };
    if (name === 'admin_question_bank_analytics') return { data: { overview: {} }, error: null };
    if (name === 'admin_admission_scope_catalog') return { data: [], error: null };

    return { data: null, error: null };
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

const { ExamGenerationService } = require('./exam.generation.service');
const { parseGenerationConfig } = require('./exam.generation');

const baseRequest = (overrides: Row = {}) => ({
  title: 'রাবি এ ইউনিট মডেল টেস্ট ১',
  admission_unit_id: UNIT_ID,
  duration_min: 60,
  distribution: { english: 10, biology: 10 },
  ...overrides,
});

const configWith = (overrides: Row = {}) => parseGenerationConfig(baseRequest(overrides));

const questionRow = (id: string, subject: string) => ({
  id,
  subject_id: subject,
  body: { text_bn: `প্রশ্ন ${id}`, text_en: null },
  difficulty_level: 'medium',
  type: 'mcq',
});

beforeEach(() => {
  state.admissionUnits = [{ id: UNIT_ID, code: 'a', name_bn: 'এ ইউনিট', name_en: 'Unit A', institution_id: UNIVERSITY_ID }];
  state.institutions = [{ id: UNIVERSITY_ID, name_bn: 'রাজশাহী বিশ্ববিদ্যালয়', name_en: 'University of Rajshahi', type: 'university' }];
  state.subjects = [
    { id: 'english', name_bn: 'ইংরেজি', name_en: 'English' },
    { id: 'biology', name_bn: 'জীববিদ্যা', name_en: 'Biology' },
  ];
  state.questions = [];
  for (let index = 1; index <= 12; index += 1) {
    state.questions.push(questionRow(`e-${index}`, 'english'));
  }
  for (let index = 1; index <= 3; index += 1) {
    state.questions.push(questionRow(`b-${index}`, 'biology'));
  }

  state.examPapers = [];
  state.examPaperQuestions = [];
  state.pool = [
    { subject_id: 'biology', total_count: 3, eligible_count: 3, with_answer_count: 3 },
    { subject_id: 'english', total_count: 12, eligible_count: 12, with_answer_count: 12 },
  ];
  state.picks = [
    ...Array.from({ length: 12 }, (_, index) => ({ subject_id: 'english', question_id: `e-${index + 1}` })),
    ...Array.from({ length: 3 }, (_, index) => ({ subject_id: 'biology', question_id: `b-${index + 1}` })),
  ];
  state.scopeCheck = [];
  state.excludeSeen = [];
  state.failLinkInsert = false;
  state.failPaperInsert = false;
});

/* ------------------------------------------------------------------ */
/* Preview                                                             */
/* ------------------------------------------------------------------ */

test('preview reports the shortfall without throwing', async () => {
  const preview = await ExamGenerationService.preview(configWith());

  assert.equal(preview.achievable, false);
  assert.equal(preview.totals.total_requested, 20);
  assert.equal(preview.totals.total_available, 15);

  const biology = preview.distribution.find((row: Row) => row.subject_id === 'biology');
  assert.equal(biology.requested, 10);
  assert.equal(biology.available, 3);
  assert.equal(biology.shortfall, 7);

  // English filled its 10 slots; biology could only supply 3 of 10. Nothing was
  // invented and nothing was borrowed from English to fill the gap.
  assert.equal(preview.questions.length, 13);
  assert.equal(preview.totals.question_count, 13);
  assert.ok(preview.warnings.some((message: string) => message.includes('No shift filter')));
});

test('preview names the unit and university it drew from', async () => {
  const preview = await ExamGenerationService.preview(configWith());

  assert.equal(preview.scope.admission_unit_id, UNIT_ID);
  assert.equal(preview.scope.unit_name_en, 'Unit A');
  assert.equal(preview.scope.institution_name_en, 'University of Rajshahi');
});

test('preview rejects a subject that has no questions in the scope', async () => {
  await assert.rejects(
    () => ExamGenerationService.preview(configWith({ distribution: { physics: 5 } })),
    (error: any) => error.code === 'SUBJECT_NOT_IN_SCOPE'
  );
});

test('preview rejects a unit that belongs to a different university', async () => {
  await assert.rejects(
    () => ExamGenerationService.preview(configWith({ admission_university_id: 'some-other-university' })),
    (error: any) => error.code === 'ADMISSION_UNIT_MISMATCH'
  );
});

test('preview returns questions labelled with their subject name', async () => {
  const preview = await ExamGenerationService.preview(configWith());
  const first = preview.questions[0];

  assert.ok(first.id);
  assert.ok(first.subject_name_en);
  assert.equal(first.marks, 1);
  assert.equal(preview.questions.at(-1).sequence, preview.questions.length);
});

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

test('an insufficient pool blocks creation and writes nothing', async () => {
  await assert.rejects(
    () => ExamGenerationService.create({ config: configWith(), adminId: 'admin-1' }),
    (error: any) => error.code === 'INSUFFICIENT_QUESTIONS'
  );

  assert.equal(state.examPapers.length, 0);
  assert.equal(state.examPaperQuestions.length, 0);
});

test('an achievable request creates a draft paper with its links', async () => {
  const created = await ExamGenerationService.create({
    config: configWith({ distribution: { english: 8, biology: 3 } }),
    adminId: 'admin-1',
  });

  assert.equal(created.question_count, 11);
  assert.equal(state.examPapers.length, 1);

  const paper = state.examPapers[0];
  assert.equal(paper.category, 'admission');
  assert.equal(paper.admission_unit_id, UNIT_ID);
  assert.equal(paper.is_published, false);
  assert.equal(paper.total_marks, 11);
  assert.equal(paper.meta_data.exam_mode, 'model_test');
  assert.equal(paper.generation_meta.mode, 'auto');
  assert.equal(paper.generation_meta.generated_by, 'admin-1');

  const links = state.examPaperQuestions.filter((row) => row.exam_id === paper.id);
  assert.equal(links.length, 11);
  assert.deepEqual(
    links.map((row) => row.sequence),
    Array.from({ length: 11 }, (_, index) => index + 1)
  );
  // No duplicate question ids, which the unique index also enforces.
  assert.equal(new Set(links.map((row) => row.question_id)).size, 11);
});

test('an explicit selection is re-verified before it is written', async () => {
  state.scopeCheck = [
    { question_id: 'e-1', subject_id: 'english', eligible: true },
    { question_id: 'e-2', subject_id: 'english', eligible: false },
  ];

  await assert.rejects(
    () =>
      ExamGenerationService.create({
        config: configWith({ distribution: { english: 2 } }),
        adminId: 'admin-1',
        questionIds: ['e-1', 'e-2'],
      }),
    (error: any) => error.code === 'QUESTION_NOT_ELIGIBLE'
  );

  assert.equal(state.examPapers.length, 0);
});

test('an explicit selection with a repeated id is rejected', async () => {
  await assert.rejects(
    () =>
      ExamGenerationService.create({
        config: configWith({ distribution: { english: 2 } }),
        adminId: 'admin-1',
        questionIds: ['e-1', 'e-1'],
      }),
    (error: any) => error.code === 'DUPLICATE_QUESTIONS'
  );
});

test('an explicit selection that breaks the distribution is rejected', async () => {
  state.scopeCheck = [
    { question_id: 'e-1', subject_id: 'english', eligible: true },
    { question_id: 'b-1', subject_id: 'biology', eligible: true },
  ];

  await assert.rejects(
    () =>
      ExamGenerationService.create({
        config: configWith({ distribution: { english: 2 } }),
        adminId: 'admin-1',
        questionIds: ['e-1', 'b-1'],
      }),
    (error: any) => error.code === 'SELECTION_MISMATCH'
  );
});

test('a failed link insert rolls the paper back', async () => {
  state.failLinkInsert = true;

  await assert.rejects(
    () =>
      ExamGenerationService.create({
        config: configWith({ distribution: { english: 5 } }),
        adminId: 'admin-1',
      }),
    (error: any) => error.code === 'GENERATION_SAVE_FAILED'
  );

  // The compensation delete ran, so no empty paper is left behind.
  assert.equal(state.examPapers.length, 0);
  assert.equal(state.examPaperQuestions.length, 0);
});

test('a paper requested as published is published after its links are written', async () => {
  await ExamGenerationService.create({
    config: configWith({ distribution: { english: 5 }, is_published: true }),
    adminId: 'admin-1',
  });

  assert.equal(state.examPapers[0].is_published, true);
});

/* ------------------------------------------------------------------ */
/* Regeneration                                                        */
/* ------------------------------------------------------------------ */

test('regenerating one subject keeps the others and excludes the kept ids', async () => {
  const config = configWith({ distribution: { english: 4, biology: 3 } });

  const preview = await ExamGenerationService.regenerate({
    config,
    subjectIds: ['english'],
    keepQuestionIds: ['b-1', 'b-2', 'b-3'],
    replacedQuestionIds: ['e-1', 'e-2', 'e-3', 'e-4'],
  });

  // The draw was told to avoid both the kept and the replaced questions.
  assert.deepEqual(state.excludeSeen.at(-1)?.sort(), ['b-1', 'b-2', 'b-3', 'e-1', 'e-2', 'e-3', 'e-4']);

  const ids = preview.questions.map((question: Row) => question.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('b-1'));
  assert.ok(ids.includes('b-2'));
  assert.ok(ids.includes('b-3'));
  // Four fresh English questions were drawn.
  assert.equal(ids.filter((id: string) => id.startsWith('e-')).length, 4);
});

test('regenerating a subject that is not in the distribution is rejected', async () => {
  await assert.rejects(
    () =>
      ExamGenerationService.regenerate({
        config: configWith(),
        subjectIds: ['physics'],
        keepQuestionIds: [],
      }),
    (error: any) => error.code === 'SUBJECT_NOT_IN_DISTRIBUTION'
  );
});

test('regenerating with no subject selected is rejected', async () => {
  await assert.rejects(
    () => ExamGenerationService.regenerate({ config: configWith(), subjectIds: [], keepQuestionIds: [] }),
    /Choose at least one subject to regenerate/
  );
});

/* ------------------------------------------------------------------ */
/* Sitting identity                                                    */
/* ------------------------------------------------------------------ */

test('a generated model test gets its own paper set so sittings do not collide', async () => {
  await ExamGenerationService.create({
    config: configWith({ distribution: { english: 5 } }),
    adminId: 'admin-1',
  });

  const paper = state.examPapers[0];

  // exam_papers_admission_sitting_uniq allows one paper per (unit, year, session,
  // shift, paper_set, exam_type); a year-less model test needs a distinct set.
  assert.match(String(paper.paper_set), /^auto-\d{14}-[0-9a-f]{4}$/);
  assert.equal(paper.generation_meta.filters.paper_set, paper.paper_set);
});

test('a generated past paper keeps a null paper set because the year identifies it', async () => {
  await ExamGenerationService.create({
    config: configWith({ distribution: { english: 5 }, exam_mode: 'past_exam', exam_year_label: '2024-25', exam_session: '2024-25' }),
    adminId: 'admin-1',
  });

  const paper = state.examPapers[0];

  assert.equal(paper.paper_set, null);
  assert.equal(paper.exam_year_label, '2024-25');
});

test('two generated papers in a row get different paper sets', async () => {
  await ExamGenerationService.create({
    config: configWith({ distribution: { english: 5 } }),
    adminId: 'admin-1',
  });
  await new Promise((resolve) => setTimeout(resolve, 2));
  await ExamGenerationService.create({
    config: configWith({ distribution: { english: 5 } }),
    adminId: 'admin-1',
  });

  const sets = state.examPapers.map((paper) => paper.paper_set);

  assert.equal(sets.length, 2);
  assert.notEqual(sets[0], sets[1]);
});
