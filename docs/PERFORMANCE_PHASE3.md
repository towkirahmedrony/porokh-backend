# Phase 3 — performance and database load (measured)

Project: Porokh student app (`porokh`), backend (`porokh-backend`), admin (`porokh-admin`).
Database: Supabase `hugqmqjxkxpnvyqedtrx` (Singapore).
Everything below was measured on that project; nothing is an estimate unless it says so.

## 1. Before (baseline)

Measured with `EXPLAIN (ANALYZE)` as a real authenticated student (HSC profile,
`set local role authenticated` + JWT claim), and with `vite build` for the bundle.

### Database RPCs

| RPC | What the app does with it | Time |
| --- | --- | --- |
| `get_admission_hub_catalog()` | past-paper catalog (home, unit, paper) | 69-72 ms warm, **6.0 s** on the first call after a cold start |
| `get_question_bank_facets(...)` | filter sheet counts on every bank screen | **2 600-2 900 ms** |
| `get_question_bank_hub(mode)` | question-bank home cards | **620-650 ms** (5.8 s cold) |
| `get_student_question_bank_v3(...)` | one page of 20 questions | **445-462 ms** |
| `get_question_bank_papers(...)` | paper list | 0.9 ms |
| `get_admission_unit_hub(...)` | unit screen | 9 ms |

Cause found by direct measurement: `_qb_base` — the shared base query behind all
of the above — spends ~430 ms per call, and `get_question_bank_facets` calls it
**six times** (once per facet, each with its own `p_ignore`).

### App bundle

| Asset | Size |
| --- | --- |
| entry `index-*.js` | **1 464 kB** (gzip ~430 kB) |
| `lottie-web` inside the entry | **611 kB** of source |
| `katex` inside the entry | **607 kB** of source |
| `dist/` total | 6.1 MB |

`lottie-web` was in the entry because the shared `EmptyState` imports it and
`AppRoutes` imports `EmptyState`; `katex` was in the entry because the eagerly
imported History tab → `ExplorerCard` → `QuestionText` → `MathDisplay` imports
`react-katex`.

## 2. What changed

### App (`porokh`)

| File | Change |
| --- | --- |
| `src/shared/components/media/LazyLottie.tsx` + `LottiePlayer.tsx` | `lottie-react` behind a dynamic import; empty states keep their box size while it loads |
| `shared/…/EmptyState.tsx` (×2), `history/…/EmptyState.tsx`, `PublicProfile.tsx` | use `LazyLottie` |
| `src/shared/components/content/KatexMath.tsx` + `MathDisplay.tsx` | KaTeX behind a dynamic import; the raw formula shows until it arrives |
| `src/shared/lib/imageUrl.ts` (+ test) | Cloudinary URLs get `f_auto,q_auto,w_720` (capped to 1600 px); everything else untouched |
| 7 question-card components | use `optimizeQuestionImage`, plus `loading="lazy" decoding="async"` |
| `.github/workflows/{android,build-apk}.yml` | pass the optional `VITE_CONTENT_BASE_URL` variable |

### Bundle after

| Asset | Before | After |
| --- | --- | --- |
| entry `index-*.js` | 1 464 kB | **731 kB** (gzip 214 kB) → −50 % |
| `LottiePlayer-*.js` | (in entry) | 312 kB, lazy |
| `KatexMath-*.js` | (in entry) | 264 kB, lazy |
| `dist/` total | 6.1 MB | 6.0 MB |

### Database (`porokh-backend/supabase/migrations/20261227120001_question_bank_facets_single_pass.sql`)

`get_question_bank_facets` now shares one `_qb_base` scan between the six facets.
A facet still ignores its own selection — a second scan runs only when that
selection is actually set — so the numbers it returns are identical.
Expected: one `_qb_base` call per filter sheet instead of six (≈ −2.1 s).

**Not applied yet** — database changes need approval.

### Tried and rejected

Replacing the `v_question_levels` view join in `_qb_base` with
`EXISTS` + a lateral aggregate looked 8× faster in a micro-benchmark, but
measured on the real function it was **not** faster (v3: 548 ms vs 462 ms,
hub: 660 ms vs 620 ms, facets: 2 935 ms vs 2 600 ms). The migration was dropped.

## 3. Verified

* `tsc --noEmit` clean in `porokh` (VPS).
* `r2ContentService` 10/10, `imageUrl` 5/5, question-bank suites 35/35.
* Bundle rebuilt and measured before/after on the VPS.
* Android: `capacitor.config.ts` has no `server.url`, and the APK workflow runs
  `npm run build` then `cap sync android`, so the app loads the bundled `dist`,
  never the deployed website.

## 4. Still open

| Item | Status |
| --- | --- |
| `get_question_bank_facets` migration | awaiting approval |
| `get_question_bank_hub` 650 ms | follows `_qb_base`; needs a deeper rewrite |
| `get_student_question_bank_v3` 450 ms | same root cause |
| Precomputed paper/question counts | would need a count table + triggers; only worth it once the catalog is no longer 70 ms warm |
| Duplicate requests | none found: `useBankTaxonomy` and `useQuestionBank` share the `['question-bank','filters']` key, so React Query issues one request |
