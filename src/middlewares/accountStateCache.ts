/**
 * Bounded, very short-lived cache for the account state read on every
 * authenticated request.
 *
 * `requireAuth` reads `profiles` (account status and session revocation) once
 * per request, after the Supabase token verification it overlaps. That read is
 * pure lookup work: the admin panel issues a burst of parallel requests on each
 * screen, so the same row was fetched several times per page open.
 *
 * The TTL is deliberately tiny (5 seconds), and it is the only freshness bound:
 *
 *  - a suspension or a forced logout must take effect promptly, so the value is
 *    cached for seconds, not minutes;
 *  - the two administrative paths that change it (set_user_account_status and
 *    revoke_user_sessions) invalidate the entry in the process that served the
 *    write, so the admin who pressed the button sees the new state at once;
 *  - a TTL this short also bounds the window on another Render instance that
 *    never saw the invalidation;
 *  - only a successful read is cached. A database error is never stored, so a
 *    transient failure can never become a cached "the account is active" answer;
 *  - the map is bounded: expired entries are dropped first, then the oldest, so
 *    a flood of distinct user ids cannot grow memory without limit.
 */

const TTL_MS = 5_000;
const MAX_ENTRIES = 5_000;

export interface CachedAccountState {
  accountStatus: string | null;
  sessionsRevokedAt: string | null;
}

type Entry = {
  state: CachedAccountState;
  expiresAt: number;
};

const store = new Map<string, Entry>();

const stats = { hits: 0, misses: 0 };

/** Drops expired entries, then the oldest ones while the map is over budget. */
const evict = (now: number): void => {
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) store.delete(key);
  }

  while (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
};

export const getCachedAccountState = (
  userId: string,
  now: number = Date.now()
): CachedAccountState | null => {
  const entry = store.get(userId);

  if (!entry) {
    stats.misses += 1;
    return null;
  }

  if (entry.expiresAt <= now) {
    store.delete(userId);
    stats.misses += 1;
    return null;
  }

  stats.hits += 1;
  return entry.state;
};

export const setCachedAccountState = (
  userId: string,
  state: CachedAccountState,
  now: number = Date.now()
): void => {
  if (store.size >= MAX_ENTRIES) evict(now);
  store.set(userId, { state, expiresAt: now + TTL_MS });
};

/** Called by the suspend and revoke paths so the change is visible at once. */
export const invalidateAccountState = (userId: string): void => {
  store.delete(userId);
};

export const clearAccountStateCache = (): void => {
  store.clear();
};

export const accountStateCacheStats = (): { size: number; hits: number; misses: number } => ({
  size: store.size,
  hits: stats.hits,
  misses: stats.misses,
});

export const ACCOUNT_STATE_CACHE_TTL_MS = TTL_MS;
export const ACCOUNT_STATE_CACHE_MAX_ENTRIES = MAX_ENTRIES;
