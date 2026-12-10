// Pure evaluation of feature-flag targeting rules for a student.
//
// The admin panel stores simple picks (batch / goal / group / rollout %)
// in the `rules` JSON column; this module decides, per signed-in student,
// whether a flag is on for them. Kept free of Express/Supabase so it can be
// unit-tested directly (see featureFlags.spec.ts).

export interface FeatureFlagRow {
  key: string;
  is_enabled: boolean | null;
  rules: Record<string, unknown> | null;
}

export interface StudentFlagProfile {
  hsc_batch: string | null;
  study_goal: string | null;
  hsc_group: string | null;
}

/**
 * Deterministic 0-99 bucket for gradual rollout. The same student always
 * lands in the same bucket for a given flag, so raising the percentage only
 * ever adds students — nobody who already saw the feature loses it.
 * FNV-1a over `${userId}:${flagKey}`; no randomness, no storage.
 */
export const rolloutBucket = (userId: string, flagKey: string): number => {
  const input = `${userId}:${flagKey}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100;
};

const matchesStringRule = (
  rules: Record<string, unknown>,
  ruleKey: string,
  profileValue: string | null,
): boolean => {
  const wanted = rules[ruleKey];
  if (typeof wanted !== 'string' || wanted === '') return true;
  return profileValue === wanted;
};

/**
 * A flag is on for a student when it is enabled globally and every known
 * targeting rule matches their profile. Unknown (advanced) rule keys are
 * ignored rather than failing closed, so a typo'd extra key can never hide a
 * feature that an admin switched on for everyone.
 */
export const isFlagEnabledForStudent = (
  flag: FeatureFlagRow,
  profile: StudentFlagProfile,
  userId: string,
): boolean => {
  if (flag.is_enabled !== true) return false;
  const rules = flag.rules;
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return true;

  if (!matchesStringRule(rules, 'hsc_batch', profile.hsc_batch)) return false;
  if (!matchesStringRule(rules, 'study_goal', profile.study_goal)) return false;
  if (!matchesStringRule(rules, 'hsc_group', profile.hsc_group)) return false;

  const percent = rules.rollout_percent;
  if (typeof percent === 'number' && Number.isFinite(percent)) {
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    if (rolloutBucket(userId, flag.key) >= clamped) return false;
  }

  return true;
};

export const evaluateFeatureFlags = (
  flags: FeatureFlagRow[],
  profile: StudentFlagProfile,
  userId: string,
): Array<{ key: string; enabled: boolean }> =>
  flags.map((flag) => ({
    key: flag.key,
    enabled: isFlagEnabledForStudent(flag, profile, userId),
  }));
