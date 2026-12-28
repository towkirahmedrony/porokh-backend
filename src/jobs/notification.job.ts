import cron from 'node-cron';
import { runDispatchOnce } from '../features/notifications/notifications.dispatcher';

/**
 * Dispatch backstop.
 *
 * This timer only runs while the Render instance is awake, so it is NOT the
 * schedule of record: on the free plan the process sleeps. Delivery has to be
 * driven from outside the process — the scheduled pg_cron pg_net/planner jobs
 * documented in NOTIFICATIONS.md (applied out-of-band in the Supabase project,
 * not present in `supabase/migrations`) and/or the external cron-job.org call
 * to `POST /internal/notifications/dispatch` (authenticated with
 * `INTERNAL_CRON_SECRET`). Both are idempotent because claiming a row is a
 * compare-and-set on `push_attempts`.
 *
 * See docs/FREE_PLATFORM_TRANSITION.md § Notification scheduler for the manual
 * verification steps that cannot be done from the repositories.
 */
export const initNotificationCron = (): void => {
  console.log('⏳ Notification dispatcher backstop every 30s (external schedule of record; in-process timer is a backstop)');

  cron.schedule('*/30 * * * * *', () => {
    void runDispatchOnce()
      .then((summary) => {
        if (summary && (summary.sent > 0 || summary.failed > 0)) {
          console.log(
            `[dispatch] claimed=${summary.claimed} sent=${summary.sent} deferred=${summary.deferred} failed=${summary.failed}`
          );
        }
      })
      .catch((error) => {
        console.error('[dispatch] tick failed:', error instanceof Error ? error.message : error);
      });
  });
};
