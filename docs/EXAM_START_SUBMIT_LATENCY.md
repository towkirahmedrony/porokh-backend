# Exam start / submit latency — answer visuals and round-trip work

Scope: the Question Bank paper read page visuals, and the latency of
`POST /exams/user/attempts/start` plus `POST /exams/user/submit` as the student
app uses them today. No database object was created or changed by this work.

Branches: `main` in both repos, uncommitted working tree (student app +
backend). Nothing is pushed.

---

## 1. What the code does today

The Question Bank paper page (`/question-bank/paper/:paperId`) does not grade
anything itself. "পরীক্ষা দাও" navigates to `/admission/exam/:examId`, which is
the existing authoritative attempt lifecycle:

```
POST /api/v1/exams/user/attempts/start     -> attempt row + deadline (+ questions)
GET  /api/v1/exams/user/attempts/:id/questions
PATCH /api/v1/exams/user/attempts/:id/answers   (autosave draft)
POST /api/v1/exams/user/submit             -> trusted grading, history row
```

Both latency-sensitive calls go to the Render backend, which is the only caller
of Supabase (service-role client, created once at module load).

## 2. Measured numbers

Measured from the test device (Android/Termux, mobile data, Dhaka) against the
deployed service `parapoth-backend.onrender.com`, which fronts Supabase
`pbswsbfcmztmbcqnuqny` (ap-south-1, Mumbai). Cold/warm counts are as observed;
nothing here is a simulated number.

| Probe (unauthenticated, no database work unless stated) | TTFB, s |
|---|---|
| `GET /health` (no DB), 6 samples | 0.28, 0.29, 0.30, 0.47, 0.66, 0.92 → mean **0.485** |
| `GET /health/ready` (exactly one Supabase read), same 6 samples | 0.59, 0.62, 0.64, 0.65, 0.66, 0.68 → mean **0.640** |
| `POST /api/v1/exams/user/attempts/start`, no bearer token (401 before any DB work) | 0.38, 0.38, 0.42 |

Derived per-hop costs:

| Hop | Cost |
|---|---|
| Device → Render edge → Render origin (TLS + 2 RTT + Express) | ≈ **0.30–0.50 s** |
| Render origin → Supabase (one PostgREST round trip) | ≈ **0.15 s** (`/health/ready` − `/health`) |

Both service hostnames in the docs and `.env` (`parapoth-backend`,
`porokhbd`) resolve to the same Render service (`rndr-id` matches) behind
Cloudflare, and Cloudflare answers `vary: Accept-Encoding`. `GET /health/ready`
returns 200, so the deployed build already includes the readiness probe from the
earlier performance pass.

## 3. Root cause

The start and submit paths were slow because of **serial round trips**, not
because of database work:

- Every authenticated request paid **two** Supabase calls before the handler ran
  (`auth.getUser`, then the profile read).
- Starting an exam cost **5 more** serial Supabase calls, and then the client
  spent a **second HTTP request** (`/questions`) that paid the same auth cost
  again plus three more serial reads.
- Submitting read the attempt twice (once in the submit service, once inside the
  claim), and then ran the details insert, the XP rules read and the XP write
  back to back.

With ≈0.15 s per Supabase hop and ≈0.38 s per device→Render request, that chain
is ~2.6 s of pure waiting even in the best case, and several seconds when a
question read is heavier than `app_configs`.

## 4. Changes (per repo)

### Backend `porokh-backend`

| File | Change |
|---|---|
| `src/middlewares/requireAuth.ts` | The profile read is issued in parallel with `auth.getUser` under the *unverified* subject claim, and its row is used only when the verified user id matches. Suspended/deleted/revoked checks still run on the verified row; failures still deny. |
| `src/features/exams/exam.attempt.service.ts` | `startExamAttempt` issues paper, access, active attempt, completed result and the frozen question-id read in one `Promise.allSettled` group, and consumes the results in the original order, so error priority is unchanged. A `preloadQuestions` hook starts the question read as soon as the attempt id is known, and the result is attached to the start response. |
| `src/features/exams/exam.attempt.service.ts` | `claimAttemptForSubmission` accepts the row the caller already read, removing a duplicate attempt read on submit. |
| `src/features/exams/exams.user.service.ts` | `loadQuestionsForAttempt` is now a reusable loader; the start path calls it, so the client no longer needs a second request. Sanitising is unchanged (`sanitizeQuestionsForClient` whitelists fields — the answer key was never sent and still is not). |
| `src/features/exams/exams.user.service.ts` | The subject label is embedded in the question read (`subject:subjects!questions_subject_id_fkey(...)`), removing the third serial read from the start path. A plain re-read is the fallback if the embed cannot be resolved. |
| `src/features/exams/exams.user.service.ts` | Submit: the details bulk insert and the XP award are issued together instead of one after the other. |
| `src/features/exams/exams.user.controller.ts` | The start response is the attempt **with** its sanitised question set. Older clients that ignore the field still fetch `/questions`. |

### Student app `porokh`

| File | Change |
|---|---|
| `src/features/question-bank/components/QuestionCard.tsx` | Graded option rows: tinted surface + 1.5 px border, solid badge with a check/cross glyph, coloured label, end-of-row icon, muted non-relevant options, "সঠিক উত্তর (আপনার উত্তর)" when the student's own pick is the answer. |
| `src/index.css`, `tailwind.config.js` | Semantic `success-*` / `danger-*` surface, border, ink, solid and on-solid tokens for both themes; a 180 ms badge reveal animation disabled under `prefers-reduced-motion`. |
| `src/shared/i18n/messages.ts` | `questionBank.correctAnswerYours`, `admission.examPreparing`. |
| `src/features/admission/types/admission.ts`, `hooks/useAdmissionExamSession.ts` | The attempt type carries the optional bundled `questions`; the questions query is skipped when the start response already had them, so `isLoading` ends at the first response. |
| `src/features/admission/components/AdmissionSkeleton.tsx` | The exam skeleton now says "পরীক্ষা প্রস্তুত হচ্ছে…" while the start request is in flight instead of showing an unlabelled shimmer. |

## 5. Answer visuals: where the new option row does and does not appear

The graded option row lives in `QuestionCard`, which the paper read page and the
subject read page both use. The exam analysis page and the in-exam review use
`src/features/exam/components/AnalysisQuestionCard.tsx`, and the arena uses its
own option rows — different components, different props, so they were **not**
rewritten. They still use the old emerald/red utility colours and will look
inconsistent next to the read page until they are ported to the same tokens.

Contrast of the new token pairs (WCAG, computed):

| Pair | Light | Dark |
|---|---|---|
| option text on the tinted surface | 16.95 | 14.67 |
| label ink on the tinted surface | 5.21 | 10.07 |
| badge glyph on the solid badge | 5.48 | 7.75 |
| muted option text on the card | 4.69 | 5.98 |

The reveal is 200 ms on the row (`background-color`, `border-color`, `opacity`)
and 180 ms on the badge scale, switched off under `prefers-reduced-motion`.

## 6. Serial-wait count (the model behind the latency)

Counted from the code, with the measured hop costs above applied. A "wait" is one
sequential dependency: `max(...)` counts as one.

**Start exam, fresh attempt**

| | Before | After |
|---|---|---|
| Device → Render requests | 2 | **1** |
| Auth (2 reads serial) | 2 | 1 (parallel) |
| Paper / access / attempt / history / question ids | 5 → 5 wait | 5 → 1 wait |
| Quota RPC | 1 | 1 |
| Attempt insert | 1 | 1 |
| Question rows + marks, then subjects | 3 (in the second request) | 2 (in parallel with quota/insert) |
| Second request's auth | 2 | 0 |
| **Serial Supabase waits** | **14** | **4** |

**Submit exam**

| | Before | After |
|---|---|---|
| Auth | 2 | 1 |
| Attempt read | 1 | 1 |
| Claim read + claim write | 2 | 1 |
| Paper meta / marks / questions | 1 (parallel) | 1 (parallel) |
| History insert | 1 | 1 |
| Details insert → XP rules → XP write | 3 | 1 (details ∥ XP) |
| Finalize attempt | 1 | 1 |
| **Serial Supabase waits** | **11** | **6** |

Expected effect with the measured hops: start ≈ 0.38 s (one request) + 4 × 0.15 s
≈ **1.0 s** warm; submit ≈ **1.3 s**. Both are estimates from counted waits and
the measured hop costs — **not a recorded end-to-end run**, because the deployed
service runs the committed code, not this working tree, and no student token is
available on the build device. Re-run the numbers after deploying with the
procedure in section 8.

## 7. Infrastructure findings

| Question | Finding |
|---|---|
| Render region | Not readable from this machine (no CLI/dashboard access) and not in the repo. The measured origin→Supabase hop is ~0.15 s, which is consistent with Singapore or Mumbai and **not** with a US region (that hop would be 0.25–0.35 s). Worth confirming in the Render dashboard: Supabase is `ap-south-1`, so the service should be Singapore. |
| Cold start | The service answers `/health` in 0.3–0.9 s on every sample taken, so it was warm throughout. The free plan sleeps after 15 minutes idle; the 14-minute keep-alive must therefore be hitting a URL the service actually serves (`/health` is the right target — any 2xx keeps it awake). A cold start would add 20–50 s and would dominate everything above. |
| Supabase client | Created once at module load (`src/config/supabase.ts`) with the service-role key; no per-request client. `SUPABASE_URL` is the project URL, so requests go through the Supabase HTTP API (PostgREST) — pooling is handled there, not by the Node process. |
| Compression | The Express app registers **no** `compression` middleware. Cloudflare answers `vary: Accept-Encoding`, but I could not confirm edge gzip for a large JSON body because every large-payload route requires a token. If the start payload matters on mobile data (a 100-question paper is roughly 150–300 KB), adding `compression` is the guaranteed fix. |
| Payload | The start response now carries what the second request used to carry, so total bytes are the same and one request's headers/TLS cost is gone. Column selection was already explicit everywhere on these paths. |

## 8. Database proposals (not applied)

Two options, each needs your approval:

1. **`start_exam_attempt(p_user_id, p_exam_id)`** — one SECURITY DEFINER function
   that inserts the attempt, consumes quota and returns the attempt row, replacing
   the current quota RPC + insert pair (2 waits → 1). It must reproduce the
   `enforce_single_exam_attempt` trigger semantics and the advisory lock in
   `consume_quota`, and it duplicates grading-adjacent rules in SQL. **Not
   recommended** for the two round trips it saves.
2. **Index-only**: no new index is justified — every predicate on
   `exam_progress`, `exam_history` and `questions` in these paths is already
   covered, and the measured cost is network, not scanning.

## 9. Re-measuring after deploy

```bash
# one-off, warm: start then submit, with a real student token
TRACE=1 curl -s -D - -X POST "$API/api/v1/exams/user/attempts/start" \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "{\"exam_id\":\"$EXAM_ID\"}" -o start.json
```

The backend already emits one `exam-submission-timing` log line per accepted
submission (`total_backend_ms`, per-phase and per-Supabase-operation timings); for
start, compare the request's `total_backend_ms` against the client-side
`performance.now()` delta from tap to first rendered question. Warm the service
first, then repeat after 15+ minutes idle to capture a cold start.

## 10. Verification performed

| Check | Result |
|---|---|
| `tsc --noEmit` (backend) | pass |
| `tsc` build (backend) | pass |
| `tsc --noEmit` + `vite build` (student app) | pass |
| `npm test` (student app, 604 tests) | 604 pass |
| `npm test` (backend, 758 tests) | 754 pass, 4 fail — all pre-existing |
| New `exam.attempt.spec.ts` bundled-question cases | 2 new tests pass (no key in the bundled set, a failed preload cannot fail the start) |
| Contrast of the new answer tokens (computed, section 5) | all ≥ 4.5:1 |
| Visual check in light and dark themes | **not done** — the read page needs an authenticated session and a backend, and this device has no browser to screenshot with. The classes and tokens are asserted above, not seen. |

The 4 backend failures are not caused by this work and reproduce on a clean
`f04235b` checkout: `access.http.spec.ts`, `admissions.http.spec.ts` and
`users.admin.http.spec.ts` need `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` (no
`.env` on this machine), and `finance.payment.spec.ts` fails the active
subscription extension case (2 rows where 1 was expected).
