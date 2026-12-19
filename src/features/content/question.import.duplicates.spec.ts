import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuplicateReport,
  decideDuplicates,
  sameAnswerText,
  type DuplicateCheckRow,
} from './question.import.duplicates';

const existingId = '8b0c9a44-1111-4111-8111-222233334444';
const otherId = '9c1d2b55-2222-4222-8222-333344445555';

const row = (overrides: Partial<DuplicateCheckRow>): DuplicateCheckRow => ({
  item_index: 0,
  status: 'new',
  matches: [],
  ...overrides,
});

const match = (overrides: Record<string, unknown> = {}) => ({
  id: existingId,
  slug: 'vector-cross-product',
  subject_id: 'sub_physics',
  chapter_id: 'chap_vectors',
  status: 'draft',
  match: 'exact',
  stem_bn: 'প্রশ্ন',
  stem_en: 'Question',
  correct_bn: 'খ',
  correct_en: 'B',
  ...overrides,
});

test('decideDuplicates keeps the paper order and defaults missing rows to no_text', () => {
  const decisions = decideDuplicates([0, 1, 2], [row({ item_index: 2 })]);

  assert.deepEqual(
    decisions.map((decision) => [decision.index, decision.status]),
    [
      [0, 'no_text'],
      [1, 'no_text'],
      [2, 'new'],
    ]
  );
});

test('decideDuplicates reuses an exact match id and ignores stem-only matches', () => {
  const decisions = decideDuplicates(
    [0, 1],
    [
      row({
        item_index: 0,
        status: 'exact_duplicate',
        matches: [
          match({ id: otherId, match: 'stem' }) as never,
          match() as never,
        ],
      }),
      row({ item_index: 1, status: 'exact_duplicate', matches: [match({ match: 'stem' }) as never] }),
    ]
  );

  assert.equal(decisions[0].existing_question_id, existingId);
  assert.equal(decisions[1].existing_question_id, undefined);
});

test('decideDuplicates drops malformed match rows instead of trusting them', () => {
  const decisions = decideDuplicates(
    [0],
    [row({ status: 'exact_duplicate', matches: [{ id: 'not-a-uuid' } as never] })]
  );

  assert.equal(decisions[0].existing_question_id, undefined);
  assert.deepEqual(decisions[0].matches, []);
});

test('decideDuplicates ignores unknown statuses and unknown item indexes', () => {
  const decisions = decideDuplicates(
    [0, 1],
    [
      { item_index: 0, status: 'mystery' as never, matches: [] },
      row({ item_index: 99 }),
    ]
  );

  assert.deepEqual(
    decisions.map((decision) => decision.status),
    ['no_text', 'no_text']
  );
});

test('buildDuplicateReport summarises every status and lists ids for review', () => {
  const decisions = decideDuplicates(
    [0, 1, 2, 3],
    [
      row({ item_index: 0, status: 'exact_duplicate', matches: [match() as never] }),
      row({
        item_index: 1,
        status: 'same_stem_diff_options',
        matches: [match({ id: otherId, match: 'stem', correct_bn: 'গ' }) as never],
      }),
      row({ item_index: 2, status: 'new' }),
      row({ item_index: 3, status: 'no_text' }),
    ]
  );

  const report = buildDuplicateReport(decisions);

  assert.equal(report.new, 1);
  assert.equal(report.exact_duplicate, 1);
  assert.equal(report.same_stem_diff_options, 1);
  assert.equal(report.no_text, 1);
  assert.deepEqual(report.exact_duplicate_ids, [existingId]);
  assert.deepEqual(report.same_stem, [
    {
      index: 1,
      existing_question_id: otherId,
      existing_correct_bn: 'গ',
      existing_stem_bn: 'প্রশ্ন',
    },
  ]);
});

test('sameAnswerText compares the injected answer with the existing one', () => {
  assert.equal(sameAnswerText('A × B = −B × A', ' A ×  B = −B × A '), true);
  assert.equal(sameAnswerText('ক', 'খ'), false);
  assert.equal(sameAnswerText('', ''), false);
  assert.equal(sameAnswerText(null, 'খ'), false);
});
