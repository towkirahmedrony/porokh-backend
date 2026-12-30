import type { PublishOutcome } from './r2.publisher';

/**
 * The publish queue, drained one small batch at a time.
 *
 * Rows are written by the database triggers (see the cache_publish_queue
 * migration): one row per paper that changed. Here each claimed paper is
 * published or removed, and only a success deletes its row. The delete is
 * conditional on `changed_at`, the version that was claimed — a change that
 * lands while the batch runs keeps the row alive for the next minute instead of
 * being swallowed.
 *
 * Failures keep the row with `attempts` + 1 and the real reason, so the next
 * tick retries it.
 */

export interface PublishQueueRow {
  paper_id: string;
  changed_at: string;
  attempts: number;
}

export interface PublishQueueStore {
  /** Oldest rows first; the batch is deliberately small. */
  claim(limit: number): Promise<PublishQueueRow[]>;
  /** Deletes only when the claimed version is still the one on the row. */
  remove(paperId: string, changedAt: string): Promise<void>;
  /** Keeps the row for a retry, with the reason it failed. */
  fail(row: PublishQueueRow, reason: string): Promise<void>;
}

export type PublishBatch = (
  paperIds: string[]
) => Promise<Array<{ paperId: string; outcome: PublishOutcome }>>;

export interface DrainReport {
  claimed: number;
  published: number;
  removed: number;
  failed: number;
  skipped: number;
}

/** Papers per tick. A minute of edits should not be published twice over. */
export const DRAIN_BATCH_SIZE = 10;

const EMPTY_REPORT: DrainReport = {
  claimed: 0,
  published: 0,
  removed: 0,
  failed: 0,
  skipped: 0,
};

export const drainPublishQueue = async (
  store: PublishQueueStore,
  publish: PublishBatch,
  limit: number = DRAIN_BATCH_SIZE
): Promise<DrainReport> => {
  const rows = await store.claim(limit);
  if (rows.length === 0) return { ...EMPTY_REPORT };

  const report: DrainReport = { ...EMPTY_REPORT, claimed: rows.length };
  const results = await publish(rows.map((row) => row.paper_id));
  const outcomeByPaper = new Map(results.map((entry) => [entry.paperId, entry.outcome]));

  for (const row of rows) {
    const outcome = outcomeByPaper.get(row.paper_id);

    if (!outcome) {
      // The batch did not report this paper at all: leave it queued.
      report.skipped += 1;
      continue;
    }

    if (outcome.status === 'failed') {
      await store.fail(row, outcome.reason ?? 'publish_failed');
      report.failed += 1;
      continue;
    }

    if (outcome.status === 'cached-disabled') {
      // Publishing is switched off (no Worker URL/token). Keep the row: the
      // queue has to still be there when the Worker comes back.
      report.skipped += 1;
      continue;
    }

    await store.remove(row.paper_id, row.changed_at);

    if (outcome.status === 'published') report.published += 1;
    else if (outcome.status === 'removed') report.removed += 1;
    else report.skipped += 1;
  }

  return report;
};

/**
 * The real store: the service-role Supabase client.
 *
 * Imported on demand so this module (and its tests) can be loaded without a
 * Supabase environment, which `config/supabase` exits the process for.
 */
const resolveClient = async () => (await import('../../config/supabase')).supabase;

export const supabasePublishQueueStore: PublishQueueStore = {
  async claim(limit: number): Promise<PublishQueueRow[]> {
    const client = await resolveClient();
    const { data, error } = await client
      .from('cache_publish_queue')
      .select('paper_id, changed_at, attempts')
      .order('changed_at', { ascending: true })
      .limit(limit);

    if (error) throw new Error(error.message);
    return (data ?? []) as PublishQueueRow[];
  },

  async remove(paperId: string, changedAt: string): Promise<void> {
    const client = await resolveClient();
    // `changed_at` is the claim version: a write that landed meanwhile bumps it
    // and this delete matches nothing, so that change is published next tick.
    const { error } = await client
      .from('cache_publish_queue')
      .delete()
      .eq('paper_id', paperId)
      .eq('changed_at', changedAt);

    if (error) throw new Error(error.message);
  },

  async fail(row: PublishQueueRow, reason: string): Promise<void> {
    const client = await resolveClient();
    await client
      .from('cache_publish_queue')
      .update({
        attempts: row.attempts + 1,
        last_error: reason.slice(0, 500),
      })
      .eq('paper_id', row.paper_id)
      .eq('changed_at', row.changed_at);
  },
};

/**
 * Drops queue rows a full resync has already covered.
 *
 * Only called after a resync that failed on nothing: a failure there has to
 * stay queued so the next tick retries it.
 */
export const clearQueueCoveredBy = async (syncedAt: string): Promise<void> => {
  const client = await resolveClient();
  const { error } = await client
    .from('cache_publish_queue')
    .delete()
    .lte('changed_at', syncedAt);

  if (error) {
    // Best effort: the next drain simply publishes them again.
    console.warn('[content-cache] queue cleanup failed', { message: error.message });
  }
};
