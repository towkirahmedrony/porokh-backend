# APK distribution

One Android APK, one canonical location, three surfaces:

```
GitHub Actions (signed release build)
        │  scripts/publish-apk.sh
        ▼
Supabase Storage   porokh-apk / releases/latest/Porokh.apk
        │  public read                 ▲ upload / replace / delete
        ▼                              │
Marketing website (public)      Admin panel → Backend admin API
GET /api/v1/releases/latest     /api/v1/admin/releases/apk
```

## Storage and database

- Bucket `porokh-apk`, public read only, 100 MiB limit, APK/octet-stream/zip
  MIME types. There is deliberately **no** insert/update/delete policy: the
  anon and authenticated roles can never write to it.
- Canonical object `releases/latest/Porokh.apk`. The path is a constant in
  `src/features/releases/releases.constants.ts` and in
  `porokh/scripts/publish-apk.sh`; clients never supply a path.
- Table `public.apk_release`: exactly one row (`id = 1`) describing the
  current file (`version_name`, `version_code`, `original_filename`,
  `file_size`, `sha256`, `released_at`, `published_by`). RLS is enabled with no
  policies, so only the service role can read or write it. No row means no APK
  is published.

Migration: `supabase/migrations/20261128120000_apk_release.sql`.
Rollback: `supabase/rollbacks/20261128120000_apk_release.down.sql`.

Migration: `supabase/migrations/20261130120000_apk_release_history.sql`
(append-only audit trail; see "Release history" below).

## API

Public (no auth):

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/v1/releases/latest?platform=android` | `200` with release metadata and `downloadUrl`; `404` with `{ available: false }` when nothing is published; `400` when `platform` is not `android` |
| `GET` | `/api/v1/releases?platform=android&limit=20` | `200` with `{ platform, releases[] }`, newest first; `400` on an unsupported platform or a `limit` outside 1–100 |

`platform` is optional on both and defaults to `android`, so the plain URL keeps
working. It is validated first: asking for a platform that does not exist is a
caller mistake, which must not be reported as "nothing published".

Admin (`requireAuth` + `rbacGuard(['admin','super_admin'])` +
`settings.manage` permission):

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/v1/admin/releases/apk` | Current release, or `{ available: false }` |
| `POST` | `/api/v1/admin/releases/apk?version_name=&version_code=&filename=` | Raw APK body (`Content-Type: application/vnd.android.package-archive`); uploads, replaces, verifies, then writes metadata |
| `DELETE` | `/api/v1/admin/releases/apk` | Removes the stored object, then the release row |

Validation on upload: ZIP structure plus `AndroidManifest.xml` and
`classes.dex`, ≤ 100 MiB, `.apk` filename, `version_name` like `1.2.3`,
positive integer `version_code`. The browser-supplied MIME type and filename are
never trusted as the storage path.

Replacement safety: the object is uploaded with `upsert` in a single request
(the previous file keeps serving until it succeeds), then read back from Storage
by size before the metadata row is written. A failed upload leaves both the old
file and its metadata untouched.

Deletion order: object first, then the row. If Storage refuses, the release is
left whole and the caller gets `502`.

## Required configuration

### GitHub Actions — `towkirahmedrony/porokh` repository secrets

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` (falls back to `VITE_SUPABASE_URL`, which already holds the same URL) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key (server-side only) |

Without them the publish step fails with an explicit `::error::` naming the
missing secret; the APK build itself is unaffected. The key is used in the
workflow only and is never printed, written to `.env.local`, or uploaded as an
artifact.

### Render (backend)

No new variables. The feature reuses `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`, which the service already needs.

### Vercel (marketing website)

| Variable | Value |
|---|---|
| `POROKH_API_URL` | Backend origin, e.g. `https://porokhbd.onrender.com` (with or without `/api/v1`). Optional: `NEXT_PUBLIC_API_URL` is still read, and with neither set the handler falls back to the public backend origin the Android app uses. |

The browser never calls the backend directly. It calls this site's own
`/api/app-release/latest` (`src/app/api/app-release/latest/route.ts`), which
fetches the release on the server and normalises the answer:

- backend `404` → `200` with `data.available: false` (a real answer);
- backend unreachable, a non-2xx status, or a non-JSON body → `503`, which the
  page renders as its retry state rather than a dead download link;
- a successful answer is cached for 60s per server instance, so the Render cold
  start is paid by one visitor instead of every visitor.

This indirection is deliberate. The previous design read `NEXT_PUBLIC_API_URL`
in the browser; that value is inlined at build time, and when it was missing
from the deployment the whole feature silently failed — no request was made at
all and every visitor saw "download information unavailable". A server-side
variable is read per request and can be corrected without a rebuild, and the
relative URL cannot rot when the site moves to a new domain.

Because the request is same-origin, the website needs no CORS allowance for this
feature. A custom domain still has to be in the backend's `CLIENT_URL` for any
other browser-side call.

### Admin panel

No new variables; it calls the backend through the existing `VITE_API_URL`.

## Publishing behaviour

`porokh/.github/workflows/build-apk.yml` publishes after the signed APK has been
verified and uploaded as a workflow artifact, and only for `main` pushes and
manual dispatches. `android.yml` (debug builds) never publishes.

`publish-apk.sh`:

1. validates the file is an APK and within the size limit;
2. reads `versionName` / `versionCode` from `android/app/build.gradle`
   (overridable by arguments);
3. uploads to the canonical object with `x-upsert: true`;
4. downloads the public URL and compares SHA-256;
5. upserts `apk_release` and reads it back to compare version, size and hash;
6. writes a summary to `$GITHUB_STEP_SUMMARY`.

Re-running the job is idempotent: the same object and the same row are
overwritten with identical values.

## Release history

`apk_release_history` is an append-only audit trail: one row per published
build, with version, version code, filename, size, SHA-256, when it was published
and by whom.

Rows are written by a trigger on `apk_release` rather than by the callers, so
neither the admin API nor the GitHub workflow can forget to record a release, and
a history row can never disagree with the current one. The trigger inserts with
`ON CONFLICT (version_name, version_code, sha256) DO NOTHING`, so re-running a
publish of an identical build — a retried workflow, or an admin re-uploading the
same file — does not create a second row.

What is deliberately **not** kept is a copy of each historic APK file. The bucket
holds one canonical object that a publish replaces, so a superseded build cannot
be downloaded again: an old APK that stays installable is a permanently reachable
old bug. History therefore answers "what shipped, when, with which checksum",
and never hands out an old download. The endpoints reflect that: history entries
carry no `downloadUrl`, and `isLatest` marks the one build `/latest` serves.

Access matches `apk_release`: RLS on, no policy, no grants to `anon` or
`authenticated`, so the public can only read history through the backend. The
admin panel's "Release history" card reads the same public endpoint.
