import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DRAIN_BATCH_SIZE,
  drainPublishQueue,
  type PublishQueueRow,
  type PublishQueueStore,
} from './r2.queue';
import type { PublishOutcome } from './r2.publisher';

/**
 * The queue drain rules.
 *
 * A row leaves the queue only when its paper was published or removed, and only
 * when the version it was claimed at is still the one on the row. A failure
 * keeps the row for the next tick with the real reason.
 */

class FakeStore implements PublishQueueStore {
  rows = new Map<string, PublishQueueRow>();
  removed: Array<{ paperId: string; changedAt: string }> = [];
  failures: Array<{ paperId: string; reason: string; attempts: number }> = [];
  lastLimit = 0;

  constructor(rows: PublishQueueRow[]) {
    for (const row of rows) this.rows.set(row.paper_id, { ...row });
  }

  async claim(limit: number): Promise<PublishQueueRow[]> {
    this.lastLimit = limit;
    return Array.from(this.rows.values())
      .sort((a, b) => a.changed_at.localeCompare(b.changed_at))
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async remove(paperId: string, changedAt: string): Promise<void> {
    this.removed.push({ paperId, changedAt });
    // What the database does: the delete only matches the claimed version.
    const row = this.rows.get(paperId);
    if (row && row.changed_at === changedAt) this.rows.delete(paperId);
  }

  async fail(row: PublishQueueRow, reason: string): Promise<void> {
    this.failures.push({ paperId: row.paper_id, reason, attempts: row.attempts + 1 });
    const current = this.rows.get(row.paper_id);
    if (current && current.changed_at === row.changed_at) {
      current.attempts += 1;
      current.last_error = reason;
    }
  }
}

const row = (paperId: string, overrides: Partial<PublishQueueRow> = {}): PublishQueueRow => ({
  paper_id: paperId,
  changed_at: '2026-12-30T10:00:00.000Z',
  attempts: 0,
  ...overrides,
});

const batch = (outcomes: Record<string, PublishOutcome>) => async (paperIds: string[]) =>
  paperIds.map((paperId) => ({
    paperId,
    outcome: outcomes[paperId] ?? { status: 'published', paperId },
  }));

test('a published paper leaves the queue with the version it was claimed at', async () => {
  const store = new FakeStore([row('p1')]);

  const report = await drainPublishQueue(store, batch({ p1: { status: 'published', paperId: 'p1', revision: 'r1' } }));

  assert.deepEqual(report, { claimed: 1, published: 1, removed: 0, failed: 0, skipped: 0 });
  assert.deepEqual(store.removed, [{ paperId: 'p1', changedAt: '2026-12-30T10:00:00.000Z' }]);
  assert.equal(store.rows.size, 0);
});

test('a paper that is no longer eligible is removed from the cache and the queue', async () => {
  const store = new FakeStore([row('p1')]);

  const report = await drainPublishQueue(store, batch({ p1: { status: 'removed', paperId: 'p1' } }));

  assert.equal(report.removed, 1);
  assert.equal(store.rows.size, 0);
});

test('a change that lands while publishing keeps the row', async () => {
  const store = new FakeStore([row('p1')]);

  const publish = async (paperIds: string[]) => {
    // The paper is edited again mid-flight: the row's version moves on.
    store.rows.set('p1', { ...row('p1'), changed_at: '2026-12-30T10:00:30.000Z' });
    return batch({ p1: { status: 'published', paperId: 'p1', revision: 'r2' } })(paperIds);
  };

  await drainPublishQueue(store, publish);

  assert.equal(store.removed.length, 1, 'the delete was attempted');
  assert.equal(store.rows.size, 1, 'but the newer change survived');
  assert.equal(store.rows.get('p1')?.changed_at, '2026-12-30T10:00:30.000Z');
});

test('a failure keeps the row with its reason and an attempt', async () => {
  const store = new FakeStore([row('p1')]);

  const report = await drainPublishQueue(store, batch({ p1: { status: 'failed', paperId: 'p1', reason: 'http_502' } }));

  assert.equal(report.failed, 1);
  assert.equal(store.removed.length, 0, 'nothing is deleted on a failure');
  assert.deepEqual(store.failures, [{ paperId: 'p1', reason: 'http_502', attempts: 1 }]);
  assert.equal(store.rows.get('p1')?.attempts, 1);
  assert.equal(store.rows.get('p1')?.last_error, 'http_502');
});

test('with publishing switched off the queue is kept, not drained', async () => {
  const store = new FakeStore([row('p1')]);

  const report = await drainPublishQueue(store, batch({ p1: { status: 'cached-disabled', paperId: 'p1' } }));

  assert.equal(report.skipped, 1);
  assert.equal(store.removed.length, 0);
  assert.equal(store.rows.size, 1, 'the queue waits for the Worker to come back');
});

test('one tick claims a small batch, oldest first', async () => {
  const store = new FakeStore([
    row('p1', { changed_at: '2026-12-30T10:00:02.000Z' }),
    row('p2', { changed_at: '2026-12-30T10:00:00.000Z' }),
  ]);

  await drainPublishQueue(store, batch({}));

  assert.equal(store.lastLimit, DRAIN_BATCH_SIZE);
  assert.equal(store.removed[0].paperId, 'p2', 'oldest first');
});

test('an empty queue publishes nothing', async () => {
  const store = new FakeStore([]);
  let called = 0;

  const report = await drainPublishQueue(store, async () => {
    called += 1;
    return [];
  });

  assert.equal(called, 0);
  assert.equal(report.claimed, 0);
});
