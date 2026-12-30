import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPubliclyCacheable,
  revisionOf,
  sanitizeComprehension,
  sanitizeQuestionOptions,
} from './r2.payload';

/**
 * The public content cache must never hold a draft, a premium paper or a paper
 * inside a live/scheduled window. These are the guarantees the client relies on
 * for "free content only", so they are pinned here.
 */

const NOW = Date.parse('2026-12-27T12:00:00Z');

test('draft papers are never cached', () => {
  assert.equal(isPubliclyCacheable({ is_published: false }, NOW), false);
  assert.equal(isPubliclyCacheable({ is_published: null }, NOW), false);
});

test('premium papers are never cached, even when published', () => {
  assert.equal(isPubliclyCacheable({ is_published: true, is_premium: true }, NOW), false);
});

test('a published free paper without a window is cached', () => {
  assert.equal(
    isPubliclyCacheable({ is_published: true, is_premium: false }, NOW),
    true
  );
});

test('a scheduled paper is not cached until its window closes', () => {
  const paper = {
    is_published: true,
    is_premium: false,
    start_time: '2026-12-27T14:00:00Z',
    end_time: '2026-12-27T15:00:00Z',
  };
  assert.equal(isPubliclyCacheable(paper, NOW), false);
  // After the window it is a normal past paper again.
  assert.equal(isPubliclyCacheable(paper, Date.parse('2026-12-27T16:00:00Z')), true);
});

test('a live paper is not cached while its window is open', () => {
  const paper = {
    is_published: true,
    is_premium: false,
    start_time: '2026-12-27T11:00:00Z',
    end_time: '2026-12-27T13:00:00Z',
  };
  assert.equal(isPubliclyCacheable(paper, NOW), false);
});

test('answer flags are stripped from options and returned separately', () => {
  const { options, correctOptionIds } = sanitizeQuestionOptions([
    { id: 1, text_bn: 'ক', isCorrect: false },
    { id: 2, text_bn: 'খ', isCorrect: true, internal_note: 'keep private' },
    { id: 3, text_en: 'c' },
    { text_bn: 'no id' },
  ]);

  assert.deepEqual(correctOptionIds, ['2']);
  assert.equal(options.length, 3);
  assert.equal(JSON.stringify(options).includes('isCorrect'), false);
  assert.equal(JSON.stringify(options).includes('internal_note'), false);
  assert.deepEqual(options[1], { id: 2, text_bn: 'খ' });
});

test('an option flagged both ways is treated as correct once', () => {
  const { correctOptionIds } = sanitizeQuestionOptions([
    { id: 'a', isCorrect: true, is_correct: true },
  ]);
  assert.deepEqual(correctOptionIds, ['a']);
});

test('a stimulus is published as its text and image only', () => {
  const passage = sanitizeComprehension({
    id: 'c1',
    body: 'When we think of intelligent members of the animal kingdom...',
    sequence: 3,
    media_id: 'm1',
    media_library: { id: 'm1', file_name: 'x.png', file_type: 'image/png', file_url: 'https://cdn/x.png' },
  });

  assert.deepEqual(passage, {
    id: 'c1',
    body: 'When we think of intelligent members of the animal kingdom...',
    image_url: 'https://cdn/x.png',
  });
  assert.equal(JSON.stringify(passage).includes('file_name'), false);
});

test('a stimulus with no text and no image is dropped', () => {
  assert.equal(sanitizeComprehension({ id: 'c1', body: '   ' }), null);
  assert.equal(sanitizeComprehension(null), null);
  assert.equal(sanitizeComprehension({ body: 'no id' }), null);
});

test('the revision changes when any field of the payload changes', () => {
  const base = { schemaVersion: 1, questions: [{ id: 'q1', body: { text_bn: 'x' } }] };
  const edited = { schemaVersion: 1, questions: [{ id: 'q1', body: { text_bn: 'y' } }] };
  assert.notEqual(revisionOf(base), revisionOf(edited));
  assert.equal(revisionOf(base), revisionOf({ ...base }));
});
