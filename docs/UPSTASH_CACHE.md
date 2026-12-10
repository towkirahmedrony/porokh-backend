# Optional Upstash Redis layer — design

Status: proposed, implemented behind environment variables.
Owner: backend.
Source of truth: Supabase Postgres. Redis is a disposable read cache and a
best-effort distributed rate-limit counter. It is never authoritative.

## 1. Audit of the current dependency

`package.json` declared `redis@^4.6.13`, but no module imported it:

- `src/server.ts` had two commented lines referencing `./config/redis`.
- `src/config/redis.ts` did not exist.
- `src/features/dashboard/dashboard.cache.ts` and
  `src/middlewares/rateLimit.ts` only mentioned Redis in comments.

The dependency was dead. It is replaced by `@upstash/redis` and removed.

## 2. Why the REST client

`@upstash/redis` talks to the Upstash REST API over HTTPS. On Render's free
plan there is no persistent TCP connection to keep alive, reconnect, or leak,
and one HTTP request per command is trivial to bound with an abort signal.
The package is the official Upstash client, has one runtime dependency
(`uncrypto`), and had no audit findings when added. The TCP `redis` client would
keep a socket open across deploys and needs its own reconnect/timeout handling
for no benefit here.

## 3. Goals and non-goals

Goals:

- Add a read-through cache for shared, slow-changing reference data.
- Add distributed rate limiting only where a second instance would weaken
  abuse protection, with a local limiter that always runs.
- Survive missing variables, DNS/network errors, timeouts, 5xx, malformed
  values, quota exhaustion, and a hung socket.
- Keep command usage far below 500K/month on normal days and stop cleanly when
  the budget or quota is exhausted.

Non-goals (deliberately left in Supabase):

- Exam attempts and answers, results, quota consumption (`consume_quota`), XP,
  coins, payments, premium grants, leaderboards, notifications, audit logs.
- Per-user private data under shared keys.
- Auth tokens, OTP codes, HMAC secrets, service keys, or any credential.
- A Redis sorted-set leaderboard. The league query is a single indexed range
  read with `LIMIT 50`; a sorted set would add a second write path and a
  reconciliation problem for no measured gain today.

## 4. Configuration and rollback

| Variable | Required | Meaning |
| --- | --- | --- |
| `UPSTASH_REDIS_REST_URL` | no | HTTPS REST endpoint, for example `https://xxx.upstash.io`. |
| `UPSTASH_REDIS_REST_TOKEN` | no | REST token. Server-only. |

Both must be present and the URL must be `https:` (plain `http:` is accepted
only for loopback, which the local verification harness uses). Otherwise the
layer is disabled: no client is constructed, no Redis call is made, no
in-memory L1 is used, and `GET /api/v1/system/cache-stats` reports
`configured: false`. Removing the two variables is the complete rollback; no
code or deploy change is needed.

Startup emits exactly one line: disabled, or enabled with the key prefix. The
token is never logged.

Key prefix: `porokh:{env}:v1:` where `env` is `prod`, `dev`, `test`, or a
sanitised `NODE_ENV`. A development run can never read production keys.

## 5. Wrapper architecture

```
route/service
   └─ readThrough(key, ttl, load)
        ├─ L1 LRU (in-process, 60 s max, small values only)
        ├─ circuit breaker ── open? → miss (no call)
        ├─ one Redis GET (300 ms abort + wrapper race timeout)
        ├─ miss → single-flight loader → Supabase
        └─ best-effort SET with TTL (never awaited on the response path)
```

Everything Redis-related lives under `src/lib/cache/`. No route imports the
SDK directly. The only public surface is the cache facade, the rate-limit
counter, invalidation helpers, and a stats snapshot.

### 5.1 Timeout

Every command gets a fresh `AbortSignal.timeout(300)` from the client config,
and the wrapper also races the command against a 300 ms timer. Two independent
bounds mean a hung SDK promise cannot hold a request. `retry: false` prevents
hidden retries from multiplying latency and command count. Construction is
wrapped in a `try/catch`: a malformed URL disables the layer instead of
crashing the process. A timeout is reported as a miss/unavailable result and
counts as a breaker failure.

### 5.2 Circuit breaker

State is process-wide and shared by cache reads and distributed limiters.

- Closed: calls proceed. Consecutive transport failures increment a counter.
- Open: after 5 consecutive failures, all calls short-circuit for 60 s.
  Log one line when it opens.
- Probe: after the cooldown, exactly one caller is allowed through. Success
  closes the breaker (one log line); failure reopens it.
- Quota-exhausted errors (message contains quota / max requests / limit
  exceeded, or HTTP 429) open the breaker for 15 minutes instead of 60 s.
- Successful calls reset the failure count. Cache misses, malformed values,
  and loader (Supabase) errors are not transport failures and do not open it.

Only state transitions are logged. Individual failures are counted in memory
and exposed on the admin stats route, never logged per request.

### 5.3 Command budget guard

The Upstash hard limit is 500K commands/month. The wrapper keeps an in-process
monthly counter (UTC month) and a soft budget of 450K. When the budget is
reached, the breaker stays open until the next UTC month: all Redis calls stop,
rate limiting falls back to local, and reads go straight to Supabase. This is
best-effort across restarts and instances; the quota-error detector is the
second line of defence.

Counters exposed: commands attempted, hits, misses, sets, deletes,
invalidations, skipped oversize values, timeouts, quota errors, breaker state,
cooldown remaining, L1 entries, configured flag, current month, budget.

The counter is visible only on `GET /api/v1/system/cache-stats`, guarded by
`requireAuth` + admin role + `SETTINGS_MANAGE`. It is not on `/health`,
`/health/live`, or any student response.

### 5.4 L1 cache

A bounded Map (100 entries, insertion-order eviction) stores parsed values only
when the Redis layer is configured. Entry TTL is `min(route TTL, 60 s)` so a
cross-instance invalidation can never leave memory stale for more than a
minute. Values over 32 KB are not stored in L1. Invalidation clears matching L1
entries immediately on the instance that served the admin write.

When Redis is disabled there is no L1 either: the app is exactly Supabase-only.

### 5.5 Value rules

- JSON only, serialised once, maximum 100 KB. Larger values are returned to the
  caller but not written to Redis.
- Every key has a TTL. There is no code path that writes without `EX`.
- Malformed JSON is treated as a miss; the bad key is deleted best-effort.
- `null` is never cached.
- Loader errors propagate to the route exactly as today; the cache does not
  convert a Supabase failure into a fake hit or a 5xx of its own.

## 6. Rate limiting

`src/middlewares/rateLimit.ts` keeps a local fixed-window bucket for every
guarded request. That bucket is the hard floor: if Redis is missing, slow,
open, or over quota, the local limiter still blocks abuse. OTP and login are
therefore never fully open.

When the layer is enabled and the route opts in with `distributed: true`, the
middleware additionally calls one Lua `EVAL` that performs `INCR` and, on the
first increment, `PEXPIRE` in a single atomic command. This costs one command
per guarded request and guarantees every counter key has a TTL even if the
response is lost mid-flight. It rejects if the shared count exceeds the limit.
A Redis rejection is a 429 with `Retry-After`; a Redis failure is ignored after
the local decision.

The local bucket is consumed before the remote call, so a multi-instance
deployment can be stricter than the shared window (an instance may hit its own
ceiling first). It is never more permissive: there is no path where a request
blocked locally is allowed by Redis.

Redis limiter keys hash the user id or IP with SHA-256 (`rl:{prefix}:{hash}`)
so raw identifiers are not stored. No token, OTP, or body content is used.

Distributed limiting is enabled only on low-frequency, high-value routes:

- login, username login, register, admin 2FA/verify, failed-attempt recording
- OTP request and verify
- AI chat, AI explanation, AI extraction
- exam attempt start, exam submit, admission practice start

High-frequency routes keep the local limiter only: answer autosave, question
read, practice answer, group chat, bookmark, notifications, support, profile,
admin reads. Sending every autosave to Redis would burn the free quota during
live exams for no security gain, because the local limiter already enforces the
per-instance ceiling.

## 7. Cache keys, TTLs and invalidation

| Key | TTL | Domain | Invalidate on |
| --- | --- | --- | --- |
| `content:subjects` | 300 s | `curriculum` | curriculum manage write |
| `content:chapters:{subjectId}` | 300 s | `curriculum` | curriculum manage write |
| `content:topics:{chapterId}` | 300 s | `curriculum` | curriculum manage write |
| `content:tree` | 300 s | `curriculum` | curriculum manage write |
| `admission:unit:{unitId}` | 120 s | `admission-unit` | unit update/status/delete; paper publish/update/delete; generation create/regenerate |
| `admission:units:{institutionId}` | 600 s | `admission-units` | unit create/update/status/delete |
| `public:home-grids` | 600 s | `public-content` | home-grid create/update/reorder/delete |
| `public:configs` | 600 s | `public-content` | app config write |
| `public:config:{key}` | 600 s | `public-content` | app config write |
| `public:theme` | 600 s | `public-content` | theme/app config write |
| `qbank:analytics:{min}` | 60 s | `qbank` | question write (best effort) |
| `qbank:list:{filter hash}` | 60 s | `qbank` | question write (best effort) |

`{subjectId}` / `{chapterId}` / `{unitId}` are opaque UUIDs. The taxonomy rows
are shared reference data; `is_locked` is applied per request after the cache
read using the same `get_user_access` result as today, so a premium user's
response is never served to a free user and vice versa.

Invalidation uses a bounded in-process registry of keys written per domain and
one multi-key `DEL` per domain. Keys that fall out of the registry expire by
TTL. Across instances, TTL is the bound; on Render free there is one instance.
The analytics domain is registered the same way, so the question-bank dashboard
refreshes immediately after a question write on the instance that handled it.

## 8. Route matrix

Cached reads:

- `GET /api/v1/content/taxonomy/subjects|chapters|topics`
- `GET /api/v1/content/curriculum`
- `GET /api/v1/admissions/units/:unitId/content`
- `GET /api/v1/content/institutions/:id/admission-units`
- `GET /api/v1/system/home-grids`, `/theme-config`, `/configs`, `/configs/:key`
- `GET /api/v1/content/question-bank/analytics` (counts only)
- `GET /api/v1/content/questions` (staff listing; filters are hashed into the
  key, the response is shared only among staff with `QUESTIONS_REVIEW`, and the
  60 s TTL bounds authoring staleness)

Untouched on purpose:

- `consume_quota`, exam attempts, answers, submission, results, XP, coins,
  payments, premium grants, leaderboards, notifications, audit logs.
- The question bank listing is cached for 60 s because it is an explicitly
  requested hot read. It contains question bodies/options/explanations, so the
  cache key is a filter hash, never a search string, and the value is capped at
  100 KB. It is staff-only shared data; no student-private row is stored.
- `/health`, `/health/live`, `/health/ready`: liveness and readiness must stay
  dependency-truthful and must not become Redis probes.
- `GET /system/version-status`: already has a 30 s in-process cache around two
  external fetches; moving it adds commands without reducing a hot query.

## 9. Failure matrix

| Failure | Cache read | Rate limit | Route behaviour |
| --- | --- | --- | --- |
| Env vars missing | disabled, loader called | local only | unchanged |
| DNS/connect/TLS error | miss | local decision | unchanged |
| Timeout | miss after ≤300 ms | local decision | unchanged |
| HTTP 5xx | miss | local decision | unchanged |
| Quota exhausted | miss, breaker 15 min | local decision | unchanged |
| Malformed stored value | miss + delete | n/a | loader result |
| Redis returns null | miss | n/a | loader result |
| Loader (Supabase) error | error propagates | n/a | same error as today |
| Stats route | never calls Redis | n/a | local snapshot |

No Redis code path throws to a route, returns a 5xx, or blocks longer than the
300 ms bound.

## 10. Test plan (written before implementation)

Wrapper:

- missing configuration returns a miss and calls the loader
- network rejection returns a miss, never throws
- a transport that never settles returns within the configured timeout
- quota error opens a 15-minute breaker and stops further transport calls
- five consecutive failures open the breaker; a successful probe after the
  cooldown closes it
- malformed JSON returns a miss and does not throw
- values over 100 KB are not written
- L1 serves a second read without a transport call and expires
- read-through returns identical values with Redis configured healthy,
  disabled, and failing
- invalidation clears L1 and issues one multi-key delete

Rate limiter:

- local limiter still rejects after `max` when the remote is unavailable
- a remote rejection produces 429 even when the local bucket is under limit
- existing local-only behaviour is unchanged

Routes:

- taxonomy, curriculum, admission unit content, public configs and analytics
  call the loader once for two identical requests when cache is healthy
- admin writes invalidate the matching domain
- response bodies are deep-equal across healthy/disabled/failing Redis

## 11. Verification plan

1. Unit suite above, plus the existing suite.
2. `npm run build`.
3. Boot with no Upstash variables, hit `/health`, confirm one disabled log.
4. Boot with a wrong URL/token, exercise the cache directly until the breaker
   opens, confirm one open log and no throw.
5. Local Upstash REST stub: valid URL/token, two reads → one HTTP GET + one SET,
   second read served from L1, stats show the hit and command count.
6. Wrong credentials against the stub: requests still return data, breaker
   opens, stats show failures.
7. Record that real Supabase/Upstash credentials were not available in this
   environment; the user must repeat step 5 against the real instance and read
   `/api/v1/system/cache-stats`.

## 12. Command estimates

Assumptions are listed in the report (`docs/UPSTASH_CACHE_REPORT.md`). Cache
reads are mostly L1 hits (0 commands). A cold key costs 1 GET and 1 SET; a warm
Redis hit costs 1 GET. Distributed limiters cost 1 EVAL per guarded request.

## 13. Operational notes

- `cache-stats` is a snapshot, not a probe. It does not spend a command.
- Upstash quota exhaustion is expected on peak days. The app degrades to
  Supabase + local limiting and keeps serving.
- The breaker's in-process state resets on deploy. That is acceptable: a bad
  endpoint reopens it after five failures.
- Secrets stay in Render environment variables; `.env.example` documents names
  only.

## 14. Review note

The requested EGM goldfish review requires fresh isolated subagents. This
environment exposes no subagent tool, so no goldfish review was performed and
none is claimed. A same-session adversarial review is recorded in the report
and is explicitly not a substitute.
