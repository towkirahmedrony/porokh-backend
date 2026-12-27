# Static content on R2 (Phase 2)

Free, published, non-live exam papers are published as immutable JSON files in
Cloudflare R2 and served through the `porokh-content` Worker on `workers.dev`.
The question bank and the offline download read from those files instead of
running a question-bank RPC per paper view.

## What goes public

| Rule | Where it is enforced |
| --- | --- |
| `is_published = true` | `isPubliclyCacheable` (`r2.payload.ts`) |
| `is_premium = false` | same, plus premium is inherited from subject/chapter/topic and those questions are dropped |
| not `scheduled`, not `live` | derived with `deriveExamStatus` — an open window or a closed window qualifies |
| question `status = 'published'`, `is_active`, not deleted | question read in `r2.publisher.ts` |

Anything that fails the rule is **removed** from the cache on the same call, so a
paper that becomes premium, unpublished or live cannot stay readable by URL.
Answer flags (`isCorrect`) never appear in the payload: they move to a separate
`answers` array, exactly like the student RPC does.

## Layout

```
manifest.json                        small index of every published paper
papers/<paperId>/<revision>.json     one paper: meta + RPC-shaped rows + answers
```

`<revision>` is a content hash (first 16 hex of the sha256 over the payload), so
an edit produces a new URL and the old revision is deleted.

## Worker routes

| Method | Path | Auth |
| --- | --- | --- |
| GET/HEAD | `/v1/manifest.json` | public, `max-age=60` |
| GET/HEAD | `/v1/papers/<id>/<revision>.json` | public, immutable |
| GET | `/v1/ping` | public |
| GET | `/v1/admin/state` | `x-content-token` |
| PUT | `/v1/admin/paper` | `x-content-token` |
| DELETE | `/v1/admin/paper/<id>` | `x-content-token` |
| POST | `/v1/admin/prune` | `x-content-token` |

CORS is an allowlist inside the Worker: the app origins (pages.dev, vercel.app,
Firebase hosting), the admin panel, the Capacitor WebView origins
(`https://localhost`, `capacitor://localhost`) and localhost dev. `ALLOWED_ORIGINS`
on the Worker can extend it without a redeploy of the app.

## Environment

| Where | Variable | Value |
| --- | --- | --- |
| Render backend | `CONTENT_WORKER_URL` | `https://porokh-content.towkirahmed546.workers.dev` |
| Render backend | `CONTENT_WORKER_TOKEN` | the Worker's `CONTENT_TOKEN` |
| Vercel / Cloudflare Pages (app) | `VITE_CONTENT_BASE_URL` | same Worker URL |
| Worker | `CONTENT_TOKEN` | secret binding |
| Worker | `ALLOWED_ORIGINS` | optional extra origins, comma separated |

No R2 key exists outside the Worker's binding.

**Feature switch:** with `CONTENT_WORKER_URL`/`CONTENT_WORKER_TOKEN` unset the
backend publishes nothing (every call returns `cached-disabled`). With
`VITE_CONTENT_BASE_URL` unset the app skips the Worker entirely and reads from
Supabase exactly as before.

## When files change

| Admin action | Effect |
| --- | --- |
| publish / unpublish | `publishPaperToContentCache` — writes or deletes the file and updates the manifest |
| edit paper (title, questions, marks, premium, window) | same, with a new revision |
| delete paper | `removePaperFromContentCache` |
| edit / delete a question | every paper containing it is re-published |
| one-time backfill | `POST /api/v1/content/static-cache/sync` (admin button "Sync public cache") |

All of it is best-effort: a Worker outage is logged and never fails the admin
action, and the sync endpoint repairs the manifest afterwards.

## Free-tier budget

* Workers free plan: 100 000 requests/day. Publishing is a handful of calls per
  admin action; reads are one manifest request per device per 5 minutes plus one
  request per paper, both edge-cached.
* R2 free plan: 10 GB storage, 1M Class A + 10M Class B operations per month.
  A paper payload is a few hundred KB at most.

## Rollback

1. Client only: remove `VITE_CONTENT_BASE_URL` from the app deployment and
   redeploy. Every read falls back to Supabase.
2. Backend only: remove `CONTENT_WORKER_URL` / `CONTENT_WORKER_TOKEN` on Render.
   Publishing becomes a no-op; existing files stay but nothing new is written.
3. Full: delete the Worker `porokh-content` (and the `porokh-content` bucket).
   The app never requires it.
