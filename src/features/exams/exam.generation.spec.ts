import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Automatic exam generation: the request contract and the arithmetic.
 *
 * These tests pin the rules the panel relies on:
 *   - a request is rejected, never silently repaired;
 *   - a shortfall keeps the requested number and names the gap;
 *   - a duplicate question id can never reach the database;
 *   - marks and the pass mark are derived, not taken from the client.
 */

import {
  assertGenerationWindow,
  assertNoDuplicateQuestions,
  assertSelectionMatchesDistribution,
  assessDistribution,
  buildGenerationMeta,
  computeExamTotals,
  distributionToRpcObject,
  parseDistribution,
  parseGenerationConfig,
  totalQuestionsFromDistribution,
  type ExamGenerationConfig,
} from './exam.generation';

const baseRequest = () => ({
  title: 'রাবি এ ইউনিট মডেল টেস্ট ১',
  admission_unit_id: 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca',
  duration_min: 60,
  distribution: { english: 20, '102': 10 },
});

const configWith = (overrides: Record<string, unknown> = {}): ExamGenerationConfig =>
  parseGenerationConfig({ ...baseRequest(), ...overrides });

/* ------------------------------------------------------------------ */
/* Distribution                                                        */
/* ------------------------------------------------------------------ */

test('distribution accepts the object shape the builder sends', () => {
  const parsed = parseDistribution({ english: 20, physics: 5 });

  assert.deepEqual(parsed, [
    { subject_id: 'english', question_count: 20 },
    { subject_id: 'physics', question_count: 5 },
  ]);
});

test('distribution accepts the array shape and ignores blank rows', () => {
  const parsed = parseDistribution([
    { subject_id: 'english', question_count: 3 },
    { subject_id: 'physics', question_count: 0 },
    { subject_id: 'chemistry', question_count: '' },
  ]);

  assert.deepEqual(parsed, [{ subject_id: 'english', question_count: 3 }]);
});

test('distribution rejects a negative count instead of clamping it', () => {
  assert.throws(() => parseDistribution({ english: -5 }), /cannot be negative/);
});

test('distribution rejects a fractional count', () => {
  assert.throws(() => parseDistribution({ english: 2.5 }), /whole number/);
});

test('distribution rejects the same subject twice', () => {
  assert.throws(
    () =>
      parseDistribution([
        { subject_id: 'english', question_count: 2 },
        { subject_id: 'english', question_count: 3 },
      ]),
    /same subject appears twice/
  );
});

test('distribution rejects an empty request', () => {
  assert.throws(() => parseDistribution({ english: 0 }), /at least one subject/);
});

test('distribution rejects a request above the exam question cap', () => {
  assert.throws(() => parseDistribution({ english: 201 }), /at most 200/);
});

/* ------------------------------------------------------------------ */
/* Availability                                                        */
/* ------------------------------------------------------------------ */

test('a shortfall keeps the requested count and names the subject', () => {
  const assessment = assessDistribution(
    [
      { subject_id: 'english', question_count: 10 },
      { subject_id: 'biology', question_count: 10 },
    ],
    [
      { subject_id: 'english', total_count: 120, eligible_count: 120, with_answer_count: 120 },
      { subject_id: 'biology', total_count: 8, eligible_count: 8, with_answer_count: 8 },
    ]
  );

  assert.equal(assessment.achievable, false);
  assert.equal(assessment.has_shortfall, true);
  assert.equal(assessment.total_requested, 20);
  assert.equal(assessment.total_available, 128);

  const biology = assessment.items.find((item) => item.subject_id === 'biology');
  assert.equal(biology?.requested, 10);
  assert.equal(biology?.available, 8);
  assert.equal(biology?.shortfall, 2);

  // The message quotes both numbers so the admin knows what to change.
  assert.ok(assessment.messages.some((message) => message.includes('10') && message.includes('8')));
});

test('a subject missing from the pool counts as zero available, not as skipped', () => {
  const assessment = assessDistribution([{ subject_id: 'physics', question_count: 5 }], []);

  assert.equal(assessment.items[0].available, 0);
  assert.equal(assessment.items[0].shortfall, 5);
  assert.equal(assessment.achievable, false);
});

test('an exact pool is achievable', () => {
  const assessment = assessDistribution(
    [{ subject_id: 'english', question_count: 5 }],
    [{ subject_id: 'english', total_count: 5, eligible_count: 5, with_answer_count: 5 }]
  );

  assert.equal(assessment.achievable, true);
  assert.equal(assessment.has_shortfall, false);
  assert.deepEqual(assessment.messages, []);
});

/* ------------------------------------------------------------------ */
/* Duplicates                                                          */
/* ------------------------------------------------------------------ */

test('a repeated question id is rejected', () => {
  assert.throws(
    () => assertNoDuplicateQuestions(['a', 'b', 'a']),
    /same question was selected twice/
  );
});

test('a unique question set passes', () => {
  assert.doesNotThrow(() => assertNoDuplicateQuestions(['a', 'b', 'c']));
});

test('a selection that does not match the distribution is rejected', () => {
  assert.throws(
    () =>
      assertSelectionMatchesDistribution(
        [{ subject_id: 'english', question_count: 2 }],
        [{ subject_id: 'english' }]
      ),
    /do not match the requested subject distribution/
  );
});

test('a selection matching the distribution passes, and a foreign subject fails', () => {
  assert.doesNotThrow(() =>
    assertSelectionMatchesDistribution(
      [{ subject_id: 'english', question_count: 2 }],
      [{ subject_id: 'english' }, { subject_id: 'english' }]
    )
  );

  assert.throws(
    () =>
      assertSelectionMatchesDistribution(
        [{ subject_id: 'english', question_count: 1 }],
        [{ subject_id: 'english' }, { subject_id: 'biology' }]
      ),
    /do not match the requested subject distribution/
  );
});

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

test('a valid request is normalised with server-side defaults', () => {
  const config = configWith();

  assert.equal(config.title, 'রাবি এ ইউনিট মডেল টেস্ট ১');
  assert.equal(config.category, 'admission');
  assert.equal(config.scope.shift, null);
  assert.equal(config.scope.exam_year_label, null);
  assert.equal(config.marks_per_question, 1);
  assert.equal(config.is_published, false);
  assert.equal(config.distribution.length, 2);
  // Object key order is not part of the contract; the totals are.
  assert.equal(totalQuestionsFromDistribution(config.distribution), 30);
});

test('a shift outside the stored vocabulary is rejected', () => {
  assert.throws(() => configWith({ shift: 'shift-9' }), /shift must be one of/);
});

test('shift-1 is accepted and normalised', () => {
  assert.equal(configWith({ shift: 'shift-1' }).scope.shift, 'shift-1');
});

test('an admission year label must look like a session', () => {
  assert.throws(() => configWith({ exam_year_label: 'spring' }), /exam_year_label must look like/);
  assert.equal(configWith({ exam_year_label: '2024-25' }).scope.exam_year_label, '2024-25');
  assert.equal(configWith({ exam_year_label: '2024' }).scope.exam_year_label, '2024');
});

test('a non-admission category is refused with an explanation', () => {
  assert.throws(
    () => configWith({ category: 'model_test', track: 'hsc' }),
    /Automatic generation builds admission papers/
  );
});

test('an unknown field is refused rather than ignored', () => {
  assert.throws(() => configWith({ distibution: { english: 1 } }), /Unknown field/);
});

test('required fields are named when missing', () => {
  assert.throws(
    () => parseGenerationConfig({ title: 'x', duration_min: 10 }),
    /Missing required field\(s\): admission_unit_id, distribution/
  );
});

test('a pass mark above the derived total is rejected', () => {
  assert.throws(
    () => configWith({ marks_per_question: 1, pass_mark: 99 }),
    /Pass mark \(99\) is higher than the exam total \(30\)/
  );
});

test('negative marks above the question marks are rejected', () => {
  assert.throws(
    () => configWith({ marks_per_question: 1, default_negative_marks: 2 }),
    /Negative marks cannot exceed marks per question/
  );
});

test('a half-open exam window is rejected', () => {
  assert.throws(
    () => configWith({ start_time: '2026-12-01T10:00:00.000Z' }),
    /Provide both start and end time/
  );
});

test('an end before the start is rejected', () => {
  assert.throws(
    () =>
      configWith({
        start_time: '2026-12-01T10:00:00.000Z',
        end_time: '2026-12-01T09:00:00.000Z',
      }),
    /End time must be after the start time/
  );
});

test('assertGenerationWindow accepts an empty window', () => {
  assert.doesNotThrow(() => assertGenerationWindow(null, null, null));
});

test('a duration outside the authoring range is rejected', () => {
  assert.throws(() => configWith({ duration_min: 0 }), /at least 1/);
  assert.throws(() => configWith({ duration_min: 601 }), /at most 600/);
});

/* ------------------------------------------------------------------ */
/* Marks and metadata                                                  */
/* ------------------------------------------------------------------ */

test('total marks follow the question count and the pass mark is clamped', () => {
  // computeExamTotals is given a raw pair here: the parser already refuses a
  // pass mark above the total, so the clamp is the second line of defence.
  const totals = computeExamTotals({ marks_per_question: 0.5, pass_mark: 100 }, 30);

  assert.equal(totals.total_marks, 15);
  assert.equal(totals.pass_mark, 15);
});

test('a parsed pass mark is already limited by the parser', () => {
  const config = configWith({ marks_per_question: 2, pass_mark: 40 });

  assert.equal(config.pass_mark, 40);
  assert.equal(computeExamTotals(config, 30).total_marks, 60);
});

test('marks are rounded to two decimals', () => {
  const totals = computeExamTotals({ marks_per_question: 0.33, pass_mark: 1 }, 3);

  assert.equal(totals.total_marks, 0.99);
});

test('distributionToRpcObject is the payload the selector expects', () => {
  assert.deepEqual(distributionToRpcObject([{ subject_id: 'english', question_count: 4 }]), {
    english: 4,
  });
});

test('generation metadata records the filters and the distribution', () => {
  const config = configWith({ shift: 'shift-2', exam_year_label: '2024-25' });

  const meta = buildGenerationMeta(config, { adminId: 'admin-1', generatedAt: '2026-12-01T00:00:00.000Z' });

  assert.equal(meta.mode, 'auto');
  assert.equal(meta.generated_by, 'admin-1');
  assert.equal(meta.generated_at, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(meta.filters, {
    admission_unit_id: 'af38185a-5aaf-4f16-9eb3-c1fc9383cbca',
    shift: 'shift-2',
    exam_year_label: '2024-25',
    exam_session: null,
    paper_set: null,
  });
  assert.deepEqual(meta.distribution, config.distribution);
});
