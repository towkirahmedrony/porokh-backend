import type { CorsOptions } from 'cors';
import { DEFAULT_PUBLIC_WEB_URL } from './publicWeb';

/**
 * Capacitor's Android WebView loads the bundled app from these origins. They
 * are fixed by the Capacitor runtime, not by an operator, so they are always
 * allowed. Without them every request from the packaged APK is rejected at
 * preflight even though the same browser build works.
 */
export const CAPACITOR_ORIGINS = ['https://localhost', 'capacitor://localhost'] as const;

/**
 * The production student website (Cloudflare Pages). It is the origin every
 * link shared from the Android app points at, so its browser calls must pass
 * preflight too.
 */
export const PRODUCTION_WEB_ORIGINS = [DEFAULT_PUBLIC_WEB_URL] as const;

/**
 * The admin panel origin (Cloudflare Pages). Preview deployments and custom
 * domains belong in CLIENT_URL instead of this list.
 */
export const ADMIN_PANEL_ORIGINS = ['https://porokh-admin.pages.dev'] as const;

/**
 * The public marketing site (porokh-website). It reads
 * `GET /api/v1/releases/latest` from the browser to render the APK download
 * section, so its origin has to pass the preflight. A custom domain belongs in
 * CLIENT_URL rather than here.
 */
export const MARKETING_ORIGINS = ['https://proshno-nu.vercel.app'] as const;

/** Local tooling only: these must never widen the production allowlist. */
export const LOCAL_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
] as const;

/**
 * Browsers serialise `Origin` without a path or trailing slash. Operators,
 * however, routinely paste `https://example.com/` into CLIENT_URL. Comparing
 * the two raw strings rejected the production origin and turned every
 * preflight into a 500, so both sides are normalised before comparison.
 */
export const normalizeOrigin = (value: string): string =>
  value.trim().replace(/\/+$/, '').toLowerCase();

/** Parse the comma-separated CLIENT_URL variable into normalised origins. */
export const parseClientUrls = (raw: string | undefined): string[] =>
  (raw ?? '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

export interface AllowedOriginOptions {
  clientUrl?: string;
  nodeEnv?: string;
}

/**
 * Build the complete CORS allowlist. Order is stable and duplicates are
 * removed so tests and operators can reason about the exact set.
 */
export const buildAllowedOrigins = ({
  clientUrl,
  nodeEnv = process.env.NODE_ENV,
}: AllowedOriginOptions = {}): string[] => {
  const origins = [
    ...CAPACITOR_ORIGINS,
    ...PRODUCTION_WEB_ORIGINS,
    ...ADMIN_PANEL_ORIGINS,
    ...MARKETING_ORIGINS,
    ...parseClientUrls(clientUrl),
  ];

  // Fail closed: local origins are added only for an explicit development
  // run. An unset/typo'd NODE_ENV must never widen the production allowlist.
  if (nodeEnv === 'development') {
    origins.push(...LOCAL_DEV_ORIGINS);
  }

  return [...new Set(origins.map(normalizeOrigin).filter((origin) => Boolean(origin) && origin !== '*'))];
};

/** Requests without an Origin header (curl, server-to-server) stay allowed. */
export const isOriginAllowed = (
  origin: string | undefined,
  allowedOrigins: readonly string[]
): boolean => !origin || allowedOrigins.includes(normalizeOrigin(origin));

interface CorsError extends Error {
  status?: number;
}

/**
 * CORS middleware options shared by the Express app. `credentials: true` is
 * required for the Supabase bearer token flow and is only meaningful because
 * the allowed origin is echoed instead of wildcarded.
 */
export const createCorsOptions = (
  options: AllowedOriginOptions = {}
): CorsOptions => {
  const allowedOrigins = buildAllowedOrigins(options);

  return {
    origin: function (origin, callback) {
      if (isOriginAllowed(origin, allowedOrigins)) {
        callback(null, true);
      } else {
        // A rejected origin is a client error, not an internal failure.
        // Returning 403 keeps monitoring meaningful and makes it greppable.
        const error = new Error('Origin not allowed by CORS') as CorsError;
        error.status = 403;
        callback(error);
      }
    },
    credentials: true,
  };
};
