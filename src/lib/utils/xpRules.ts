/**
 * Reads one numeric value out of the `xp_rules` app config.
 *
 * A configured 0 is a real setting — it switches a reward off — so only a
 * missing, non-numeric or negative value falls back to the default. The old
 * `rules.x || fallback` readers turned 0 into the default, which made a reward
 * impossible to disable from the admin panel.
 */
export const xpRuleAmount = (rules: unknown, key: string, fallback: number): number => {
  const raw = (rules as Record<string, unknown> | null | undefined)?.[key];

  // `Number(null)` and `Number('')` are 0; a missing value must fall back, not
  // disable the reward.
  if (raw === null || raw === undefined || raw === '') return fallback;

  const value = Number(raw);

  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
