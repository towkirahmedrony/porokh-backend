import { Request, Response, NextFunction } from 'express';
import { cache, type RateLimitDecision } from '../lib/cache/cache';

type RateLimitOptions = {
  windowMs: number;
  max: number;
  keyPrefix: string;
  /** Also count this route in Redis when the optional cache is configured. */
  distributed?: boolean;
};

type Bucket = {
  count: number;
  resetAt: number;
};

type RemoteLimiter = (
  scope: string,
  identity: string,
  windowMs: number,
  max: number
) => Promise<RateLimitDecision>;

const buckets = new Map<string, Bucket>();

/**
 * Upper bound on tracked keys. Expired buckets are pruned first; if the map is
 * still full the oldest keys are dropped. Dropping a live bucket can only make
 * the limiter more permissive for that key (it restarts a window), never block
 * a legitimate user, and it keeps memory flat under an IP flood.
 */
const MAX_BUCKETS = 10_000;

let rejected = 0;

const prune = (now: number): void => {
  for (const [bucketKey, value] of buckets.entries()) {
    if (value.resetAt <= now) buckets.delete(bucketKey);
  }

  while (buckets.size >= MAX_BUCKETS) {
    const oldest = buckets.keys().next().value;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
};

const getIdentity = (req: Request): string => {
  const mapped = req as Request & { user?: { id?: string }; userId?: string };
  const userId = mapped.user?.id ?? mapped.userId;

  if (userId) return userId;

  return req.ip || req.socket.remoteAddress || 'unknown';
};

const getClientKey = (req: Request, keyPrefix: string): string => {
  const identity = getIdentity(req);
  const mapped = req as Request & { user?: { id?: string }; userId?: string };

  return mapped.user?.id || mapped.userId
    ? `${keyPrefix}:user:${identity}`
    : `${keyPrefix}:ip:${identity}`;
};

const sendRejection = (res: Response, keyPrefix: string, retryAfter: number): void => {
  rejected += 1;
  // Key prefix only: never the user id or IP address.
  console.warn(`[rate-limit] rejected request on ${keyPrefix}`);

  res.setHeader('Retry-After', String(Math.max(0, retryAfter)));
  res.status(429).json({
    success: false,
    message: 'Too many requests. Please slow down.',
    data: null,
  });
};

/**
 * Fixed-window limiter for sensitive endpoints.
 *
 * The in-process bucket is always consumed first and is the hard floor: when
 * Redis is missing, slow, open, over quota, or returning errors, the request
 * still meets the same local limit as before. Routes that opt into
 * `distributed` additionally ask Redis for a shared count; a shared rejection
 * is enforced, and a shared failure is ignored after the local decision.
 */
export const rateLimit = (
  options: RateLimitOptions,
  deps: { remote?: RemoteLimiter } = {}
) => {
  const remote = deps.remote;
  const useRemote = options.distributed === true && (Boolean(remote) || cache.enabled);

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = getClientKey(req, options.keyPrefix);
    const bucket = buckets.get(key);

    const proceed = (): void => {
      if (!useRemote) return next();

      let call: Promise<RateLimitDecision>;

      try {
        call = remote
          ? remote(options.keyPrefix, getIdentity(req), options.windowMs, options.max)
          : cache.consumeRateLimit(
              options.keyPrefix,
              getIdentity(req),
              options.windowMs,
              options.max
            );
      } catch {
        return next();
      }

      void call
        .then((decision) => {
          if (res.headersSent) return;

          if (decision.available && !decision.allowed) {
            sendRejection(res, options.keyPrefix, decision.retryAfterSec);
            return;
          }

          next();
        })
        .catch(() => {
          if (!res.headersSent) next();
        });
    };

    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= MAX_BUCKETS) prune(now);
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return proceed();
    }

    if (bucket.count >= options.max) {
      const retryAfter = Math.max(0, Math.ceil((bucket.resetAt - now) / 1000));
      return sendRejection(res, options.keyPrefix, retryAfter);
    }

    bucket.count += 1;

    return proceed();
  };
};

export const rateLimitStats = (): { buckets: number; rejected: number } => ({
  buckets: buckets.size,
  rejected,
});

/** Test hook: keeps cases independent without exporting the bucket map. */
export const resetRateLimitState = (): void => {
  buckets.clear();
  rejected = 0;
};

export default rateLimit;
