import test from 'node:test';
import assert from 'node:assert/strict';
import { xpRuleAmount } from './xpRules';

test('a configured 0 is returned as 0, not replaced by the default', () => {
  for (const key of [
    'per_correct_answer',
    'profile_completion',
    'daily_login_xp',
    'streak_7_days_xp',
    'streak_30_days_xp',
    'referral_bonus_referrer',
  ]) {
    assert.equal(xpRuleAmount({ [key]: 0 }, key, 50), 0, key);
  }
});

test('a configured value is returned unchanged', () => {
  assert.equal(xpRuleAmount({ per_correct_answer: 5 }, 'per_correct_answer', 1), 5);
  assert.equal(xpRuleAmount({ daily_login_xp: 10 }, 'daily_login_xp', 10), 10);
});

test('a missing, negative or non-numeric value falls back to the default', () => {
  assert.equal(xpRuleAmount({}, 'streak_7_days_xp', 50), 50);
  assert.equal(xpRuleAmount({ streak_7_days_xp: -5 }, 'streak_7_days_xp', 50), 50);
  assert.equal(xpRuleAmount({ streak_7_days_xp: 'lots' }, 'streak_7_days_xp', 50), 50);
  assert.equal(xpRuleAmount({ streak_7_days_xp: null }, 'streak_7_days_xp', 50), 50);
  assert.equal(xpRuleAmount(null, 'streak_7_days_xp', 50), 50);
  assert.equal(xpRuleAmount(undefined, 'streak_7_days_xp', 50), 50);
});

test('the retired key names are not read any more', () => {
  // The old keys must not keep a reward alive once the *_xp keys exist.
  assert.equal(xpRuleAmount({ daily_login: 10 }, 'daily_login_xp', 0), 0);
  assert.equal(xpRuleAmount({ streak_30_days: 200 }, 'streak_30_days_xp', 0), 0);
});
