# Optional Upstash Redis layer — implementation report

Branch: `feat/upstash-cache` (not pushed).
Design: [`UPSTASH_CACHE.md`](UPSTASH_CACHE.md).

## 1. What the audit found

`package.json` declared `redis@^4.6.13`, but nothing imported it:

- `src/server.ts` had a commented `connectRedis` import and call.
- `src/config/redis.ts` did not exist.
- Two comments mentioned Redis; neither executed a command.

The dead package is removed and replaced with `@upstash/redis@^1.41.1`.

## 2. What changed

- `src/lib/cache/cache.ts`: the only module that imports the Redis SDK. It
  provides JSON get/set, read-through with single-flight, a 100-entry L1 LRU,
  TTL enforcement, a 100 KB value cap, environment and version key prefixes,
  a circuit breaker, quota detection, a monthly command
  counter/budget, and a hashed fixed-window rate-limit counter.
- `src/middlewares/rateLimit.ts`: keeps the existing local bucket, optionally
  adds a shared Redis counter, and falls back to the local decision on any
  Redis problem.
- `src/features/system/system.routes.ts` + controller: admin-only
  `GET /api/v1/system/cache-stats` (snapshot only, no Redis command).
- Cached reads and invalidation in content, system, institution, admission
  student/admin, and exam admin services.
- Distributed limiting on auth, OTP, AI chat/explanation/extraction, exam
  start/submit, and admission practice start.
- `.env.example`, `README.md`, and the design document.

No schema, RPC, quota, payment, XP, coin, attempt, result, or leaderboard code
was changed.

## 3. Routes that use Redis

### Read-through cache

| Route / service | Key | TTL | Invalidated by |
| --- | --- | --- | --- |
| `GET /content/taxonomy/subjects` | `curriculum:subjects` | 300 s | curriculum manage |
| `GET /content/taxonomy/chapters` | `curriculum:chapters:{subjectId}` | 300 s | curriculum manage |
| `GET /content/taxonomy/topics` | `curriculum:topics:{chapterId}` | 300 s | curriculum manage |
| `GET /content/curriculum` | `curriculum:tree` | 300 s | curriculum manage |
| `GET /admissions/units/:id/content` | `admission-unit:{unitId}` | 120 s | unit edit/status/delete; paper publish/update/delete; generation create/regenerate |
| `GET /content/institutions/:id/admission-units` | `admission-units:{institutionId}` | 600 s | unit edit/status/delete |
| `GET /system/home-grids` | `public-content:home-grids` | 600 s | home-grid writes |
| `GET /system/configs`, `/configs/:key` | `public-content:configs`, `...:config:{key}` | 600 s | app-config writes / XP rules / global notice |
| `GET /system/theme-config` | `public-content:theme` | 600 s | app-config writes |
| `GET /content/questions` | `qbank:list:{filter hash}` | 60 s | question writes (best effort) |
| `GET /content/question-bank/analytics` | `qbank:analytics:{min}` | 60 s | question writes (best effort) |
| `GET /content/question-bank/scope-catalog` | `qbank:scope-catalog` | 300 s | admission unit writes |

Taxonomy rows are cached without `is_locked`; the per-user access check still
runs on every request and the same `applyLocking` function produces the
response. A premium user's lock state is never shared with a free user.

### Distributed rate limiting (1 EVAL per guarded request)

- `POST /auth/register`, `/auth/username-login`, `/auth/admin/login`,
  `/auth/login-failed-attempt`, `/auth/admin/verify-2fa`
- `POST /phone/otp/request`, `/phone/otp/verify`
- `POST /ai/chat`, `/ai/explanation`, `/ai/extract-questions`
- `POST /exams/user/attempts/start`, `/exams/user/attempts/practice`,
  `/exams/user/submit`, practice starts, retakes, group-battle creation
- `POST /admissions/units/:id/practice`

The local bucket is always consumed first. It remains the enforcement point
when Redis is absent, failing, slow, or over budget, so OTP and login never
fail fully open.

### Intentionally not cached / not distributed

- The admin question-bank listing is cached for 60 s. It contains question
  bodies/options/explanations, so the key is a hash of the filters (never a
  search string), the value is capped at 100 KB, and the response is shared
  only among staff holding `QUESTIONS_REVIEW`. No student-private data is in it.
- Exam attempts, answers, submission, results, `consume_quota`, payments,
  premium grants, XP, coins, leaderboards, notifications, audit logs.
- Answer autosave, question reads, practice answers, group chat, bookmarks,
  notifications, support, profile and admin reads keep the local limiter only.
  Sending every autosave to Redis would burn the free quota during live exams
  while the local ceiling already protects the instance.
- `/health`, `/health/live`, `/health/ready` remain dependency-truthful and
  never call Redis.
- `/system/version-status` already has a 30 s in-process cache around two
  external fetches.

### Leaderboard

Left on Supabase. The league read is a single indexed range query with
`LIMIT 50`; the squad read is two small queries. There is no measured latency
problem to solve, and a sorted set would create a second write path and a
reconciliation risk with XP updates. Revisit a Redis sorted set only if the
DB load or p95 is measured to be a problem and writes can be dual-written with
a reconciliation job.

## 4. Redis commands per request

| Path | L1 hit | Redis hit | Cold miss |
| --- | --- | --- | --- |
| Taxonomy / curriculum | 0 | 1 GET | 1 GET + 1 SET |
| Admission unit content | 0 | 1 GET | 1 GET + 1 SET |
| Admission unit list | 0 | 1 GET | 1 GET + 1 SET |
| Public home grids/configs/theme | 0 | 1 GET | 1 GET + 1 SET |
| Question-bank analytics/scope | 0 | 1 GET | 1 GET + 1 SET |
| Distributed limiter | n/a | 1 EVAL | 1 EVAL |

L1 TTL is capped at 60 s, so hot keys on one Render instance usually cost no
Redis command at all. A cold key costs two commands; a warm cross-instance key
costs one.

## 5. Rough monthly estimate

Assumptions: 30 days; one guarded login per active user per day; 0.1 OTP
request; 0.5 exam start/submit; 0.2 AI chat/explanation; cache keys are mostly
L1 hits and each hot key is fetched about once per minute per active path.

| Daily active users | Auth/OTP EVALs | Exam EVALs | AI EVALs | Cache | Rough total |
| --- | --- | --- | --- | --- | --- |
| 500 | ~16.5K | ~7.5K | ~3K | ~5K | **~32K/month** |
| 2,000 | ~66K | ~30K | ~12K | ~15K | **~125K/month** |
| 10,000 | ~330K | ~150K | ~60K | ~50K | **~590K/month → clipped at 450K** |

At 10K DAU the quota cannot cover every distributed check. That is expected:
the in-process soft budget stops Redis at 450K commands for the UTC month, and
every guarded route continues on its local limiter. Quota exhaustion is also
detected explicitly and opens a 15-minute breaker. The hard 500K limit is never
approached by this process alone.

## 6. Dependency audit

- `@upstash/redis@1.41.1`: official Upstash REST client, actively maintained,
  one runtime dependency (`uncrypto`).
- `npm audit` reports 29 vulnerabilities in the existing dependency tree;
  none are attributed to `@upstash/redis` or `uncrypto`.
- `redis@4.6.13` was removed.

## 7. Tests and evidence

Run on this host:

- `tsc` production build: exit 0.
- New cache/breaker/limiter specs: **22/22 pass**.
- Full spec suite compiled with `tsc` and run with `node --test`: **408 pass,
  44 fail at module load**. The 44 are harness-only failures: 32 specs use
  top-level `await` and are re-parsed as ESM (`exports is not defined`), 12
  stub modules by source-relative path that does not exist in the compiled
  tree. There were no assertion failures. The repository's normal runner
  (`tsx`) cannot start here because the Android ARM64 esbuild binary fails to
  link (`dlsym`), unrelated to this change.
- No Upstash variables, real server: `/health` → 200,
  `{"success":true,"message":"ParaPoth API is running perfectly!"}`, exactly
  one `[cache] Upstash not configured; running Supabase-only` line.
- Wrong URL (`https://127.0.0.1:9`), real server: `/health` → 200, exactly one
  enabled line, no startup failure.
- Local Upstash REST stub, real SDK: two reads of one key → one loader call,
  one GET, one SET, second read served from L1; three EVALs counted 1/2/3 and
  the third was rejected; stub saw 6 commands total.
- Wrong URL through the real wrapper: six reads returned the loader value;
  after five transport failures the breaker was `open` with a 60 s cooldown and
  the sixth request made no Redis call. No exception escaped.
- Local benchmark, simulated 25 ms Supabase query:
  `26.75 ms` loader-only, `0.026 ms` L1 hit, `6.17 ms` simulated Redis hit
  (5 ms transport).

Not verified here: real Upstash and real Supabase credentials were not
available. The user should repeat the valid-credential smoke test against the
deployed instance and read `/api/v1/system/cache-stats` before/after a cached
route to confirm hit and command counts.

## 8. Render environment variables

Add these only when enabling the layer:

```
UPSTASH_REDIS_REST_URL=https://<your-endpoint>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<server-only token>
```

Do not commit the values. `.env.example` contains names only.

## 9. Rollback

Delete both environment variables and redeploy/restart. The client is not
constructed, the cache is disabled, no L1 is used, the limiter is local-only,
and the startup line says `[cache] Upstash not configured; running
Supabase-only`. No code change, migration, or data cleanup is needed. Keys
expire on their own TTL.

## 10. EGM / goldfish review outcome

The requested EGM workflow calls for fresh isolated subagents for the design
review and the final diff review. **This environment has no subagent tool, so
isolated fresh subagents were not available. No goldfish review was performed
and none is claimed.**

A same-session adversarial review was performed instead and is explicitly not
a goldfish review. It found and fixed:

- `INCR` + `PEXPIRE` was not atomic; replaced with one Lua `EVAL` so a counter
  can never exist without a TTL.
- A malformed REST URL could throw during client construction; construction is
  now wrapped and disables the layer.
- A quota error should not wait for five failures; it now opens a 15-minute
  breaker immediately.
- The monthly budget needed a hard stop, not just a counter; it now pauses
  Redis until the next UTC month.
- L1 needed a shorter TTL than Redis to bound cross-instance staleness; it is
  capped at 60 s.
- **Disabled mode was writing L1 before checking for a transport**, so a second
  read could bypass Supabase. Fixed: disabled is now a true no-op, with a test.
- The theme controller mutated the cached theme while applying a scheduled
  override; it now clones before mutating.
- TTL inputs are normalised so a bad call cannot create a key without an
  expiry.
- The admin question-bank listing was initially excluded over answer content;
  after re-checking the brief it is cached for 60 s with a filter hash, a
  100 KB cap, and staff-only access. Analytics counts are cached separately.
- Exam paper publish/update/delete and generation create/regenerate paths now
  invalidate the admission unit content, not just unit edits.

## 11. Limitations

- In-process counters reset on deploy/restart and are per instance. The quota
  detector is the second line of defence; Upstash remains authoritative.
- Cross-instance invalidation is TTL-bound (120 s for unit content, 300 s for
  taxonomy, 600 s for public config). Render free runs one instance today.
- The cache stores shared reference data only; no user-private rows, tokens,
  OTP codes, or secrets.
