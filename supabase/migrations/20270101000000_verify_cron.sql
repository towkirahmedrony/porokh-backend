-- APPLIED 2026-12-29. Turns the pipeline on: enables pg_net and calls the
-- verify-questions Edge Function every 12 seconds (live value; the function's
-- own tick_interval_seconds gate decides how often work really runs).
--
-- Two Vault secrets must exist first (the secret equals the Edge Function's
-- VERIFY_FUNCTION_SECRET). They were written by the function itself via
-- verify_store_cron_secret(p_secret, p_url) so the secret never sits in a file.
--
-- The function itself enforces tick_interval_seconds, the per-key rate limit
-- and the cost cap, so a 10 s cron is only a driver, not a rate.

create extension if not exists pg_net;

create or replace function public.verify_store_cron_secret(p_secret text, p_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from vault.secrets where name in ('verify_function_secret', 'verify_function_url');
  perform vault.create_secret(p_secret, 'verify_function_secret');
  perform vault.create_secret(p_url, 'verify_function_url');
end;
$$;
revoke all on function public.verify_store_cron_secret(text, text) from public, anon, authenticated;
grant execute on function public.verify_store_cron_secret(text, text) to service_role;

-- 1. Tick the Edge Function. timeout_milliseconds stays under pg_net's 60 s
--    cap; the function's own TICK_BUDGET_MS is 50 s.
select cron.schedule(
  'verify-questions-tick',
  '12 seconds',
  $cron$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'verify_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-verify-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'verify_function_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $cron$
);

-- 2. Rebuild the queue on schedule: new questions enter, edited questions
--    (content_fingerprint changed) are re-queued, priorities are refreshed.
select cron.schedule(
  'verify-questions-refill',
  '*/15 * * * *',
  $cron$ select public.refill_verify_queue(); $cron$
);

-- Rollback:
--   select cron.unschedule('verify-questions-tick');
--   select cron.unschedule('verify-questions-refill');
--   drop extension if exists pg_net;
