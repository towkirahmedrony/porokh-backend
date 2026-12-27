# AI Student Intelligence — End-to-End Audit, Verification & Completion Assessment

- **Audit date:** 2026-12-23
- **Audited repositories (working trees, uncommitted):**
  - `porokh/` (student app, React + TypeScript + Vite + Capacitor)
  - `porokh-backend/` (Node.js + Express + TypeScript + Supabase + Gemini)
  - `porokh-admin/` (inspected only for AI configuration surface)
- **Database:** production Supabase project referenced by `porokh-admin/.env` (URL + anon key only; **no service-role key or authenticated student credential was available in this environment**).
- **Execution environment:** InstaBox cloud VM (`silent-planet-3324`, Node v22.23.5, npm 10.9.9). All builds, typechecks and tests were run there, never on the phone. Code edits were made in the phone workspace and synced byte-identically to the VM.
- **Restrictions honoured:** no deploy, no push, no commit, no database grant/permission change, no schema change, no secrets or student PII in this report, no live integration claim where only mocks were used.

## Evidence legend used throughout this report

| Tag | Meaning |
| --- | --- |
| **CODE** | Read directly from the source code / schema types / migrations. |
| **MOCK** | Exercised by automated tests with a fake Gemini model, fake tool registry or fake Supabase client. No network. |
| **RUNTIME-LOCAL** | The real Express app was booted locally on the VM (dummy env, no database) and hit with HTTP requests. |
| **SCHEMA-LIVE** | Verified against the live Supabase PostgREST endpoint with the anon key (table existence, readable columns, permission denials). |
| **NOT VERIFIED** | Could not be verified in this environment; reason stated explicitly. |

---

## 0. Critical meta-finding: where the "existing" implementation actually was

Before any code audit, the three repositories on the phone were at `origin/main`
(`porokh` 7eb94b9, `porokh-backend` febe9c4) with **clean working trees and no Student Intelligence
code at all**:

- `grep -ril "student-intelligence|studentIntelligence|student_intelligence"` over all three `src/` trees → **no matches**.
- No Gemini function-calling code existed (`ai.service.ts` was a single-prompt, subject-scoped chat).
- Live database probe: every `student_intelligence*`, `ai_tool_calls`, `ai_conversations`, `ai_*_sessions/messages` candidate table → **HTTP 404 (does not exist)**.

The Phase 1 / Phase 2 / Phase 3 work described by the previous implementation report existed **only as uncommitted, unpushed edits inside the InstaBox VM workspace** (`/data/workspace/ws`), together with
`porokh-backend/docs/AI-STUDENT-INTELLIGENCE.md`. It had never been committed, pushed, or copied back to the phone repositories.

During this audit the VM working tree was transferred verbatim into the phone repositories (still uncommitted, nothing pushed), then audited, fixed, and re-verified. Everything below describes that audited working tree.

Files involved (backend unless noted):

| File | Lines | State |
| --- | --- | --- |
| `src/features/student-intelligence/studentIntelligence.types.ts` | 47 | new |
| `src/features/student-intelligence/studentIntelligence.validation.ts` | 114 | new |
| `src/features/student-intelligence/studentIntelligence.metrics.ts` | 408 | new (audit-fixed) |
| `src/features/student-intelligence/studentIntelligence.service.ts` | 117 | new (audit-fixed) |
| `src/features/student-intelligence/studentIntelligence.controller.ts` | 43 | new |
| `src/features/student-intelligence/studentIntelligence.routes.ts` | 21 | new |
| `src/features/student-intelligence/studentIntelligence.metrics.spec.ts` | 240 | new (+2 audit tests) |
| `src/features/student-intelligence/studentIntelligence.service.spec.ts` | 262 | new (this audit) |
| `src/features/ai/ai.agent.tools.ts` | 244 | new |
| `src/features/ai/ai.agent.ts` | 251 | new (audit-fixed) |
| `src/features/ai/ai.agent.spec.ts` | 434 | new (+4 audit tests) |
| `src/features/ai/ai.service.ts` | modified | agent wiring + audit fix |
| `src/features/ai/ai.controller.ts` | modified | subject no longer required, message validation |
| `src/app.ts` | modified | mount `/api/v1/student-intelligence`, native-version allowlist |
| `package.json` | modified | 2 new specs registered in `npm test` |
| `porokh/src/features/ai/pages/AIChatPage.tsx` | modified | subject optional, markdown, cache scoping, **audit fixes** |
| `porokh/src/features/ai/services/aiService.ts` | modified | optional subject + **35 s chat timeout** |
| `porokh/src/main.tsx` | modified | persister exclusion — **was broken, fixed this audit** |
| `porokh/src/shared/lib/queryPersistence.ts` / `.test.ts` | new (this audit) | persister predicate + 3 tests |
| `porokh/src/shared/i18n/messages.ts` | modified | copy updates + `ai.closeSubjectAria` |
| `docs/AI-STUDENT-INTELLIGENCE.md` | 211 | prior implementation doc (contains some stale claims, see §H) |

**No new database tables, columns, indexes, RLS policies or grants were created for any phase.**
The live DB already had `ai_chat_sessions`, `ai_chat_messages`, `ai_prompts_config` (not present in
the repo's migration folder — pre-existing schema drift unrelated to this feature, see §F/§I).

---

## A. Overall Completion (evidence-based)

**Weighted completion: 74 %** — the feature is functionally implemented and mocked-tested end to end,
but **nothing in Phase 1/2 has ever been run against the real database or the real Gemini API from
this code path**, and UI runtime behaviour was not exercised in a browser/Android build.

| Area | Completion | Basis |
| --- | --- | --- |
| Phase 1 — Analytics Engine | **85 %** | 9/9 endpoints implemented with auth, validation, rate limit, metadata and insuffient-data rules; 30+ pure-metric tests + 6 loader tests pass; live route stack returns 401 correctly. Missing: real-data verification (no credential), no production load/row-volume validation, doc/code threshold divergence. |
| Phase 2 — Gemini Agent | **80 %** | 11/11 tool declarations with strict arg validation; full function-calling loop with history, multi-call, budgets, timeouts and forced no-tools final turn; 23 agent tests pass with a fake model. Missing: **zero live Gemini calls ever made** (no `GEMINI_API_KEY` on the VM or phone), so provider behaviour (toolConfig NONE, functionResponse role shape, Bangla/English output) is unverified against the real API. |
| Phase 3 — Frontend Integration | **85 %** | Chat works without subject selection, token attached, request/response contract matches, loading/error/retry states, safe markdown, history, account-scoped cache, no plaintext persistence, 35 s timeout. Typecheck + 654 tests + production build pass after fixes. Missing: no browser/Android runtime test, no component/E2E test; messages query still depends on RLS for ownership. |
| Security | **78 %** | JWT-only identity, ownership filters + defence-in-depth re-check in loader, identity-key stripping in tool args, per-user rate limits, session ownership check, no SQL surface, safe error messages, tool output provenance marker. Gaps: authenticated RLS policies on `ai_chat_*` are not represented in the repo and could not be tested; no prompt-injection red-team against a live model; `ai_chat_*` tables flow through a client-side Supabase query. |
| Database Accuracy | **40 %** | Schema compatibility verified for every readable table (live) and every other table via generated types + migrations. **Independent real-record accuracy verification was not possible** — the only credential available is the anon key, which receives `42501 permission denied` on `exam_history`, `exam_history_details`, `profiles`, `questions`, `ai_chat_*`. The previous agent's production numbers (12 attempts / 525 detail rows / 2 users / one counter mismatch) are **unverified claims**, not independently reproduced here. |
| Testing | **75 %** | Backend: 956 tests, 937 pass, 6 pre-existing failures (proven pre-existing), 13 pre-existing cancellations. Frontend: 654 tests, 0 failures. `tsc`, backend build and frontend production build pass. New code: 53 backend tests + 3 frontend tests, all pass. Missing: live DB/Gemini integration tests, E2E UI tests, no test of the authenticated HTTP layer. |
| Production Readiness | **60 %** | Code is complete enough for staging; production is blocked until live Gemini + authenticated DB verification + RLS check on chat tables + pre-existing failing tests are addressed. |

---

## B. Feature Verification Matrix

| Feature | Implemented | Tested | Working | Evidence | Remaining Issues |
| --- | --- | --- | --- | --- | --- |
| Phase 1 endpoints (9) | Yes | Yes (MOCK/unit + RUNTIME-LOCAL auth) | Yes (code-level) | `studentIntelligence.routes.ts`, controller allowlist, 401 live on all 9 | Not exercised against real student rows |
| Student identity resolution | Yes | Yes (MOCK) | Yes | userId only from `req.user.id`; `eq('user_id')` + JS re-assert; loader spec passes | — |
| Exam completion logic | Yes | Yes (MOCK) | Yes | `isCompletedAttempt`: parseable `submitted_at`, status not `fraud_detected`/`cancelled` | Diverges intentionally from progress dashboard (which counts rows without `submitted_at`) — documented |
| Accuracy / correct / wrong / skipped math | Yes | Yes (unit) | Yes | `correct/(correct+wrong+skipped)`, null on empty | `attempted` field in exam-history equals responses (includes skipped) — naming ambiguity |
| Subject-wise performance | Yes | Yes (unit) | Yes | `/subjects`, period or from/to mode | Ties sort nondeterministically |
| Topic-wise performance | Yes | Yes (unit) | Yes | `/topics` + classification | Orphan topics (missing label) are returned with null names instead of dropped (differs from progress.metrics) |
| Progress / accuracy trends | Yes | Yes (unit) | Yes | Dhaka-day windows, current vs previous, no overlap | Doc says trend has `insufficient_data` <3 exams; code has no threshold (`MIN_EXAMS_FOR_AVAILABLE` unused) |
| Strength / weakness classification | Yes | Yes (unit) | Yes | min 10 responses, strong ≥70, weak <50, else developing/insufficient | — |
| Date range & period filtering | Yes | Yes (unit + MOCK) | Yes (fixed this audit) | Date-only ranges are now Dhaka calendar days in both query and metrics | Partial `from`-only/`to`-only supported |
| Empty / insufficient data handling | Yes | Yes (unit) | Yes | `no_data`, `insufficient_data`, null percentages (never fabricated 0) | — |
| Metadata correctness | Yes | Yes (unit) | Yes (fixed this audit) | `data_status`, `records_considered`, `records_unit`, `period`, `generated_at` | `period` now populated on all filtered endpoints |
| Pagination | Yes | Yes (unit) | Yes | page/limit validation, filtered-before-paginate for weak/strong | — |
| Gemini tool declarations (11) | Yes | Yes (MOCK) | Yes (declarations) | `TOOL_DECLARATIONS`, registry test asserts 11 names + enum | — |
| Tool arg validation | Yes | Yes (MOCK) | Yes | `validateToolArgs`; unknown/identity keys stripped; 400-style structured errors to model | — |
| Tool → backend mapping | Yes | Yes (MOCK) | Yes | `defaultToolHandlers` → Phase 1 service functions | `get_study_activity` has no HTTP endpoint by design |
| Function-calling lifecycle | Yes | Yes (MOCK) | Code-level | `runAgentTurn`: generate → execute → feed results → final text | **No live Gemini execution** |
| Multiple tool calls / turn | Yes | Yes (MOCK) | Code-level | parallel and sequential round tests | — |
| Conversation history | Yes (backend + UI) | Backend (MOCK) / UI (CODE) | Code-level | last 10 messages replayed, role-normalized | No live multi-turn test |
| Bangla + English | Yes | Yes (MOCK prompt assertions) | Code-level | Bengali-script detection, prompt instruction | Not verified against live model output |
| Tool execution limits / timeout | Yes | Yes (MOCK) | Code-level | 5 iterations, 8 tool calls, 25 s deadline, budget test | Underlying Gemini promise not aborted (only raced) |
| Forced no-more-tools final turn | Yes | Yes (MOCK) | Code-level (fixed) | `toolConfig NONE`, alternation kept, single user content | Not verified against live API |
| Invalid tool args & failures | Yes | Yes (MOCK) | Yes | structured errors; raw errors never leak to model/client | — |
| Rate limiting | Yes | Yes (existing middleware spec + CODE) | Yes (code) | `/ai/chat` 15/min/user, SI endpoints 60/min/user, distributed floor | — |
| No direct Gemini→Supabase | Yes | N/A | Yes | model only sees tool JSON; service role client only inside tool handlers | — |
| Frontend chat w/o subject | Yes | No (CODE only) | Code-level (fixed) | modal dismissable, send allowed with null subject | Not visually tested |
| Frontend auth/contract | Yes | No (CODE) | Yes | apiClient Bearer, payload/response shapes match controller | — |
| Loading / error / retry | Yes | No (CODE) | Code-level | skeletons, spinner, failed state, resend, error mapping | — |
| Markdown rendering security | Yes | No (CODE) | Safe by default | `react-markdown` (no `rehype-raw`), links `target=_blank rel=noopener noreferrer` | — |
| Session create / switch | Yes | No (CODE) | Code-level (fixed) | hydration ref, clear on open/new, DB session title | — |
| Account switching isolation | Yes | Yes (frontend unit for persister) | Code-level | user-scoped query keys, state reset, persister exclusion | Old in-memory entries for previous user remain unreachable, not removed |
| No plaintext localStorage chat | Yes | Yes (unit) | Yes (fixed) | `dehydrateOptions.shouldDehydrateQuery` = `shouldPersistQuery` | — |
| Mobile / Android | Yes (existing patterns) | No | Not verified | `dvh`, safe-area padding, Capacitor untouched | No Android build/run performed |

---

## C. API Verification

Base path `/api/v1/student-intelligence`, `requireAuth` + 60 req/min/user rate limit applied at router level (`router.use(requireAuth, readLimit)`), mounted in `app.ts` and included in the native-version middleware allowlist.

| Endpoint | Params (strict allowlist) | Implemented | Auth 401 (live) | Logic (tests) | Real DB |
| --- | --- | --- | --- | --- | --- |
| `GET /profile` | none | Yes | 401 | unit + mock | NOT VERIFIED |
| `GET /overview` | `from`, `to` | Yes | 401 | unit | NOT VERIFIED |
| `GET /exam-history` | `from`, `to`, `examId`, `page`, `limit` | Yes | 401 | unit + mock | NOT VERIFIED |
| `GET /progress` | `periodDays` ∈ {7,30,90} (rejects subject/topic) | Yes | 401 | unit | NOT VERIFIED |
| `GET /subjects` | `periodDays` OR `from`/`to` (mutually exclusive), `subjectId` | Yes | 401 | unit | NOT VERIFIED |
| `GET /topics` | `from`, `to`, `subjectId`, `topicId`, `page`, `limit` | Yes | 401 | unit | NOT VERIFIED |
| `GET /weaknesses` | `from`, `to`, `subjectId`, `page`, `limit` | Yes | 401 | unit | NOT VERIFIED |
| `GET /strengths` | `from`, `to`, `subjectId`, `page`, `limit` | Yes | 401 | unit | NOT VERIFIED |
| `GET /exam-comparison` | `historyIds` (≤2), `historyId`, `examId` | Yes | 401 | unit | NOT VERIFIED |

Supporting endpoints (pre-existing, modified):
- `POST /api/v1/ai/chat` — requires auth + 15/min/user; subject now optional; message trimmed/validated; 401 live unauthenticated.
- `POST /api/v1/ai/explanation` — unchanged.
- `POST /api/v1/ai/extract-questions`, `GET/POST /api/v1/ai/config`, `POST /api/v1/ai/sync-embeddings` — unchanged (unrelated; note `updateAiConfigService` and `syncVectorEmbeddingsService` are pre-existing stubs).

Independent query parsing (`studentIntelligence.validation.ts`) rejects unknown query params with 400, accepts snake_case aliases, caps ids at 128 chars, page ≤ 10000, limit ≤ 100, rejects `from`+`periodDays` together, rejects `from > to`.

---

## D. Gemini Tool Verification

Registry: `src/features/ai/ai.agent.tools.ts` (`TOOL_DECLARATIONS`, `createToolRegistry`, `defaultToolHandlers`).
Every declaration: object schema, description, allowlisted properties, runtime validation independent of the model schema.

| # | Tool | Declaration | Args accepted | Backend mapping | Validation tested | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `get_student_profile` | Yes | none | `getStudentProfile` | MOCK | Pass |
| 2 | `get_performance_summary` | Yes | `from`, `to` | `getPerformanceSummary` | MOCK | Pass |
| 3 | `get_exam_history` | Yes | `from`, `to`, `examId`, `page`, `limit` | `getExamHistory` | MOCK | Pass |
| 4 | `get_progress_trend` | Yes | `periodDays` (default 30) | `getProgressTrend` | MOCK | Pass |
| 5 | `get_accuracy_trend` | Yes | `periodDays` (default 30) | `getAccuracyTrend` (alias of progress) | MOCK | Pass |
| 6 | `get_subject_performance` | Yes | `from`/`to`/`periodDays` (mutually exclusive), `subjectId` | `getSubjectPerformance` | MOCK | Pass |
| 7 | `get_topic_performance` | Yes | `from`, `to`, `subjectId`, `topicId`, `page`, `limit` | `getTopicPerformance` | MOCK | Pass |
| 8 | `get_topic_weakness` | Yes | `from`, `to`, `subjectId`, `page`, `limit` | `getTopicWeakness` | MOCK | Pass |
| 9 | `get_topic_strength` | Yes | `from`, `to`, `subjectId`, `page`, `limit` | `getTopicStrength` | MOCK | Pass |
| 10 | `get_exam_comparison` | Yes | `historyIds` (≤2), `historyId`, `examId` | `getExamComparison` | MOCK | Pass |
| 11 | `get_study_activity` | Yes | `periodDays` (default 30) | `getStudyActivity` | MOCK | Pass |

Registry checks verified by `ai.agent.spec.ts` (23 tests, all pass, **MOCK — fake `AgentModel`**):
- unknown tool → `{error:'unknown_tool'}`; invalid args never reach the service;
- identity args (`userId`, `user_id`, `studentId`) are stripped and the handler always receives the JWT `userId`;
- limit capped 1–20 (history 10), tool result arrays truncated;
- service exception → safe `{error:'tool_execution_failed'}` (raw DB/error text never reaches the model);
- parallel calls in one turn and sequential rounds both executed;
- hanging tool bounded by turn deadline;
- over-budget rounds execute what fits and report the rest as `tool_budget_exceeded`;
- final turn offered no tools and (audit fix) keeps user/model alternation;
- history truncated to last 10 messages, 500 chars each, role-normalized, dropped if no user turn.

Lifecycle wiring (`ai.service.ts` → `ai.agent.ts`):
`student message → requireAuth (JWT sub) → rate limit → chatWithAiService (ownership, session history, language, limits) → runAgentTurn → Gemini (toolConfig) → registry.execute(JWT userId, tool, validated args) → Phase 1 service → functionResponse + provenance marker → Gemini final text → persist user+assistant messages → {reply, sessionId}`.

**NOT VERIFIED (live Gemini):** no `GEMINI_API_KEY` exists in this environment; every Gemini interaction in the tests uses a scripted fake model. Real-model behaviour (tool selection quality, `FunctionCallingMode.NONE`, functionResponse role acceptance, Bangla/English tone, prompt-injection resistance) has never been observed.

---

## E. Database Accuracy

### E.1 What could be verified (SCHEMA-LIVE / CODE)

Probed the live Supabase REST endpoint with the only available credential (project anon key):

- **Exact column lists queried by Phase 1 accepted (HTTP 200):** `topics` (`id,name_bn,name_en,chapter_id`, 328 rows readable), `chapters` (`id,subject_id,name_bn,name_en`, 80 rows), `subjects`, `exam_papers` (`id,title`), `ai_prompts_config`.
- **Tables exist but anon has no grant (HTTP 401/`42501`):** `profiles`, `exam_history`, `exam_history_details`, `questions`, `ai_chat_sessions`, `ai_chat_messages`. Table names in the 42501 message confirm existence.
- **Tables that do NOT exist (HTTP 404):** `student_intelligence_sessions`, `student_intelligence_messages`, `student_intelligence_profiles`, `student_ai_sessions`, `student_ai_messages`, `ai_tool_calls`, `ai_conversations`, `ai_messages`, `ai_sessions`. ✓ matches the design (analytics computed in-process, no new tables).
- **Column existence for the non-readable tables** verified from the generated `src/types/database.type.ts` (generated from production) and migrations:
  - `profiles`: `full_name, class_level, group, education_board, batch_year, hsc_batch, hsc_group, admission_targets, total_xp, current_streak` (hsc_* added by `20261125154715_student_academic_profile_fields.sql`).
  - `exam_history`: `id, user_id, exam_id, score, total_marks, correct_count, wrong_count, skipped_count, time_taken, submitted_at, created_at, status` in the type file; `practice_mode` added by `20261026042225_practice_modes_schema.sql` (the type file is stale and omits it — does not affect runtime).
  - `exam_history.status` constraint (`20261022090000_exam_security_hardening.sql`) allows `passed | failed | pending | fraud_detected`. The metrics exclude `fraud_detected` and a non-existent `cancelled` (harmless legacy guard); `pending` + `submitted_at` would be treated as completed.
  - `exam_history_details`: `id, created_at, exam_history_id, question_id, is_correct` + FK to `questions` (relation embedding used in the loader is valid).
  - `questions`: `subject_id, chapter_id, topic_id` ✓.
  - `ai_chat_sessions`: `id, user_id, session_title, subject_id, created_at, last_active_at`; `ai_chat_messages`: `id, session_id, role, content, prompt_tokens, completion_tokens, created_at`; `ai_prompts_config`: `id, context_name, is_active, system_prompt, temperature, updated_at` ✓.

### E.2 What could not be verified — and why

**Independent calculation against real Supabase student records was NOT performed.** The only credential on the phone or VM is the anon key; all student data tables deny anon at the grant level (`42501`). There is no service-role key, no student JWT, and no running backend with production credentials in this environment. Creating accounts or writing to production to work around this would be an unauthorised database change, so it was not attempted.

Therefore the following required checks remain **open**:

| Required real-data check | Status |
| --- | --- |
| Exam totals vs DB | NOT VERIFIED |
| Correct / incorrect / skipped vs `exam_history_details` | NOT VERIFIED |
| Accuracy % | NOT VERIFIED |
| Subject performance | NOT VERIFIED |
| Topic performance | NOT VERIFIED |
| Growth calculations / previous-period comparison | NOT VERIFIED |
| Strength / weakness classification | NOT VERIFIED |
| Study activity | NOT VERIFIED |

The prior implementation document claims a 2026-12-21 production snapshot: 12 `exam_history` rows, 525 detail rows, 2 users, 0 duplicate `(history, question)` groups, and **one counter mismatch** (`history 2e5f836d…` stored counters 1/2/77 = 80 vs 75 detail rows 1/2/72), with `exam_id` NULL on 7/12 rows. **This audit could not independently reproduce or confirm any of those numbers**; they are recorded here only as an unverified prior claim. The code's documented source-of-truth rule (details win when an attempt has ≥1 detail row, otherwise fall back to stored counters) is consistent with that claim and is covered by unit tests using fixtures, but the production mismatch itself remains unverified.

### E.3 Independent arithmetic verification (fixture-based, NOT real records)

Expected values in the new tests were computed by hand from the fixtures before the code was run:
- 2 correct / 1 wrong / 1 skipped over 4 responses → accuracy 50 %, and stored counters (99/99/99) are ignored when detail rows exist.
- 10 responses, 7 correct → 70 % = `strong`; 9 responses → `insufficient_data`; 50 % = `developing`; 49.9 % = `weak`.
- Two attempts 100 % vs 0 % → delta ±100 pp; score 75 % vs 25 % → ±50 pp.
- Date-only `2026-12-20` (Dhaka) must include `2026-12-19T19:00Z` (01:00 Dhaka Dec 20) and `2026-12-20T17:00Z` (23:00 Dhaka Dec 20), and exclude `2026-12-20T19:00Z` (01:00 Dhaka Dec 21).

All passed after the audit fixes.

**Note on naming:** in `/exam-history` items, `attempted` is set to total responses (including skipped), identical to `total_questions`. Accuracy uses the same denominator. This is internally consistent but `attempted` is usually read as `correct + wrong`; flagged as low severity, not changed to avoid breaking the contract.

---

## F. Security Findings

Severity reflects impact × likelihood in the current (fixed) working tree. "Fixed" = fixed during the implementation cycle or by this audit and re-verified at the level stated.

### Critical
- **None open.**

### High
| ID | Finding | State | Evidence / action |
| --- | --- | --- | --- |
| H-1 | `POST /api/v1/ai/chat` originally accepted any `sessionId` from the client and inserted messages into it with no ownership check (cross-user session write). | **Fixed** (prior cycle, verified by code review only) | `ai.service.ts` now resolves the session with `.eq('id', sessionId).eq('user_id', userId)`; an unowned/long/invalid id starts a fresh session. **No automated test** for this path (M-9). |
| H-2 | Client-side Supabase reads of `ai_chat_sessions` / `ai_chat_messages` rely entirely on authenticated RLS. The tables are not in the repo migrations, so their policies cannot be audited from the codebase and could not be tested (no authenticated JWT available). | **Open — must verify in staging** | Mitigated this audit: session list and delete now also filter `.eq('user_id', user.id)`. Message fetch is still `.eq('session_id', …)` and RLS-dependent. |
| H-3 | Frontend production build was **broken**: the previous change passed `shouldDehydrateQuery` directly in `persistOptions` (invalid option in `@tanstack/react-query-persist-client` v5) → `tsc` failed, `vite build` failed. The student app could not be released. | **Fixed this audit** | Moved to `dehydrateOptions.shouldDehydrateQuery` via `src/shared/lib/queryPersistence.ts`; typecheck, tests and production build pass. |

### Medium
| ID | Finding | State | Evidence / action |
| --- | --- | --- | --- |
| M-1 | UI still forced subject selection: the subject modal opened on mount and had no close control; input was disabled without a subject → "chat works without subject selection" not met in the UI. | **Fixed this audit** | Close (X) button, Escape closes always, input focus no longer requires a subject, send allowed with `subjectId: null`. |
| M-2 | Date-only `from`/`to` filters used UTC day boundaries while progress/trend buckets use Asia/Dhaka days → up to 6 h mismatch between `/progress` and `from`/`to` endpoints for the same named date. | **Fixed this audit** | `toRangeStartMs` / `toEndOfDayMs` use Dhaka calendar days; the loader pushes the same bounds into the query. Regression tests added (unit + loader). |
| M-3 | An unknown `subjectId` on `/ai/chat` set `ai_chat_sessions.subject_id` to a non-existent subject → FK violation → session not created, messages silently not persisted (client still shown a reply). | **Fixed this audit** | `resolveChatSubject` only persists/hints a subject when the row was found; regression test added. |
| M-4 | Agent final (budget-exhausted) turn pushed two consecutive `role:'user'` contents (`functionResponse` round + text instruction). Gemini requires user/model alternation → likely provider 400 on that path. | **Fixed this audit** | One user content per round; no-more-tools instruction carried in the functionResponse payload; alternation asserted by a regression test on all captured requests. |
| M-5 | Opening a session with zero messages kept the previous session's transcript on screen (`loadedMessages.length > 0` guard). | **Fixed this audit** | `hydratedSessionRef` hydration per session + messages cleared on open/new/subject change. |
| M-6 | Frontend axios timeout was 15 s while the backend agent budget is 25 s; multi-tool turns would be aborted client-side while the server still worked. | **Fixed this audit** | `sendChatMessage` uses `timeout: 35_000`. |
| M-7 | AI chat data is fetched directly from Supabase in the browser (not via the backend), so authorization depends on RLS rather than the API. | **Open (design)** | Acceptable if RLS is proven correct; otherwise move history reads to the backend. See H-2. |
| M-8 | `ai_chat_sessions`, `ai_chat_messages`, `ai_prompts_config` (and RLS policies for `exam_history*`) do not exist in `porokh-backend/supabase/migrations` — schema drift; the database cannot be reproduced from the repo. | **Open** | Needs a schema dump migration (only after approval; no DB change was made here). |
| M-9 | Session-ownership check in `ai.service.ts` and the authenticated HTTP path have no automated test. | **Open** | Staging must test with two real accounts. |
| M-10 | Prompt-injection defence is prompt-level only (grounding rules + `source:'student_database'` marker). No live red-team against Gemini. | **Open** | Staging red-team needed; output is never executed, only shown. |

### Low
| ID | Finding | State |
| --- | --- | --- |
| L-1 | `truncateResult` slices `items` without adjusting `total`/meta → the model sees an inconsistent total for large result sets. | Open (accepted) |
| L-2 | Subject/topic tie ordering has no secondary name sort → nondeterministic order for equal accuracy/responses. | Open |
| L-3 | `MIN_EXAMS_FOR_AVAILABLE` and `buildMeta(..., { examCount })` are never used by any caller (dead code); the prior doc's "<3 exams → insufficient_data" claim is false for the shipped code. | Open (documented) |
| L-4 | `createGeminiAgentModel` ignores `deps.tools` and always binds `TOOL_DECLARATIONS` — only matters for tests/custom registries. | Open |
| L-5 | `time_taken_sec` passes through `exam_history.time_taken` without unit verification. | Open (documented) |
| L-6 | Topics whose label row is missing are returned with `topic_name_bn/en: null` instead of being dropped (unlike `progress.metrics.ts`). | Open |
| L-7 | `/exam-history` `attempted` equals total responses incl. skipped; `skipped` is also reported separately (naming ambiguity). | Open (documented) |
| L-8 | `ai_chat_sessions.last_active_at` is not refreshed when a turn has no subject on an existing session. | Open |
| L-9 | In-process rate-limit buckets are per-instance; distributed counting only when Upstash is configured (existing platform behaviour). | Open (accepted) |

### Security tests actually executed

| Test | Level | Result |
| --- | --- | --- |
| Unauthenticated `GET /api/v1/student-intelligence/*` (9 endpoints) | RUNTIME-LOCAL | 401 on all 9 |
| Unauthenticated `POST /api/v1/ai/chat` | RUNTIME-LOCAL | 401 |
| Invalid JWT + attacker-supplied `user_id=simeone-else` query param | RUNTIME-LOCAL | 401, identity never read from query |
| Expired JWT | CODE only | Rejected by `supabase.auth.getUser` path; covered by existing `auth.security.spec` for invalid sessions (that file has 2 pre-existing failures, both unrelated) |
| Cross-user rows returned to the loader | MOCK | Foreign `user_id` row dropped; details queried only for own history ids; comparison with another user's history id yields 0 attempts |
| Identity args in tool calls (`userId`, `user_id`, `studentId`) | MOCK | Stripped; service always receives JWT `userId` |
| Malicious / invalid tool args (bad dates, enum, limits, >2 ids, mixed period) | MOCK | Rejected with structured `invalid_arguments`, service never called |
| Oversized chat message (>1200 chars) | MOCK | 400 (`err.status === 400`), never 500 |
| Over-long subject/session id (128+) | MOCK | Degrades to none/fresh session, no error |
| Tool failure / hanging tool / provider hang | MOCK | Safe error to model; turn deadline enforced (25 s default) |
| Tool budget exhaustion | MOCK | Forced no-tools final turn; still-calling model fails closed |
| Anon access to student tables (`profiles`, `exam_history`, `exam_history_details`, `questions`, `ai_chat_*`) | SCHEMA-LIVE | `42501` permission denied — no anon exposure |
| Authenticated RLS on `ai_chat_sessions` / `ai_chat_messages` | **NOT VERIFIED** | Requires a real student JWT |
| Database permission changes | — | None made (as required) |

---

## G. Test Results (commands, exit codes, counts)

All commands were executed on the InstaBox VM (`/data/workspace/ws`, synced byte-identically from the phone workspace). Node v22.23.5, npm 10.9.9. No live database, no live Gemini key.

### Backend (`porokh-backend`)

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 1 | `npx tsc --noEmit` (pre-audit state) | **0** | clean |
| 2 | `npx tsc --noEmit` (post-fix) | **0** | clean |
| 3 | `npm run build` (post-fix) | **0** | `dist/` emitted incl. `student-intelligence/*` |
| 4 | `npm test` (pre-audit state, with prior implementation) | **1** | 944 tests / 925 pass / **6 fail** / 13 cancelled |
| 5 | `npm test` (post-fix) | **1** | **956 tests / 937 pass / 6 fail / 13 cancelled** |
| 6 | `npx tsx --test src/features/student-intelligence/studentIntelligence.metrics.spec.ts src/features/student-intelligence/studentIntelligence.service.spec.ts src/features/ai/ai.agent.spec.ts` | **0** | **53 tests / 53 pass / 0 fail** |
| 7 | Clean HEAD worktree: `npx tsx --test src/features/auth/auth.security.spec.ts` | **1** | 19 tests / 17 pass / **2 fail** — proves those 2 failures pre-date the AI work |

Failing tests in run #5 (all pre-existing, none in Student Intelligence or AI files):
1. `src/features/access/access.http.spec.ts` — file-level failure (pre-existing, also in 2026-12-20 baseline log).
2. `src/features/admissions/admissions.http.spec.ts` — file-level failure (pre-existing).
3. `src/features/users/users.admin.http.spec.ts` — file-level failure (pre-existing).
4. `an active subscription is extended by the plan duration instead of duplicated` (`finance.payment.spec`, pre-existing).
5. `protected operations reject a suspended profile despite a valid issued token` (`auth.security.spec`) — **proven pre-existing at HEAD** (clean worktree run #7); caused by the `accountStateCache` added in commit 8956ea8 (2026-12-21).
6. `protected operations fail closed when account status cannot be verified` (`auth.security.spec`) — same cause.

Cancelled in run #5: 13 subtests in `src/lib/cache/cache.spec.ts`, `failureType: 'cancelledByParent'` ("Promise resolution is still pending but the event loop has already resolved") — pre-existing (present in the 2026-12-20 baseline log: 896 tests / 879 pass / 4 fail / 13 cancelled).

### Frontend (`porokh`)

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 1 | `npm run typecheck` (as received) | **2** | **2 errors**: `src/main.tsx(133)` `shouldDehydrateQuery` not in `PersistQueryClientOptions`; implicit `any` |
| 2 | `npm test` (as received) | **0** | 651 tests / 651 pass (no AI chat tests existed) |
| 3 | `npm run build` (as received) | **2** | fails at `tsc` step with the same errors |
| 4 | `npm run typecheck` (post-fix) | **0** | clean |
| 5 | `npm test` (post-fix) | **0** | **654 tests / 654 pass / 0 fail** (+3 new persister tests) |
| 6 | `VITE_API_URL=https://api.example.com VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npm run build` | **0** | `✓ built in 9.99s` (the first build attempt without `VITE_API_URL` failed by `vite.config.ts` design; dummy values were used only for build verification) |

### Runtime route probe (RUNTIME-LOCAL, dummy Supabase env, no database)

`node dist/server.js` on port 5055 with `SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY/GEMINI_API_KEY= dummy`:
- `GET /health` → **200**
- `GET /api/v1/student-intelligence/{profile,overview,exam-history,progress,subjects,topics,weaknesses,strengths,exam-comparison}` → **401** (all 9)
- `POST /api/v1/ai/chat` (no auth) → **401**
- `GET /api/v1/student-intelligence/overview?user_id=someone-else` with `Authorization: Bearer not-a-jwt` → **401** `{"success":false,"message":"Unauthorized: Invalid or expired token"}`

Server log showed expected `ENOTFOUND example.supabase.co` from background readiness checks — no database was available, so no data path ran.

### Not executed (explicitly)
- No live Gemini API call (no key).
- No authenticated request against the production database or backend (no service-role key, no student JWT).
- No browser / Android emulator UI test of the chat screen.
- No load/perf test of the 9 endpoints.
- No SQL migration run (`test:sql`) — no schema change was in scope.

---

## H. Fixed Issues (every modification)

### H.1 Transferred from the prior VM-only session into the phone repositories (not previously committed)
- Added Phase 1 feature: 9 endpoints, validation, metrics, service loader, routes, controller, 207-line unit spec.
- Added Phase 2 agent: 11 tool declarations + registry + `runAgentTurn` orchestrator + agent spec; rewrote `ai.service.ts` to use the agent with ownership/history/limits; `ai.controller.ts` now validates the message and no longer requires a subject; `app.ts` mounts the new router and adds it to the native-version allowlist.
- Phase 3 frontend changes: optional subject, `react-markdown` rendering with safe links, user-scoped query keys + state reset on account switch, i18n copy updates, and the (broken) persister exclusion.
- `porokh-backend/docs/AI-STUDENT-INTELLIGENCE.md` (prior implementation doc).

### H.2 Fixes made in this audit
1. **`porokh/src/main.tsx`** — replaced invalid `persistOptions.shouldDehydrateQuery` with `dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery }`. Unblocked `tsc` and the production build.
2. **`porokh/src/shared/lib/queryPersistence.ts`** (new) — pure `shouldPersistQuery` predicate excluding `aiChat*` queries from the plaintext localStorage snapshot.
3. **`porokh/src/shared/lib/queryPersistence.test.ts`** (new) — 3 regression tests; registered in `porokh/package.json` `test` script.
4. **`porokh/src/features/ai/pages/AIChatPage.tsx`**
   - subject modal can be dismissed (X button + Escape); input focus no longer requires a subject;
   - `fetchChatSessions(userId)` and `deleteChatSession(userId, sessionId)` filter by `user_id` (defense in depth);
   - `hydratedSessionRef` hydration guard so switching to an empty session clears the transcript and refetches do not wipe optimistic messages; clear messages on opening a session; reset on new chat / subject change / account switch / delete.
5. **`porokh/src/shared/i18n/messages.ts`** — added `ai.closeSubjectAria` (bn + en).
6. **`porokh/src/features/ai/services/aiService.ts`** — `/ai/chat` request timeout raised to 35 s (server agent budget is 25 s).
7. **`porokh-backend/src/features/student-intelligence/studentIntelligence.metrics.ts`**
   - date-only `from`/`to` now mean Asia/Dhaka calendar days (`toRangeStartMs`, corrected `toEndOfDayMs`); full ISO datetimes stay exact;
   - `meta.period` now populated on `/overview`, `/exam-history`, `/topics`, `/weaknesses`, `/strengths` (via `rangePeriod`), removed `as any`.
8. **`porokh-backend/src/features/student-intelligence/studentIntelligence.types.ts`** — `period` sides are `string | null` (partial ranges are represented honestly).
9. **`porokh-backend/src/features/student-intelligence/studentIntelligence.service.ts`** — loader pushes the same Dhaka-day bounds into the `exam_history` query (`fromIso`/`toIso`).
10. **`porokh-backend/src/features/ai/ai.service.ts`** — added pure `resolveChatSubject`; an unknown subject row is never written to `ai_chat_sessions.subject_id` (prevents FK failure that silently lost sessions/messages).
11. **`porokh-backend/src/features/ai/ai.agent.ts`**
    - `buildAgentHistory` returns `[]` when no user turn exists (previously `slice(-1)` could start history on a model turn);
    - appending the new message merges into a trailing user history content instead of creating consecutive user contents;
    - budget-exhausted final turn emits a single `user` content with `functionResponse` parts carrying the "answer now" instruction (no two consecutive user contents).
12. **Tests added**
    - `studentIntelligence.metrics.spec.ts` (+2): Dhaka-day date range boundaries; `meta.period` on filtered endpoints.
    - `ai.agent.spec.ts` (+4): final-turn role alternation + instruction; trailing-user history merge; no-user history dropped; `resolveChatSubject` (found/missing/blank).
    - `studentIntelligence.service.spec.ts` (new, 6 tests, fake Supabase): JWT-scoped history query; foreign row dropped; foreign history id cannot be compared; Dhaka bounds pushed to the query; profile exposes approved columns only; empty history → `no_data` / nulls.
    - `porokh/package.json` and `porokh-backend/package.json` updated to run the new specs.

### H.3 Documentation discrepancies found (prior doc not modified)
`porokh-backend/docs/AI-STUDENT-INTELLIGENCE.md` states things the code did not do at audit time:
- "Meta insufficient_data when <3 completed exams for summary/trend" — the shipped code uses `<10 responses` for overview/topics and **no** insufficient threshold for trend; `MIN_EXAMS_FOR_AVAILABLE` is unused.
- "Date-only `to` means end-of-day `Date.parse(to)+86399999`" — that was UTC end-of-day (fixed this audit to Dhaka).
- "statuses found in code: `in_progress`, `completed`, `fraud_detected`; no `cancelled` literal" — the production CHECK constraint allows `passed | failed | pending | fraud_detected`; `cancelled` does not exist.
- "No `global_leaderboard_cache` was found" — a `global_leaderboard_cache` table does exist in `database.type.ts` (leaderboard was skipped either way).
- Claims of verified production data (12 rows / 525 detail rows / 2 users / counter mismatch) could not be reproduced from this environment (see §E.2).

---

## I. Remaining Work / Production Blockers

### Required before staging sign-off
1. **Live Gemini smoke test** with a real `GEMINI_API_KEY`: plain question, one tool, parallel tools, sequential rounds, follow-up, Bangla and English, budget exhaustion, invalid args, provider timeout. Verify `FunctionCallingMode.NONE` final turn and `role:'user'` functionResponse acceptance against the real API.
2. **Authenticated database verification**: run the 9 endpoints against a real student account and recompute expected values by hand from `exam_history` / `exam_history_details` (totals, correct/wrong/skipped, accuracy, subject/topic stats, trend deltas, comparisons, study activity). Confirm the reported counter-vs-detail mismatch handling on real rows.
3. **RLS verification on `ai_chat_sessions` / `ai_chat_messages`** with two student accounts (list/read/delete another user's session id must fail). If messages RLS is not strict, move message history behind the backend.
4. **End-to-end UI check** on web + Android WebView: send without a subject, subject modal open/close/Escape, switch sessions, switch accounts, reload (confirm logs absent from localStorage), markdown rendering, retry on failure, 35 s timeout path.
5. **Schema parity**: add migrations (or a schema dump) for `ai_chat_sessions`, `ai_chat_messages`, `ai_prompts_config` and their RLS policies so the repo reproduces production. Requires approval for any DB change.
6. **Fix the 6 pre-existing failing backend tests** (access/admissions/users http specs, finance subscription, 2 auth account-status tests blocked by `accountStateCache`).

### Recommended before production
7. Add automated tests for `ai.service` session ownership and message persistence (fake Supabase), and for the authenticated HTTP layer of the 9 endpoints.
8. Align `progress.metrics.ts` and Student Intelligence completion rules, or document the difference in the UI (dashboard may include in-progress rows that the AI excludes).
9. Live prompt-injection red-team (title/topic names containing instructions, "ignore previous rules", fake system messages in exam titles).
10. Decide `attempted` semantics in `/exam-history` (currently equals total responses incl. skipped).
11. Add deterministic tie-breaking for subject/topic sorts; remove or wire `MIN_EXAMS_FOR_AVAILABLE`.
12. Consider moving chat history reads/writes fully behind the backend (then RLS is no longer the only boundary).
13. Observability for agent turns (tool latency/error counts, token usage already stored per assistant message).
14. Update `porokh-backend/docs/AI-STUDENT-INTELLIGENCE.md` to correct the claims listed in §H.3 (not edited here to avoid rewriting prior documentation).

---

## J. Production Readiness Decision

### Decision: **READY FOR STAGING** (NOT ready for production)

**Why staging, not production:**
- All three phases are implemented and the code compiles and builds: backend `tsc --noEmit` exit 0, `npm run build` exit 0; frontend `tsc --noEmit` exit 0 and `vite build` exit 0 (the frontend build was **broken** on arrival and was fixed in this audit).
- All new-feature tests pass: 53/53 backend tests across the metrics, loader and agent specs; 654/654 frontend tests including 3 new persister tests.
- Security boundaries that can be checked without credentials hold: all 9 endpoints and `/ai/chat` return 401 unauthenticated; an invalid JWT with a client-supplied `user_id` is rejected; the loader drops foreign rows even if returned; tool arguments cannot carry identity; tool failures never leak raw errors; anon has no access to any student table.
- The feature requirements that were clearly missing or wrong were fixed: UI no longer forces subject selection, the frontend build works, Dhaka date filtering is consistent, unknown subject ids no longer lose sessions, and the agent's final turn respects Gemini's role alternation.

**Why not production:**
- **Zero live integration evidence.** No Gemini API call has ever been made from this code path, and no authenticated query has ever hit the production database. Every backend test uses a fake model and/or fake Supabase; every "working" claim in Phase 1/2 is therefore code-level + mocked.
- **Real-data accuracy is unverified.** The task's central accuracy requirement (compare endpoint values against independently queried Supabase records) could not be performed: the only available credential is the anon key, which receives `42501` on all student tables. The prior agent's production snapshot is an unverified claim.
- **Authenticated RLS on the chat tables is unaudited and unrepresentable from the repo** (no migrations for `ai_chat_*`), and the frontend reads chat history directly from Supabase, so a permissive policy would be a cross-user data leak.
- **Six pre-existing backend tests fail** (two proven pre-existing at HEAD via a clean worktree; four already failing in the 2026-12-20 baseline), plus 13 cancelled cache tests. They are unrelated to this feature but mean the suite is not green.
- **UI was not run in a browser or Android build** during this audit.

**Exit criteria from staging to production:** complete items 1–6 of §I (live Gemini smoke test, authenticated DB accuracy verification, two-account RLS test, end-to-end UI check, schema/RLS migrations committed, pre-existing failing tests fixed), then re-run the full backend and frontend suites and record the results.

---

*Report generated without any deployment, push or commit. No secrets or personal student data are included. All figures in §G come from commands actually executed during this audit; items marked NOT VERIFIED were not executed and are not claimed.*
