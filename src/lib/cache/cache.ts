import 'dotenv/config';
import { createHash } from 'crypto';
import { Redis } from '@upstash/redis';
import logger from '../utils/logger';

/**
 * Optional Upstash Redis layer.
 *
 * Supabase is the source of truth. Every method here is best-effort: a missing
 * configuration, a timeout, a transport error, quota exhaustion or malformed
 * data all degrade to a cache miss. Nothing in this module throws to a route.
 */

export interface RedisTransport {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { ex: number }): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  eval(script: string, keys: string[], args: Array<string | number>): Promise<unknown>;
}

export interface CacheLogger {
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, error?: unknown): void;
}

export interface CreateCacheOptions {
  url?: string;
  token?: string;
  nodeEnv?: string;
  timeoutMs?: number;
  monthlyBudget?: number;
  transport?: RedisTransport;
  now?: () => number;
  logger?: CacheLogger;
  logStartup?: boolean;
}

export interface CacheLookup<T> {
  hit: boolean;
  value: T | null;
  source: 'l1' | 'redis' | 'miss' | 'disabled';
}

export interface RateLimitDecision {
  available: boolean;
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

export interface CacheStats {
  configured: boolean;
  prefix: string;
  breakerState: 'closed' | 'open' | 'half_open';
  breakerOpens: number;
  openReason: string | null;
  cooldownMs: number;
  l1Entries: number;
  monthly: {
    month: string;
    commands: number;
    budget: number;
    exhausted: boolean;
  };
  counters: {
    commands: number;
    hits: number;
    l1Hits: number;
    misses: number;
    sets: number;
    deletes: number;
    invalidations: number;
    skippedOversize: number;
    timeouts: number;
    transportFailures: number;
    quotaErrors: number;
  };
}

export interface CacheLayer {
  readonly enabled: boolean;
  readonly prefix: string;
  getJson<T>(domain: string, id: string, ttlSeconds: number): Promise<CacheLookup<T>>;
  setJson(domain: string, id: string, value: unknown, ttlSeconds: number): Promise<void>;
  readThrough<T>(
    domain: string,
    id: string,
    ttlSeconds: number,
    load: () => Promise<T>
  ): Promise<T>;
  deleteEntry(domain: string, id: string): Promise<void>;
  invalidateDomain(domain: string): Promise<void>;
  consumeRateLimit(
    scope: string,
    identity: string,
    windowMs: number,
    max: number
  ): Promise<RateLimitDecision>;
  stats(): CacheStats;
  reset(): void;
}

const DEFAULT_TIMEOUT_MS = 300;
const DEFAULT_MONTHLY_BUDGET = 450_000;
const MAX_VALUE_BYTES = 100 * 1024;
const MAX_L1_ENTRIES = 100;
const MAX_L1_VALUE_BYTES = 32 * 1024;
const L1_MAX_TTL_MS = 60_000;
const BREAKER_FAILURE_THRESHOLD = 5;
const BREAKER_COOLDOWN_MS = 60_000;
const QUOTA_COOLDOWN_MS = 15 * 60_000;
const MAX_REGISTRY_KEYS = 300;
const DELETE_CHUNK_SIZE = 100;

/**
 * INCR and PEXPIRE in one atomic command. The TTL is applied in the same round
 * trip that creates the key, so a dropped response can never leave a counter
 * without an expiry.
 */
const RATE_LIMIT_SCRIPT =
  "local current = redis.call('INCR', KEYS[1]) " +
  "if current == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end " +
  'return current';

class TimeoutError extends Error {
  constructor() {
    super('redis command timed out');
    this.name = 'TimeoutError';
  }
}

const envLabel = (nodeEnv: string | undefined): string => {
  const value = (nodeEnv ?? 'development').toLowerCase();

  if (value === 'production') return 'prod';
  if (value === 'development') return 'dev';

  const clean = value.replace(/[^a-z0-9_-]/g, '');

  return clean || 'unknown';
};

const monthKey = (timestamp: number): string => {
  const date = new Date(timestamp);

  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

const nextMonthStart = (timestamp: number): number => {
  const date = new Date(timestamp);

  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0, 0);
};

const digest = (value: string): string =>
  createHash('sha256').update(value).digest('base64url').slice(0, 22);

const normalizeTtl = (ttlSeconds: number): number =>
  Number.isFinite(ttlSeconds) && ttlSeconds >= 1 ? Math.ceil(ttlSeconds) : 1;

const isQuotaError = (error: unknown): boolean => {
  const status = (error as { status?: unknown } | null)?.status;
  const message = error instanceof Error ? error.message : String(error);

  return (
    status === 429 ||
    /quota|max requests|request limit|limit exceeded|too many requests/i.test(message)
  );
};

const withTimeout = async <T>(operation: PromiseLike<T>, timeoutMs: number): Promise<T> => {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return operation;

  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        // The timer is always cleared in `finally`; it must stay ref'd so a
        // caller with nothing else pending still observes the timeout instead
        // of the event loop draining with the promise unresolved.
        timer = setTimeout(() => reject(new TimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const buildTransport = (
  url: string,
  token: string,
  timeoutMs: number
): RedisTransport | null => {
  try {
    const parsed = new URL(url);
    const loopback = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname);

    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
      return null;
    }

    const client = new Redis({
      url,
      token,
      automaticDeserialization: false,
      retry: false,
      signal: () => AbortSignal.timeout(timeoutMs),
    });

    return {
      get: (key) => client.get(key),
      set: (key, value, options) => client.set(key, value, { ex: options.ex }),
      del: (...keys) => client.del(...keys),
      eval: (script, keys, args) => client.eval(script, keys, args),
    };
  } catch {
    return null;
  }
};

type CommandResult<T> = { ok: true; value: T } | { ok: false };

interface L1Entry {
  expiresAt: number;
  value: unknown;
}

/** Stable, non-reversible key suffix for filter objects; keeps values out of keys. */
export const cacheFingerprint = (value: unknown): string => {
  try {
    return digest(JSON.stringify(value) ?? '');
  } catch {
    return digest(String(value));
  }
};

export const createCacheLayer = (options: CreateCacheOptions = {}): CacheLayer => {
  const log = options.logger ?? (logger as unknown as CacheLogger);
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const monthlyBudget = options.monthlyBudget ?? DEFAULT_MONTHLY_BUDGET;
  const prefix = `porokh:${envLabel(options.nodeEnv ?? process.env.NODE_ENV)}:v1:`;

  const transport =
    options.transport ??
    (options.url && options.token ? buildTransport(options.url, options.token, timeoutMs) : null);

  const enabled = Boolean(transport);

  if (options.logStartup !== false) {
    if (enabled) {
      log.info(`[cache] Upstash enabled (${prefix})`);
    } else {
      log.info('[cache] Upstash not configured; running Supabase-only');
    }
  }

  const l1 = new Map<string, L1Entry>();
  const inflight = new Map<string, Promise<unknown>>();
  const registry = new Map<string, Set<string>>();

  const counters = {
    commands: 0,
    hits: 0,
    l1Hits: 0,
    misses: 0,
    sets: 0,
    deletes: 0,
    invalidations: 0,
    skippedOversize: 0,
    timeouts: 0,
    transportFailures: 0,
    quotaErrors: 0,
  };

  let breakerState: 'closed' | 'open' | 'half_open' = 'closed';
  let consecutiveFailures = 0;
  let breakerOpens = 0;
  let openUntil = 0;
  let openReason: string | null = null;
  let probeInFlight = false;

  let currentMonth = monthKey(now());
  let commandsThisMonth = 0;
  let budgetExhausted = false;

  const keyFor = (domain: string, id: string): string => `${prefix}${domain}:${id}`;

  const rollMonth = (): void => {
    const next = monthKey(now());
    if (next === currentMonth) return;

    currentMonth = next;
    commandsThisMonth = 0;

    if (budgetExhausted) {
      budgetExhausted = false;
      if (breakerState === 'open' && openReason === 'budget') {
        breakerState = 'closed';
        consecutiveFailures = 0;
        openUntil = 0;
        openReason = null;
        probeInFlight = false;
        log.info('[cache] monthly command budget reset; Redis re-enabled');
      }
    }
  };

  const openBreaker = (cooldownMs: number, reason: string): void => {
    const alreadyOpenForSameReason = breakerState === 'open' && openReason === reason;

    breakerState = 'open';
    openUntil = now() + cooldownMs;
    openReason = reason;
    probeInFlight = false;

    if (!alreadyOpenForSameReason) {
      breakerOpens += 1;
      log.warn(
        `[cache] circuit open for ${Math.round(cooldownMs / 1000)}s (${reason}); serving from Supabase`
      );
    }
  };

  const canAttempt = (): boolean => {
    rollMonth();

    if (commandsThisMonth >= monthlyBudget) {
      if (!budgetExhausted) {
        budgetExhausted = true;
        openBreaker(Math.max(1, nextMonthStart(now()) - now()), 'budget');
      }
      return false;
    }

    if (breakerState === 'open') {
      if (now() < openUntil) return false;

      breakerState = 'half_open';
      probeInFlight = false;
    }

    if (breakerState === 'half_open') {
      if (probeInFlight) return false;

      probeInFlight = true;
    }

    return true;
  };

  const markSuccess = (): void => {
    if (breakerState !== 'closed') {
      log.info('[cache] circuit closed after successful probe');
    }

    breakerState = 'closed';
    consecutiveFailures = 0;
    openUntil = 0;
    openReason = null;
    probeInFlight = false;
  };

  const markFailure = (error: unknown): void => {
    probeInFlight = false;

    if (error instanceof TimeoutError) {
      counters.timeouts += 1;
    }

    if (isQuotaError(error)) {
      counters.quotaErrors += 1;
      openBreaker(QUOTA_COOLDOWN_MS, 'quota');
      return;
    }

    counters.transportFailures += 1;
    consecutiveFailures += 1;

    if (breakerState === 'half_open' || consecutiveFailures >= BREAKER_FAILURE_THRESHOLD) {
      openBreaker(BREAKER_COOLDOWN_MS, 'failures');
    }
  };

  const runCommand = async <T>(operation: () => PromiseLike<T>): Promise<CommandResult<T>> => {
    if (!transport || !canAttempt()) return { ok: false };

    commandsThisMonth += 1;
    counters.commands += 1;

    try {
      const value = await withTimeout(Promise.resolve(operation()), timeoutMs);
      markSuccess();
      return { ok: true, value };
    } catch (error) {
      markFailure(error);
      return { ok: false };
    }
  };

  const readL1 = <T>(key: string): T | null => {
    const entry = l1.get(key);
    if (!entry) return null;

    if (entry.expiresAt <= now()) {
      l1.delete(key);
      return null;
    }

    return entry.value as T;
  };

  const writeL1 = (key: string, value: unknown, ttlSeconds: number): void => {
    let size: number;

    try {
      size = Buffer.byteLength(JSON.stringify(value));
    } catch {
      return;
    }

    if (size > MAX_L1_VALUE_BYTES) return;

    if (l1.size >= MAX_L1_ENTRIES && !l1.has(key)) {
      const oldest = l1.keys().next().value;
      if (oldest !== undefined) l1.delete(oldest);
    }

    l1.set(key, {
      value,
      expiresAt: now() + Math.min(normalizeTtl(ttlSeconds) * 1000, L1_MAX_TTL_MS),
    });
  };

  const remember = (domain: string, key: string): void => {
    const keys = registry.get(domain) ?? new Set<string>();

    if (!registry.has(domain)) registry.set(domain, keys);
    keys.delete(key);
    keys.add(key);

    while (keys.size > MAX_REGISTRY_KEYS) {
      const oldest = keys.values().next().value;
      if (oldest === undefined) break;
      keys.delete(oldest);
    }
  };

  const removeKeys = async (keys: string[]): Promise<void> => {
    if (!transport || keys.length === 0) return;

    for (let index = 0; index < keys.length; index += DELETE_CHUNK_SIZE) {
      const chunk = keys.slice(index, index + DELETE_CHUNK_SIZE);
      const result = await runCommand(() => transport.del(...chunk));
      if (result.ok) counters.deletes += chunk.length;
    }
  };

  const getJson = async <T>(
    domain: string,
    id: string,
    ttlSeconds: number
  ): Promise<CacheLookup<T>> => {
    if (!transport) {
      counters.misses += 1;
      return { hit: false, value: null, source: 'disabled' };
    }

    const key = keyFor(domain, id);
    const memory = readL1<T>(key);

    if (memory !== null) {
      counters.hits += 1;
      counters.l1Hits += 1;
      return { hit: true, value: memory, source: 'l1' };
    }

    const result = await runCommand(() => transport.get(key));

    if (!result.ok || typeof result.value !== 'string') {
      counters.misses += 1;
      return { hit: false, value: null, source: 'miss' };
    }

    try {
      const parsed = JSON.parse(result.value) as T;

      // Null is never written by this wrapper; treat an external null as a miss.
      if (parsed === null || parsed === undefined) {
        counters.misses += 1;
        await removeKeys([key]);
        return { hit: false, value: null, source: 'miss' };
      }

      writeL1(key, parsed, ttlSeconds);
      counters.hits += 1;
      return { hit: true, value: parsed, source: 'redis' };
    } catch {
      counters.misses += 1;
      await removeKeys([key]);
      return { hit: false, value: null, source: 'miss' };
    }
  };

  const setJson = async (
    domain: string,
    id: string,
    value: unknown,
    ttlSeconds: number
  ): Promise<void> => {
    // Disabled means fully Supabase-only: no L1, no key registry, no command.
    if (!transport) return;
    if (value === null || value === undefined) return;

    let serialized: string;

    try {
      const encoded = JSON.stringify(value);
      if (encoded === undefined) return;
      serialized = encoded;
    } catch {
      return;
    }

    if (Buffer.byteLength(serialized) > MAX_VALUE_BYTES) {
      counters.skippedOversize += 1;
      return;
    }

    const key = keyFor(domain, id);
    writeL1(key, value, ttlSeconds);
    remember(domain, key);

    const ttl = normalizeTtl(ttlSeconds);
    const result = await runCommand(() => transport.set(key, serialized, { ex: ttl }));
    if (result.ok) counters.sets += 1;
  };

  const readThrough = async <T>(
    domain: string,
    id: string,
    ttlSeconds: number,
    load: () => Promise<T>
  ): Promise<T> => {
    // Disabled is a true no-op: no L1, no single-flight map, just the source.
    if (!transport) return load();

    const key = keyFor(domain, id);
    const existing = inflight.get(key);

    if (existing) return existing as Promise<T>;

    const promise = (async () => {
      const cached = await getJson<T>(domain, id, ttlSeconds);
      if (cached.hit) return cached.value as T;

      const value = await load();
      void setJson(domain, id, value, ttlSeconds).catch(() => undefined);
      return value;
    })();

    inflight.set(key, promise);

    try {
      return await promise;
    } finally {
      if (inflight.get(key) === promise) inflight.delete(key);
    }
  };

  const deleteEntry = async (domain: string, id: string): Promise<void> => {
    const key = keyFor(domain, id);
    l1.delete(key);
    registry.get(domain)?.delete(key);
    await removeKeys([key]);
  };

  const invalidateDomain = async (domain: string): Promise<void> => {
    const keyPrefix = `${prefix}${domain}:`;
    const keys = new Set(registry.get(domain) ?? []);

    for (const key of l1.keys()) {
      if (key.startsWith(keyPrefix)) keys.add(key);
    }

    registry.delete(domain);

    for (const key of keys) l1.delete(key);

    counters.invalidations += 1;
    await removeKeys([...keys]);
  };

  const consumeRateLimit = async (
    scope: string,
    identity: string,
    windowMs: number,
    max: number
  ): Promise<RateLimitDecision> => {
    const unavailable: RateLimitDecision = {
      available: false,
      allowed: true,
      count: 0,
      retryAfterSec: 0,
    };

    if (!transport) return unavailable;

    const safeScope = scope.replace(/[^a-zA-Z0-9:_-]/g, '');
    const key = `${prefix}rl:${safeScope}:${digest(identity)}`;
    const ttlMs =
      Number.isFinite(windowMs) && windowMs > 0 ? Math.max(1000, Math.floor(windowMs)) : 60_000;
    const result = await runCommand(() =>
      transport.eval(RATE_LIMIT_SCRIPT, [key], [ttlMs])
    );

    if (!result.ok) return unavailable;

    const count = Number(result.value);
    if (!Number.isFinite(count)) return unavailable;

    return {
      available: true,
      allowed: count <= max,
      count,
      retryAfterSec: Math.ceil(ttlMs / 1000),
    };
  };

  const stats = (): CacheStats => {
    rollMonth();

    return {
      configured: enabled,
      prefix,
      breakerState,
      breakerOpens,
      openReason,
      cooldownMs: breakerState === 'open' ? Math.max(0, openUntil - now()) : 0,
      l1Entries: l1.size,
      monthly: {
        month: currentMonth,
        commands: commandsThisMonth,
        budget: monthlyBudget,
        exhausted: budgetExhausted,
      },
      counters: { ...counters },
    };
  };

  const reset = (): void => {
    l1.clear();
    inflight.clear();
    registry.clear();
    Object.keys(counters).forEach((key) => {
      const typed = counters as Record<string, number>;
      typed[key] = 0;
    });

    breakerState = 'closed';
    consecutiveFailures = 0;
    breakerOpens = 0;
    openUntil = 0;
    openReason = null;
    probeInFlight = false;
    currentMonth = monthKey(now());
    commandsThisMonth = 0;
    budgetExhausted = false;
  };

  return {
    enabled,
    prefix,
    getJson,
    setJson,
    readThrough,
    deleteEntry,
    invalidateDomain,
    consumeRateLimit,
    stats,
    reset,
  };
};

export const cache = createCacheLayer({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
  nodeEnv: process.env.NODE_ENV,
  logStartup: true,
});
