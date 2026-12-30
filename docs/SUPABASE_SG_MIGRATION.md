# Supabase Mumbai → Singapore migration (2026-12-26)

Moved the database + storage + edge functions from the old Mumbai project
(`pbswsbfcmztmbcqnuqny`, `ap-south-1`) to a new Singapore project
(`hugqmqjxkxpnvyqedtrx`, `ap-southeast-1`, org ParaPoth, free tier, $0) so the
backend, DB and cache sit in one region.

## Done

- Schema: 150 tables, 207 functions, 252 policies, 521 constraints, 9 views,
  1 materialized view, 10 sequences, 1 enum, 427 indexes, 100 triggers
  (incl. the two `auth.users` triggers `on_auth_user_created` and
  `on_auth_user_email_changed`).
- RLS enabled on the same 141 tables; table/function/sequence grants were
  stripped from the new project and re-applied from the old project
  (`anon` on `public.questions` returns `42501`, exactly as before).
- Data: `questions` 27329, `exam_paper_questions` 43266, `topics` 342,
  `exam_papers` 538, `profiles` 4, `auth.users` 4, storage buckets 4,
  storage objects 14 (including `porokh-apk/releases/latest/Porokh.apk`).
- Extensions: `vector`, `pg_trgm`, `hypopg`, `index_advisor`, `pg_cron`
  added (the rest were already present).
- Edge functions deployed: `secure-login`, `sms-webhook` (`verify_jwt=true`,
  they only need the auto-provided `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`).
- GitHub secrets in `towkirahmedrony/porokh` updated:
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- `porokh-admin/.env` updated to the new URL + anon key.
- The old project was left running for rollback; its database password was
  rotated (the new one is kept outside the repo, in `~/.porokh-secrets/`).

## Still manual (needs dashboard access)

1. Render service `parapoth-backend` env vars: `SUPABASE_URL`,
   `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
2. Vercel env vars for `porokh` and `porokh-admin`: `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY`, then redeploy.
3. Publish a new OTA/APK build [(Capgo OTA channel)] so installed apps move to
   the new project.
4. Upstash free plan allows one database: delete `porokhbd` (us-west-2, cache +
   rate-limit only) and create a new one in `ap-southeast-1`, then set
   `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` in Render.

## Verify after cutover

- `curl -s -o /dev/null -w "%{http_code}" $API_URL/api/v1/...` (where `API_URL` is
the deployed backend origin)
- Watch Render logs for Supabase errors.
- Once verified, the old project can be paused.
