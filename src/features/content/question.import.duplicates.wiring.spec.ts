import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Contract guard for the duplicate pre-check wiring.
 *
 * The live RPC cannot run in this suite, so the source is asserted structurally:
 * one RPC call per paper, the duplicate check before any insert, and the report
 * returned to the admin preview.
 */

const source = (relative: string): string => {
  const nodeRequire = createRequire(__filename);
  return nodeRequire('node:fs').readFileSync(
    nodeRequire('node:path').join(process.cwd(), 'src', 'features', 'content', relative),
    'utf8'
  );
};

test('the import service checks duplicates with one RPC batch before inserting', () => {
  const text = source('question.import.service.ts');

  assert.match(text, /supabase\.rpc\('check_question_duplicates'/);
  assert.match(text, /DUPLICATE_CHECK_CHUNK = 200/);

  // The check must run before the plan is built and before any insert.
  const checkAt = text.indexOf('await checkDuplicates(items)');
  const planAt = text.indexOf('planImportBatch(items, duplicates)');
  const insertAt = text.indexOf("from('questions')\n      .insert(chunkRecords)");

  assert.ok(checkAt > 0, 'the duplicate check must be awaited');
  assert.ok(planAt > checkAt, 'the plan is built from the duplicate decisions');
  assert.ok(insertAt > planAt, 'nothing is inserted before the plan is known');

  // The per-question hash lookup is gone: duplicates come from the RPC only.
  assert.equal(text.includes('loadExistingHashes'), false);
  assert.equal(text.includes("eq('subject_id'"), false);
  assert.equal(text.includes('.in('), false);
});

test('the import service returns the duplicate report with every response', () => {
  const text = source('question.import.service.ts');

  assert.match(text, /duplicate_report: DuplicateReport/);
  assert.equal((text.match(/duplicate_report: duplicateReport/g) ?? []).length, 2);
  assert.match(text, /buildDuplicateReport\(duplicates\)/);
});

test('a 23505 conflict links the canonical question from the error detail', () => {
  const text = source('question.import.service.ts');

  assert.match(text, /canonicalIdFromError/);
  assert.match(text, /canonical_question_id=/);
  assert.match(text, /error\?\.code === '23505'/);
});

test('the import service exposes a needs_review outcome instead of guessing', () => {
  const text = source('question.import.service.ts');
  const plan = source('question.import.ts');

  assert.match(text, /needs_review/);
  assert.match(plan, /'insert' \| 'duplicate' \| 'needs_review' \| 'invalid'/);
  assert.match(plan, /decision\?\.status === 'same_stem_diff_options'/);
});
