/**
 * Canonical public website origin.
 *
 * The backend builds public links (including password recovery redirects) and
 * reads the published `/version.json` manifest from this origin. `PUBLIC_WEB_URL`
 * can override it for a staging deployment; a missing or invalid value falls
 * back to the production site rather than producing broken links.
 */
export const DEFAULT_PUBLIC_WEB_URL = 'https://porokh.pages.dev';

export const publicWebUrl = (override = process.env.PUBLIC_WEB_URL): string => {
  const raw = (override ?? '').trim();
  if (!raw) return DEFAULT_PUBLIC_WEB_URL;

  try {
    const url = new URL(raw);
    const isHttps = url.protocol === 'https:';
    const isLoopback =
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.hostname === '[::1]');

    return isHttps || isLoopback ? url.origin : DEFAULT_PUBLIC_WEB_URL;
  } catch {
    return DEFAULT_PUBLIC_WEB_URL;
  }
};
