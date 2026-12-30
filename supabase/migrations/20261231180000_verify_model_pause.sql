-- Per-model pause state for the free-tier confirm models.
--
-- Free-tier daily quota is per model per project and resets at midnight Pacific.
-- When a confirm model answers 429 (daily quota) only that model is paused in
-- verify_config.model_pause; the key stays usable for the solve model.

alter table public.verify_config
  add column if not exists model_pause jsonb not null default '{}'::jsonb;

create or replace function public.verify_pause_model(
  p_model text,
  p_until timestamptz,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.verify_config
  set model_pause = jsonb_set(
        coalesce(model_pause, '{}'::jsonb),
        array[p_model],
        jsonb_build_object(
          'paused_until', to_char(p_until at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'last_error', left(coalesce(p_error, ''), 120)
        ),
        true
      ),
      updated_at = now()
  where id;
end;
$$;

revoke all on function public.verify_pause_model(text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.verify_pause_model(text, timestamptz, text) to service_role;
