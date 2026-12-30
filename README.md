# ParaPoth Backend

Express + TypeScript API for the ParaPoth exam platform. Deployed on Render.

## Scripts

```bash
npm run dev      # tsx watch src/server.ts
npm run build    # tsc
npm start        # node dist/server.js
npm test         # node:test specs (tsx)
```

## Configuration

All configuration is supplied through environment variables. A complete
template lives in [`.env.example`](.env.example); copy it to `.env` for local
development and never commit the result.

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase project credentials. The service role key is server-only. |
| `CLIENT_URL` | Extra allowed browser origins, comma separated. Firebase Hosting origins are always allowed in production. |
| `EXAM_SUBMIT_GRACE_MS` | Submission grace window in milliseconds (default `30000`, max `600000`). |
| `PORT`, `NODE_ENV` | Runtime port and mode. |
| `FIREBASE_*` | Firebase Admin credentials for push notifications. |
| `CLOUDINARY_*` | Media uploads. |
| `SMTP_EMAIL`, `SMTP_PASSWORD` | Outbound email. |
| `KADO_API_KEY` | Kado, the only AI provider for the student Exam Assistant. |
| `KADO_IDENTIFIER_SECRET` | Server-side HMAC secret for the per-student `safety_identifier` (empty = `KADO_API_KEY`). |
| `GEMINI_API_KEY` | Embedding fallback only when `GEMINI_EMBEDDING_API_KEY` is empty. |
| `GEMINI_EMBEDDING_API_KEY` | Question embeddings. |
| `EXTRACTION_GEMINI_API_KEY` | AI Question Importer extraction, from its own Google Cloud project. |
| `EXTRACTION_GEMINI_MODEL` | Optional extraction model override (default `gemini-3.8-flash`). |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Optional Upstash cache and shared rate-limit counters. Empty = Supabase-only. |

### AI provider isolation

The student Exam Assistant (tutor chat and question explanations) runs on
**Kado only** — `POST https://api.kado.so/v1/chat/completions`, model `kado` —
through `features/ai/ai.kado.ts`. Gemini is never a fallback for it: a Kado
failure returns an error to the student instead of switching provider.

- `KADO_API_KEY` is read only by `features/ai/ai.kado.ts` and stays on the
  server. It must never appear in `porokh`, `porokh-admin`, the APK or a
  `VITE_` variable.
- Every request carries a `safety_identifier`: HMAC-SHA256 of the authenticated
  Supabase user id with `KADO_IDENTIFIER_SECRET` (`usr_` + 32 hex). No email,
  phone number or raw user id is sent. Keep the secret fixed so one student
  keeps one id across devices and sessions.
- Built-in web search is **enabled** (no `x-kado-web-search` header): Kado's
  model decides when a question needs current information. The system prompt in
  `ai.agent.ts` keeps textbook explanations and static MCQs search-free, and asks
  for real source URLs with no invented citations.
- Images (question photos, MCQ screenshots, handwritten notes) travel as an
  `image_url` content part holding an inline base64 data URL — the only format
  Kado accepts; remote URLs are rejected. `features/ai/ai.images.ts` enforces
  JPEG/PNG/WebP, magic bytes, 1 MB per image, 2 images per turn and the 2 MiB
  request body cap before anything reaches Kado. The browser downscales large
  photos to fit. Each validated photo is also uploaded to Cloudinary
  (`porokh_chat/<userId>`) and its durable URL is saved on the user message row
  (`ai_chat_messages.images`) so reopening a thread renders the photo; the
  `[image]`/`[ছবি]` text marker stays as the history fallback.
- `EXTRACTION_GEMINI_API_KEY` serves question extraction and is read only by
  `features/ai/ai.extract.provider.ts`. It must come from a separate Google
  Cloud project so importer traffic cannot exhaust anything else.

#### Kado error handling

| Kado status | What the student gets |
| --- | --- |
| 400 | `400` — shorten the question and try again |
| 401 / 403 | `503` — the key or workspace is wrong; never `401`, because the app signs a 401 out |
| 413 | `413` — request too large |
| 429 `workspace_daily_user_limit` | `429` — new students' daily slots are full, try after 00:00 UTC |
| 429 `workspace_managed_allowance_reached` | `429` — managed service paused for today |
| 429 daily/token quota | `429` — this student's daily limit is used up |
| 429 rate/concurrency | `429` — too many questions at once; retried once when `Retry-After` is short |
| 502 / 503 / timeout | one retry with 1 s then 2 s backoff, then `503` |

Quota 429s are never retried and a long `Retry-After` is never waited out
inside the request.

#### Render

Add `KADO_API_KEY` (and `KADO_IDENTIFIER_SECRET`) to the service's Environment
in the Render dashboard, then redeploy; the build is still `npm run build`
(`tsc`) and the start command `npm start`. A missing key surfaces as a `503`
for students and a `Missing environment variable: KADO_API_KEY` line in the
server log — there is no fallback provider.

When the extraction key is missing the endpoint answers `503` with
`EXTRACTION_NOT_CONFIGURED`; it never borrows the assistant key. Extraction runs
on `EXTRACTION_GEMINI_MODEL` (default `gemini-3.8-flash`, a free-tier vision
model) with its own prompt, plain-text output, validation and per-user rate
limit.

## AI Question Importer API

The importer has three responsibilities, and only the last one touches the
database:

1. `POST /api/v1/ai/extract-questions` accepts mixed sources and returns the
   canonical Structured Plain Text. Original files never reach this API: CSV,
   TXT and PDF pages are read in the browser, and scanned pages arrive as
   inline page images.
   ```json
   { "sources": [ { "source_id": "p1", "file_name": "paper.pdf", "kind": "text", "text": "..." } ] }
   ```
   Response data: `{ model, plain_text, question_count, sources, warnings }`.
2. `POST /api/v1/content/questions/parse-text` validates plain text and returns
   `{ questions, errors, warnings, counts, reference_checks }` without writing.
3. `POST /api/v1/content/questions/import-text` accepts
   `{ text, subject_id, chapter_id, topic_id?, dry_run?, source_label? }`, parses
   it with the same parser, adds the curriculum ids, then reuses the existing
   import service (validation, duplicate detection, reference resolution and
   Supabase insert). Response: the normal import result plus `parse`.

All three require `admin`, `editor` or `teacher` plus the
`questions.manage` permission. Question JSON from the model is no longer part of
this workflow; the existing `/content/questions/import` JSON contract remains
for the admin panel.

### Duplicate pre-check (mandatory)

Before any insert the import service sends every question of the paper in ONE
call to `check_question_duplicates(p_items)` (chunked at 200 items). The result
decides each question:

- `new` — inserted.
- `exact_duplicate` — skipped; `existing_question_id` carries the canonical id so
  the caller can link the paper to it instead.
- `same_stem_diff_options` — returned as `needs_review`; neither inserted nor
  skipped until a human decides.
- `no_text` — reported as invalid (empty stem).

Every response (dry run included) carries `duplicate_report`
(`N new, X exact duplicates, Y same-stem-different-options, Z malformed` plus
the existing ids). A residual SQLSTATE `23505` from
`trg_questions_content_identity_guard` is resolved from its
`canonical_question_id` DETAIL. Details:
[`docs/QUESTION_IMPORT_DUPLICATE_PRECHECK.md`](docs/QUESTION_IMPORT_DUPLICATE_PRECHECK.md).

### `EXAM_SUBMIT_GRACE_MS`

A student's browser submits automatically when the countdown reaches zero. That
request can reach the API slightly after `deadline_at`, so claiming an attempt
for **submission** accepts a short grace window. Invalid values fall back to the
default instead of failing the request.

The grace applies only to submission claiming. Draft autosave, resume and
starting a new attempt remain strictly bounded by the authoritative deadline.

## Exam attempt lifecycle

- Attempts live in `exam_progress` and are server-owned: the browser has no
  table privileges, only the backend service role reads or writes them.
- A student may take a specific exam only once. The API returns
  `409` with `code: "ALREADY_ATTEMPTED"` and `details.exam_history_id`; a
  database trigger (`P0409`) enforces the same rule under concurrency.
- A background sweeper runs every five minutes and marks attempts past
  `deadline_at + EXAM_SUBMIT_GRACE_MS` as expired.
- `exam_history.status` accepts `passed`, `failed`, `pending` and
  `fraud_detected`.

## Push notifications (Firebase Cloud Messaging)

Push is FCM only. The backend writes the notification row and then sends to the
FCM registration tokens in `public.user_devices`; there is no third-party push
provider in the path and no per-device token on any client response.

### Configuration

| Variable | Purpose |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Firebase project that owns the Android app. |
| `FIREBASE_CLIENT_EMAIL` | Service-account client email from the private key JSON. |
| `FIREBASE_PRIVATE_KEY` | Service-account private key, `\n` escapes preserved. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional single-variable form; overrides the three above. |

Missing credentials do not crash the server: push is reported as
`fcm_not_configured` in the notification row's `push_error` and every other
feature keeps working.

### Delivery contract

- `src/config/fcm.ts` batches at FCM's 500-token limit, retries only transient
errors with exponential backoff, and classifies per-token failures.
- Tokens FCM reports as `registration-token-not-registered`,
`invalid-registration-token`, `invalid-argument` or `mismatched-credential` are
removed from their device row (`fcm_token = NULL`); the row itself survives so
the security history and the "new device login" dedupe stay intact.
- `notifications.total_sent` is *devices FCM accepted*. It is not a delivery
receipt, so the API exposes no delivery or open rate; taps come from the client's
read acknowledgement (`total_clicks`).
- Scheduled sends are claimed with a compare-and-set on `push_attempts`, so two
workers cannot send the same row twice.

### Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/v1/notifications/device-token` | Registers `{device_id, fcm_token, platform, device_name?}` for the bearer's user. |
| `DELETE` | `/api/v1/notifications/device-token` | Deactivates this installation on sign-out or account switch. |
| `GET` | `/api/v1/notifications/campaigns` | Admin notification history with status and counts. |
| `POST` | `/api/v1/notifications/campaigns` | Create (draft), schedule or send immediately. |
| `POST` | `/api/v1/notifications/campaigns/:id/send` | Send or retry a stored notification. |
| `POST` | `/api/v1/notifications/campaigns/:id/retry` | Retry a failed send (3 attempts max). |

Admin routes require `admin` plus `USER_MANAGE`; audience resolution and token
lookup happen server-side, so a request cannot address arbitrary users.

## Optional Redis acceleration

Upstash Redis is a disposable cache and a best-effort distributed rate-limit
counter. Supabase stays the source of truth and no request depends on Redis.
Leave `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` empty and the app
runs exactly as before; removing them later disables the layer with no code
change. Design and failure behaviour: [`docs/UPSTASH_CACHE.md`](docs/UPSTASH_CACHE.md).

Admin-only telemetry (never on `/health`):

```
GET /api/v1/system/cache-stats
```

## Migrations

`supabase/migrations/` is a history mirror of the live project. Files are
committed for provenance and are **not** applied automatically.
