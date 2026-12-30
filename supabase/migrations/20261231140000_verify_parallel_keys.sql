-- Parallel key workers for the verification pipeline: tick interval, cost cap,
-- per-key state and atomic usage/pause helpers. Writes only to verify_config.

alter table public.verify_config
  add column if not exists tick_interval_seconds smallint not null default 10,
  add column if not exists cost_cap_usd numeric(10, 4) not null default 5,
  add column if not exists total_cost_usd numeric(12, 6) not null default 0,
  add column if not exists key_state jsonb not null default '{}'::jsonb;

-- True while total spend is still under the configured cap.
create or replace function public.verify_budget_available()
returns boolean
language sql
security definer
set search_path = public
as $$
  select coalesce(
    (select total_cost_usd < cost_cap_usd from public.verify_config where id),
    false
  );
$$;

-- Adds one worker's usage to key_state[worker] and total_cost_usd atomically.
-- A successful record clears that key's paused_until / last_error.
create or replace function public.verify_record_usage(
  p_worker integer,
  p_prompt bigint,
  p_output bigint,
  p_cost numeric,
  p_requests integer default 0
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := p_worker::text;
  v_prev jsonb;
  v_total numeric;
begin
  select coalesce(key_state -> v_key, '{}'::jsonb) into v_prev
  from public.verify_config where id;

  update public.verify_config c
  set key_state = jsonb_set(
        c.key_state,
        array[v_key],
        (
          coalesce(c.key_state -> v_key, '{}'::jsonb)
          - 'paused_until'
          - 'last_error'
        ) || jsonb_build_object(
          'prompt_tokens', coalesce((v_prev ->> 'prompt_tokens')::bigint, 0) + coalesce(p_prompt, 0),
          'output_tokens', coalesce((v_prev ->> 'output_tokens')::bigint, 0) + coalesce(p_output, 0),
          'cost_usd', round(coalesce((v_prev ->> 'cost_usd')::numeric, 0) + coalesce(p_cost, 0), 6),
          'requests', coalesce((v_prev ->> 'requests')::integer, 0) + coalesce(p_requests, 0)
        ),
        true
      ),
      total_cost_usd = round(coalesce(c.total_cost_usd, 0) + coalesce(p_cost, 0), 6),
      updated_at = now()
  where c.id
  returning c.total_cost_usd into v_total;

  return v_total;
end;
$$;

-- Pauses a single key until p_until, recording why and (when Google states it)
-- the quota id/value that was hit.
create or replace function public.verify_pause_key(
  p_worker integer,
  p_until timestamptz,
  p_error text,
  p_quota text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := p_worker::text;
begin
  update public.verify_config c
  set key_state = jsonb_set(
        c.key_state,
        array[v_key],
        coalesce(c.key_state -> v_key, '{}'::jsonb) || jsonb_build_object(
          'paused_until', to_char(p_until at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'last_error', left(coalesce(p_error, ''), 120)
        ) || case
          when p_quota is null then '{}'::jsonb
          else jsonb_build_object('last_quota', p_quota)
        end,
        true
      ),
      updated_at = now()
  where c.id;
end;
$$;

revoke all on function public.verify_budget_available() from public, anon, authenticated;
revoke all on function public.verify_record_usage(integer, bigint, bigint, numeric, integer) from public, anon, authenticated;
revoke all on function public.verify_pause_key(integer, timestamptz, text, text) from public, anon, authenticated;

grant execute on function public.verify_budget_available() to service_role;
grant execute on function public.verify_record_usage(integer, bigint, bigint, numeric, integer) to service_role;
grant execute on function public.verify_pause_key(integer, timestamptz, text, text) to service_role;
