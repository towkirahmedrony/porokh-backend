# Free platform transition — backend

Porokh now runs as a completely free platform: no Premium plans, no coins, no
marketplace and no payments. The commercial modules remain in the repository,
but they are dormant unless an operator sets `COMMERCIAL_ENABLED=true`.

## 1. The switch

`src/config/commercial.ts` exposes `isCommercialEnabled()` (read on every call
from `process.env.COMMERCIAL_ENABLED`, default **off** = free platform).

When the switch is **off**:

| Area | Behaviour |
|---|---|
| Access entitlement (`GET /api/v1/me/access`) | Returns a synthetic `premium: true, unlimited_all: true, tier: 'free'` payload (`FREE_ACCESS_STATE`) without reading quota tables. |
| Content locking (`features/content/content.service.ts`) | `getUserAccess` returns the free state and `is_locked` is always `false`. |
| Exam starts (`features/exams/exam.attempt.service.ts`) | `loadUserAccess` returns the free state; `consume_quota` is not called (returns `{ allowed: true }`). |
| Practice starts (`features/exams/exam.practice.service.ts`) | `consumePracticeQuota` is a no-op. |
| Premium grant notifications | `notifyPremiumGranted` is not called. |
| HTTP routes `/api/v1/finance`, `/api/v1/monetization`, `/api/v1/marketplace`, `/api/v1/coins`, `/api/v1/subscriptions`, `/api/v1/payments` | **Not mounted**. A 410 `COMMERCIAL_DISABLED` handler answers, so no request (including an authenticated admin one) can start a transaction. |

The dormant services (`features/finance`, `features/monetization`) are still
compiled and still covered by tests that set `COMMERCIAL_ENABLED=true` in their
own process, so they can be re-enabled without rebuilding.

## 2. Re-enabling the commercial modules

1. Set the backend env `COMMERCIAL_ENABLED=true`.
2. Set the frontend build env `VITE_COMMERCIAL_ENABLED=true`.
3. Re-enable pg_cron / notification jobs for the commercial events if they were
   paused (see §4).
4. Restore the admin navigation entries (see the admin repo docs).

No database schema change is required: the commercial tables were never dropped
and are untouched.

## 3. Database: data preservation

**No destructive database change was made or is required by the application
code.**

These tables/objects retain their data untouched and are no longer reachable
from the active purchase/coin/marketplace flows (the HTTP routes are unmounted):

- `subscription_plans`, `user_subscriptions`
- `payment_requests`, `payment_sms_logs`, `payment_methods`, `payment_parsers`
- `coin_transactions`, `coin_balances` (any existing balances)
- `marketplace_items`, `marketplace_purchases`
- `feature_quotas`, `usage_events`, `access_grants`
- `notifications` rows already written

Nothing in this change deletes or rewrites user history.

### 3.1 Production SQL that still needs an operator (not executed here)

Two database-side gates are not controlled by the application code. They are
additive/reversible and **should be reviewed before running**:

**(a) Unlock legacy premium practice RPCs.**

Some practice RPCs (`get_history_question_set`, `get_history_wrong_questions`,
…) call `public.get_user_access(p_user_id)` in Postgres, which is not defined
in this repository's migrations (it was applied out-of-band). The application
layer no longer emits premium gates, but those RPCs still read the stored
entitlement.

Creating one global premium grant — the same row the admin "grant premium to
all" action creates — makes them resolve as unlocked without rewriting any
function:

```sql
-- Safe, reversible. Revoke by setting revoked_at = now() on this row.
insert into public.access_grants (scope, user_id, grant_type, features, reason, starts_at)
select 'all', null, 'premium', null, 'Free platform: all features unlocked', now()
where not exists (
  select 1 from public.access_grants
  where scope = 'all' and grant_type = 'premium' and revoked_at is null
);
```

Run it in the Supabase SQL editor for project `hugqmqjxkxpnvyqedtrx`. If the
relevant practice modes are never used with premium content, this is optional;
with the application-layer bypass in place, exams and content browsing are
already unlocked for everyone.

**(b) Pause commercial notification planners.**

The pg_cron planners and triggers listed in `NOTIFICATIONS.md` were applied
out-of-band (migration versions `2026112317…`, not present as files in
`supabase/migrations/`). Two of them are commercial:

- `premium_expiring` (pg_cron planner)
- `premium_purchased` / `premium_granted` (triggers)
- `referral_bonus` (trigger on `coin_transactions`)

Inspect and unschedule only the commercial jobs (reversible — re-create from
`NOTIFICATIONS.md` if the modules are re-enabled):

```sql
-- Inspect first:
select jobid, jobname, schedule, command from cron.job;

-- Then, per row whose command touches premium_expiring, unschedule by id:
-- select cron.unschedule(<jobid>);
```

Do **not** drop the tables or their rows.

## 4. Notification scheduler — findings and status

What is in the repository:

- `src/jobs/notification.job.ts` — an in-process `node-cron` timer every 30 s.
  On the Render free plan the instance sleeps, so this timer is only a backstop.
- `POST /internal/notifications/dispatch` (+ `/api/v1/internal/...`) — an
  authenticated entry point (`x-internal-secret` / `x-cron-secret` /
  `Bearer`, constant-time comparison, rate limited 12/min). Verified in the
  audit: a bogus secret returns `401`.
- `NOTIFICATIONS.md` documents that the **schedule of record** is pg_cron
  planners applied through the Supabase tooling in project
  `hugqmqjxkxpnvyqedtrx` (migration versions `20261123170142`…`20261123174201`),
  which are **not present as files** in `supabase/migrations/`.

What cannot be verified from code or repositories:

- Whether those pg_cron jobs exist and are enabled right now in the production
  Supabase project.
- Whether cron-job.org is configured to call the dispatch endpoint every minute.
- Whether FCM service-account env vars (`FIREBASE_PROJECT_ID`,
  `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` or
  `FIREBASE_SERVICE_ACCOUNT_JSON`) are set on Render.

Manual verification required (dashboard access):

1. Supabase → Database → SQL: `select jobid, jobname, schedule, active from cron.job;`
   Confirm the notification planner jobs are present and `active = true`.
2. Confirm `INTERNAL_CRON_SECRET` (or `CRON_SECRET`) is set in Render and a
   cron-job.org job POSTs it to
   `https://porokhbd.onrender.com/internal/notifications/dispatch` every
   minute. Without one of these, delivery stops whenever Render sleeps.
3. Render → backend → Environment: confirm the Firebase service-account
   variables exist and `/health/ready` is green.

No new scheduler was introduced in this change. The comments in
`src/jobs/notification.job.ts` were corrected so they no longer state that
pg_cron is present in the repository.

## 5. Legacy backend deployment (deprecation plan)

`https://parapoth-backend.onrender.com/api/v1` is still live and serves
`versionName 1.0.5` (`versionCode 10005`) from the older Supabase project
`pbswsbfcmztmbcqnuqny`. It is **not** referenced by the current 1.0.6 app or
the admin panel (both point at `https://porokhbd.onrender.com`).

Signal to check before shutting it down (Supabase dashboard of the old project):

```sql
-- on pbswsbfcmztmbcqnuqny
select max(created_at) from public.exam_history;
select max(last_active_at) from public.user_devices;  -- if present
```

- Recent activity → old 1.0.5 installations are still in use. Force them onto
  the current build via the update policy (`min_native_version: 1.0.6`,
  `enforce_apk_update: true`), which is already enforced server-side by
  `requireSupportedNativeVersion` for clients that send `x-native-version`.
- No recent activity for >30 days → safe to put the old service to sleep
  (suspend on Render) and keep its Supabase project read-only as an archive.

Do not delete the old Supabase project: it holds the only copy of 1.0.5-era
user data. Archive it instead.

## 6. OTA revision consistency

The website's `version.json` reports `revision: 0` while the OTA pointer is
`r000318`. This is **harmless by design**: `scripts/build-identity.ts` returns
`0` when the build cannot resolve the commit count (shallow clone without
`POROKH_OTA_BUNDLE_REVISION`) and the client (`buildInfo.ts`,
`version.ts`) treats `0` as "unknown" and never suppresses an update because of
it. To make the website manifest carry the real revision, set
`POROKH_OTA_BUNDLE_REVISION` in the Cloudflare Pages build environment
(no code change required).

## 7. Offline sync error classification

`isTerminalSyncError` previously marked every 4xx as terminal, which included
expired sessions and rate limits. It is replaced by `classifySyncError`:

| Status | Retry? | Notes |
|---|---|---|
| 400 / 403 / 404 / 409 / 422 | terminal | payload can never succeed; UI shows "failed" but the record is kept |
| 401 | retry | access token expired; the API client prompts re-auth, then the queue retries |
| 408 / 425 | retry | transient |
| 429 | retry | respects `Retry-After` (seconds) when present |
| 5xx / transport / timeout | retry | bounded backoff (5 s → 6 h) |

Covered by `src/features/exam/offline/offlineExamService.test.ts`.
