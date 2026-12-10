import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  evaluateFeatureFlags,
  isFlagEnabledForStudent,
  rolloutBucket,
} from './featureFlags.core.ts';

const student = { hsc_batch: '2026', study_goal: 'medical', hsc_group: 'science' };

describe('isFlagEnabledForStudent', () => {
  test('off flag stays off even when rules match', () => {
    assert.equal(
      isFlagEnabledForStudent({ key: 'exam_module', is_enabled: false, rules: {} }, student, 'user-1'),
      false,
    );
    assert.equal(
      isFlagEnabledForStudent({ key: 'exam_module', is_enabled: null, rules: {} }, student, 'user-1'),
      false,
    );
  });

  test('enabled flag with no rules is on for everyone', () => {
    assert.equal(
      isFlagEnabledForStudent({ key: 'exam_module', is_enabled: true, rules: null }, student, 'user-1'),
      true,
    );
    assert.equal(
      isFlagEnabledForStudent({ key: 'exam_module', is_enabled: true, rules: {} }, student, 'user-1'),
      true,
    );
  });

  test('batch / goal / group rules must all match the profile', () => {
    const rules = { hsc_batch: '2026', study_goal: 'medical', hsc_group: 'science' };
    assert.equal(isFlagEnabledForStudent({ key: 'f', is_enabled: true, rules }, student, 'u1'), true);
    assert.equal(
      isFlagEnabledForStudent({ key: 'f', is_enabled: true, rules }, { ...student, hsc_batch: '2027' }, 'u1'),
      false,
    );
    assert.equal(
      isFlagEnabledForStudent({ key: 'f', is_enabled: true, rules }, { ...student, study_goal: 'hsc' }, 'u1'),
      false,
    );
    assert.equal(
      isFlagEnabledForStudent({ key: 'f', is_enabled: true, rules }, { ...student, hsc_group: null }, 'u1'),
      false,
    );
  });

  test('unknown advanced keys do not hide an enabled flag', () => {
    assert.equal(
      isFlagEnabledForStudent(
        { key: 'f', is_enabled: true, rules: { target_board: 'dhaka' } },
        student,
        'u1',
      ),
      true,
    );
  });

  test('rollout_percent keeps the same students as the percent grows', () => {
    const userId = 'user-42';
    const bucket = rolloutBucket(userId, 'exam_module');
    const at = (percent: number) =>
      isFlagEnabledForStudent(
        { key: 'exam_module', is_enabled: true, rules: { rollout_percent: percent } },
        student,
        userId,
      );
    assert.equal(at(0), false);
    assert.equal(at(100), true);
    assert.equal(at(bucket + 1), true);
    if (bucket > 0) assert.equal(at(bucket), false);
  });
});

describe('rolloutBucket', () => {
  test('is deterministic and stays within 0-99', () => {
    for (const userId of ['a', 'b', 'user-1', 'user-2']) {
      const first = rolloutBucket(userId, 'exam_module');
      assert.equal(first, rolloutBucket(userId, 'exam_module'));
      assert.ok(first >= 0 && first <= 99);
    }
  });

  test('spreads different users across buckets', () => {
    const buckets = new Set(
      Array.from({ length: 50 }, (_, i) => rolloutBucket(`user-${i}`, 'exam_module')),
    );
    assert.ok(buckets.size > 30, `expected a spread of buckets, got ${buckets.size}`);
  });
});

describe('evaluateFeatureFlags', () => {
  test('returns one state per flag', () => {
    assert.deepEqual(
      evaluateFeatureFlags(
        [
          { key: 'on', is_enabled: true, rules: {} },
          { key: 'off', is_enabled: false, rules: {} },
          { key: 'batch27', is_enabled: true, rules: { hsc_batch: '2027' } },
        ],
        student,
        'user-1',
      ),
      [
        { key: 'on', enabled: true },
        { key: 'off', enabled: false },
        { key: 'batch27', enabled: false },
      ],
    );
  });
});
