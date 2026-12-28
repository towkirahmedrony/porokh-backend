/**
 * Commercial-module switch for the free-platform transition.
 *
 * Porokh now runs as a completely free platform: no Premium plans, no coins,
 * no marketplace and no payments. All commercial code is kept in place (see
 * `docs/FREE_PLATFORM_TRANSITION.md`) but is dormant unless an operator sets
 * `COMMERCIAL_ENABLED=true`.
 *
 * When the switch is OFF (the default):
 *
 *  - every signed-in user resolves to unlimited access, so no learning or exam
 *    feature can be locked behind a subscription;
 *  - metered daily quotas are not consumed;
 *  - the payment / marketplace / monetization HTTP routes are not mounted and
 *    answer 410 Gone, so no request can start a transaction.
 *
 * Nothing here touches the database: existing subscription, grant, coin,
 * payment and marketplace records stay exactly as they are.
 *
 * The switch is read on every call (not once at import) so module-level tests
 * can exercise the dormant commercial logic without restarting the process.
 */
export const isCommercialEnabled = (): boolean =>
  String(process.env.COMMERCIAL_ENABLED ?? '').trim().toLowerCase() === 'true';

/**
 * The shape `get_user_access` returns in production and the services read.
 * `unlimited_all` is what the client uses to stop showing quotas, and `premium`
 * is what the server-side content lock and practice RPC gates check.
 */
export interface FreeAccessState {
  tier: string;
  premium: boolean;
  source: string;
  premium_expires_at: string | null;
  unlimited_all: boolean;
  unlimited_features: string[] | null;
}

export const FREE_ACCESS_STATE: FreeAccessState = {
  tier: 'free',
  premium: true,
  source: 'free_platform',
  premium_expires_at: null,
  unlimited_all: true,
  unlimited_features: null,
};

/** Allowed result shape for `consume_quota`, mirrored from the SQL function. */
export const buildUnlimitedQuota = (): {
  allowed: boolean;
  limit: number | null;
  used: number;
  reset_at: string | null;
} => ({ allowed: true, limit: null, used: 0, reset_at: null });
