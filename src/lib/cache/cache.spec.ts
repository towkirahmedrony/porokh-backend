import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCacheLayer,
  type CacheLayer,
  type RedisTransport,
} from './cache';

/**
 * In-memory stand-in for the Upstash REST transport. It records every command
 * so the tests can assert both behaviour and command count.
 */
class FakeTransport implements RedisTransport {
  readonly store = new Map<string, string>();
  readonly keysSeen: string[] = [];
  error: Error | null = null;
  getDelay: Promise<void> | null = null;
  getCalls = 0;
  setCalls = 0;
  delCalls = 0;
  evalCalls = 0;
  lastSetOptions: { ex: number } | null = null;
  lastEvalArgs: Array<string | number> = [];

  private failIfNeeded(): void {
    if (this.error) throw this.error;
  }

  async get(key: string): Promise<unknown> {
    this.getCalls += 1;
    this.keysSeen.push(key);
    if (this.getDelay) await this.getDelay;
    this.failIfNeeded();
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string, options: { ex: number }): Promise<unknown> {
    this.setCalls += 1;
    this.lastSetOptions = options;
    this.keysSeen.push(key);
    this.failIfNeeded();
    this.store.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]): Promise<unknown> {
    this.delCalls += 1;
    this.keysSeen.push(...keys);
    this.failIfNeeded();
    for (const key of keys) this.store.delete(key);
    return keys.length;
  }

  async eval(_script: string, keys: string[], args: Array<string | number>): Promise<unknown> {
    this.evalCalls += 1;
    this.lastEvalArgs = args;
    this.keysSeen.push(...keys);
    this.failIfNeeded();
    const key = keys[0];
    const next = Number(this.store.get(key) ?? 0) + 1;
    this.store.set(key, String(next));
    return next;
  }
}

const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const makeLayer = (transport?: FakeTransport, overrides: Partial<Parameters<typeof createCacheLayer>[0]> = {}): CacheLayer =>
  createCacheLayer({
    transport,
    nodeEnv: 'test',
    timeoutMs: 40,
    logger: silentLogger,
    logStartup: false,
    ...overrides,
  });

test('missing configuration is a no-op that still loads from the source', async () => {
  const layer = makeLayer();
  let loads = 0;

  const value = await layer.readThrough('demo', 'missing', 60, async () => {
    loads += 1;
    return { ok: true };
  });
  await layer.readThrough('demo', 'missing', 60, async () => {
    loads += 1;
    return { ok: true };
  });

  assert.deepEqual(value, { ok: true });
  assert.equal(loads, 2, 'disabled must not serve from L1');
  assert.equal(layer.enabled, false);
  assert.equal(layer.stats().configured, false);
  assert.equal(layer.stats().l1Entries, 0);
});

test('a network error returns a miss and never throws to the caller', async () => {
  const transport = new FakeTransport();
  transport.error = new Error('getaddrinfo ENOTFOUND invalid-upstash.example');
  const layer = makeLayer(transport);

  const value = await layer.readThrough('demo', 'network', 60, async () => 'from-supabase');

  assert.equal(value, 'from-supabase');
  assert.equal(layer.stats().counters.transportFailures, 1);
  assert.doesNotThrow(() => layer.stats());
});

test('a transport that never settles is cut off by the wrapper timeout', async () => {
  const transport = new FakeTransport();
  // The transport hangs until the test releases it in `finally`. Releasing it
  // after the assertions keeps the timeout real while leaving no dangling
  // promise for the test runner to track into the next test.
  let releaseTransport!: () => void;
  transport.getDelay = new Promise<void>((resolve) => {
    releaseTransport = resolve;
  });
  const layer = makeLayer(transport, { timeoutMs: 20 });

  try {
    const started = Date.now();
    const value = await layer.readThrough('demo', 'timeout', 60, async () => 'fallback');
    const elapsed = Date.now() - started;

    assert.equal(value, 'fallback');
    assert.ok(elapsed < 500, `request took ${elapsed}ms`);
    assert.equal(layer.stats().counters.timeouts, 1);
  } finally {
    releaseTransport();
  }
});

test('quota exhaustion opens a long breaker and stops further commands', async () => {
  const transport = new FakeTransport();
  transport.error = new Error('ERR max requests limit exceeded. Limit: 500000');
  const layer = makeLayer(transport);

  await layer.readThrough('demo', 'quota', 60, async () => 'from-supabase');

  const stats = layer.stats();
  assert.equal(stats.breakerState, 'open');
  assert.ok(stats.cooldownMs > 14 * 60_000, `cooldown was ${stats.cooldownMs}`);
  assert.equal(stats.counters.quotaErrors, 1);

  transport.error = null;
  await layer.getJson('demo', 'quota', 60);
  assert.equal(transport.getCalls, 1, 'an open breaker must not call the transport');
});

test('the breaker opens after five failures and closes after a successful probe', async () => {
  const transport = new FakeTransport();
  transport.error = new Error('socket hang up');
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const layer = makeLayer(transport, { now: () => now });

  for (let index = 0; index < 5; index += 1) {
    await layer.getJson('demo', 'breaker', 60);
  }

  assert.equal(layer.stats().breakerState, 'open');
  assert.equal(transport.getCalls, 5);

  await layer.getJson('demo', 'breaker', 60);
  assert.equal(transport.getCalls, 5, 'open breaker short-circuits');

  now += 61_000;
  transport.error = null;
  transport.store.set('porokh:test:v1:demo:breaker', JSON.stringify({ recovered: true }));

  const probe = await layer.getJson<{ recovered: boolean }>('demo', 'breaker', 60);
  assert.equal(probe.hit, true);
  assert.deepEqual(probe.value, { recovered: true });
  assert.equal(layer.stats().breakerState, 'closed');
});

test('malformed JSON is a miss and the bad key is removed best-effort', async () => {
  const transport = new FakeTransport();
  transport.store.set('porokh:test:v1:demo:bad', '{not-json');
  const layer = makeLayer(transport);

  const result = await layer.getJson('demo', 'bad', 60);

  assert.equal(result.hit, false);
  assert.equal(result.value, null);
  assert.equal(transport.delCalls, 1);
  assert.equal(layer.stats().counters.transportFailures, 0);
});

test('every write carries a positive TTL and null is never written', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);

  await layer.setJson('demo', 'ttl', { a: 1 }, 120);
  assert.deepEqual(transport.lastSetOptions, { ex: 120 });

  const callsBeforeNull = transport.setCalls;
  await layer.setJson('demo', 'null', null, 60);
  assert.equal(transport.setCalls, callsBeforeNull);

  await layer.consumeRateLimit('login', 'user-ttl', 60_000, 5);
  assert.ok(Number(transport.lastEvalArgs[0]) > 0, 'the limiter must pass a TTL');
});

test('values over 100 KB are returned to the loader path but never written', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);
  const huge = 'x'.repeat(110 * 1024);

  await layer.setJson('demo', 'huge', huge, 60);

  assert.equal(transport.setCalls, 0);
  assert.equal(layer.stats().counters.skippedOversize, 1);
});

test('L1 serves a repeat read without another Redis command and expires', async () => {
  const transport = new FakeTransport();
  transport.store.set('porokh:test:v1:demo:l1', JSON.stringify({ n: 1 }));
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const layer = makeLayer(transport, { now: () => now });

  const first = await layer.getJson('demo', 'l1', 300);
  const second = await layer.getJson('demo', 'l1', 300);

  assert.equal(first.hit, true);
  assert.equal(first.source, 'redis');
  assert.equal(second.hit, true);
  assert.equal(second.source, 'l1');
  assert.equal(transport.getCalls, 1);

  now += 61_000;
  await layer.getJson('demo', 'l1', 300);
  assert.equal(transport.getCalls, 2, 'L1 TTL is capped at 60 seconds');
});

test('read-through returns identical values when Redis is healthy, disabled, or failing', async () => {
  const healthyTransport = new FakeTransport();
  const healthy = makeLayer(healthyTransport);
  const disabled = makeLayer();
  const failingTransport = new FakeTransport();
  failingTransport.error = new Error('ECONNREFUSED');
  const failing = makeLayer(failingTransport);

  const load = async () => ({ items: ['a', 'b'], total: 2 });

  const fromHealthy = await healthy.readThrough('demo', 'identical', 60, load);
  const fromDisabled = await disabled.readThrough('demo', 'identical', 60, load);
  const fromFailing = await failing.readThrough('demo', 'identical', 60, load);

  assert.deepEqual(fromHealthy, fromDisabled);
  assert.deepEqual(fromHealthy, fromFailing);
});

test('admin invalidation clears L1 and deletes every registered key in one command', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);

  await layer.setJson('curriculum', 'subjects', [{ id: 's1' }], 300);
  await layer.setJson('curriculum', 'tree', [{ id: 's1' }], 300);
  transport.getCalls = 0;

  await layer.invalidateDomain('curriculum');

  assert.equal(transport.delCalls, 1);
  assert.deepEqual(
    transport.keysSeen.slice(-2).sort(),
    ['porokh:test:v1:curriculum:subjects', 'porokh:test:v1:curriculum:tree'].sort()
  );

  await layer.getJson('curriculum', 'subjects', 300);
  assert.equal(transport.getCalls, 1, 'L1 was cleared');
});

test('concurrent misses share one Redis read and one loader call', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);
  let loads = 0;

  const load = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { value: 42 };
  };

  const [a, b] = await Promise.all([
    layer.readThrough('demo', 'single-flight', 60, load),
    layer.readThrough('demo', 'single-flight', 60, load),
  ]);

  assert.deepEqual(a, { value: 42 });
  assert.deepEqual(b, { value: 42 });
  assert.equal(loads, 1);
  assert.equal(transport.getCalls, 1);
});

test('the shared limiter counts commands and rejects above the maximum', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);

  for (let index = 1; index <= 3; index += 1) {
    const decision = await layer.consumeRateLimit('login', 'user-1', 60_000, 3);
    assert.equal(decision.available, true);
    assert.equal(decision.allowed, index <= 3);
    assert.equal(decision.count, index);
  }

  const blocked = await layer.consumeRateLimit('login', 'user-1', 60_000, 3);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.count, 4);
});

test('the shared limiter hashes identifiers and degrades to unavailable on errors', async () => {
  const transport = new FakeTransport();
  const layer = makeLayer(transport);

  await layer.consumeRateLimit('login', 'student@example.com', 60_000, 5);

  assert.ok(
    transport.keysSeen.every((key) => !key.includes('student@example.com')),
    'raw identity leaked into a Redis key'
  );
  assert.ok(transport.keysSeen.some((key) => key.startsWith('porokh:test:v1:rl:login:')));

  transport.error = new Error('ETIMEDOUT');
  const decision = await layer.consumeRateLimit('login', 'student@example.com', 60_000, 5);

  assert.equal(decision.available, false);
  assert.equal(decision.allowed, true);
});

test('the monthly command budget stops Redis and resets in a new month', async () => {
  const transport = new FakeTransport();
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const layer = makeLayer(transport, { now: () => now, monthlyBudget: 2 });

  await layer.getJson('demo', 'budget-a', 60);
  await layer.getJson('demo', 'budget-b', 60);
  assert.equal(transport.getCalls, 2);

  await layer.getJson('demo', 'budget-c', 60);
  assert.equal(transport.getCalls, 2, 'budget exhaustion short-circuits');
  assert.equal(layer.stats().monthly.exhausted, true);

  now = Date.UTC(2027, 0, 2, 12, 0, 0);
  await layer.getJson('demo', 'budget-d', 60);
  assert.equal(transport.getCalls, 3, 'a new UTC month restores Redis');
  assert.equal(layer.stats().monthly.exhausted, false);
});
