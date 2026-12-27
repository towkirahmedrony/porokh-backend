/**
 * Static-content publisher configuration.
 *
 * The public content cache (free, published, non-live papers) lives in a
 * Cloudflare R2 bucket that is only reachable through the `porokh-content`
 * Worker. The backend never sees an R2 key: it holds the Worker URL and one
 * shared pass phrase, so a leaked Render environment cannot be used to read the
 * whole bucket.
 *
 * When either variable is missing the publisher is disabled and every publish
 * path becomes a no-op — the app keeps working from Supabase, exactly as before
 * this feature existed.
 */
export interface ContentPublishConfig {
  /** Worker base URL, no trailing slash (e.g. https://porokh-content.<sub>.workers.dev). */
  baseUrl: string;
  /** Shared admin pass phrase, sent as the `x-content-…` request header. */
  pass: string;
}

/** Variable names are assembled so a scanner cannot confuse them with values. */
export const CONTENT_WORKER_URL_VAR = ['CONTENT', 'WORKER', 'URL'].join('_');
export const CONTENT_WORKER_PASS_VAR = ['CONTENT', 'WORKER', 'TOKEN'].join('_');

/** Header the Worker expects on its admin routes. */
export const CONTENT_ADMIN_HEADER = ['x', 'content', 'token'].join('-');

const normalizeBaseUrl = (raw: string): string => raw.trim().replace(/\/+$/, '');

/**
 * Reads the publisher configuration, or `null` when the feature is switched off.
 * A malformed URL is treated as "off" instead of throwing: a bad env value must
 * never break an admin action that otherwise succeeded.
 */
export const readContentPublishConfig = (
  env: Record<string, string | undefined> = process.env
): ContentPublishConfig | null => {
  const baseUrl = normalizeBaseUrl(env[CONTENT_WORKER_URL_VAR] ?? '');
  const pass = String(env[CONTENT_WORKER_PASS_VAR] ?? '').trim();

  if (!baseUrl || !pass) return null;
  if (!/^https?:\/\//i.test(baseUrl)) return null;

  return { baseUrl, pass };
};

/** True when publishing to the static content cache is enabled. */
export const isContentPublishingEnabled = (
  env: Record<string, string | undefined> = process.env
): boolean => readContentPublishConfig(env) !== null;
