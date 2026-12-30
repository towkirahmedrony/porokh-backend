-- Phase 1 background question verification: queue plumbing only.
--
-- PROVENANCE: this file set (20261231120000 .. 20270101000000) is the committed
-- source of the verify-questions pipeline that was first applied to production
-- on 2026-12-29 under other file names (verify_cron_jobs, verify_promote, ...).
-- Every statement is idempotent, so it can also build the pipeline on a fresh
-- database. The versions are recorded in supabase_migrations.schema_migrations,
-- so `supabase db push` skips them on the live project.
--
-- FLAG-ONLY: this file adds functions that touch verify_queue / verify_config
-- and reads questions + question_verifications. It never writes to questions,
-- comprehensions, question_verifications or any other app table.
--
-- Nothing here schedules anything: pg_cron / pg_net are deliberately untouched.

-- ---------------------------------------------------------------------------
-- Rate window (requests/minute) lives on the single verify_config row.
-- ---------------------------------------------------------------------------
alter table public.verify_config
  add column if not exists request_window_started_at timestamptz,
  add column if not exists request_count smallint not null default 0;

-- ---------------------------------------------------------------------------
-- Priority scoring. Strong verifiers come from verify_config.strong_verifiers;
-- every other name (Beam Contributor, "…Free", "…flash", null, unknown) is weak.
--   1 = published, no strong verification
--   2 = published, strongly verified
--   3 = draft, no strong verification
--   4 = draft, strongly verified
-- ---------------------------------------------------------------------------
create or replace function public.refill_verify_queue()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_strong text[];
  v_inserted integer := 0;
begin
  select coalesce(strong_verifiers, '{}'::text[]) into v_strong
  from public.verify_config where id;
  if v_strong is null then
    v_strong := '{}'::text[];
  end if;

  insert into public.verify_queue (question_id, priority, state)
  select q.id,
         case
           when q.status = 'published' and not exists (
             select 1 from public.question_verifications v
             where v.question_id = q.id
               and v.status = 'verified'
               and v.stage in ('answer', 'final')
               and v.verified_by = any(v_strong)
           ) then 1
           when q.status = 'published' then 2
           when not exists (
             select 1 from public.question_verifications v
             where v.question_id = q.id
               and v.status = 'verified'
               and v.stage in ('answer', 'final')
               and v.verified_by = any(v_strong)
           ) then 3
           else 4
         end,
         'pending'
  from public.questions q
  where q.deleted_at is null
  on conflict (question_id) do nothing;

  get diagnostics v_inserted = row_count;

  -- Refresh priority, and requeue items that were checked at an older
  -- revision (a done/failed item is reopened only when the question changed).
  with scored as (
    select q.id,
           case
             when q.status = 'published' and not exists (
               select 1 from public.question_verifications v
               where v.question_id = q.id and v.status = 'verified'
                 and v.stage in ('answer', 'final')
                 and v.verified_by = any(v_strong)
             ) then 1
             when q.status = 'published' then 2
             when not exists (
               select 1 from public.question_verifications v
               where v.question_id = q.id and v.status = 'verified'
                 and v.stage in ('answer', 'final')
                 and v.verified_by = any(v_strong)
             ) then 3
             else 4
           end as prio,
           ((vq.state = 'done' or (vq.state = 'failed' and vq.attempts >= 3))
             and vq.checked_revision is distinct from coalesce(q.revision, 0)) as requeue
    from public.questions q
    join public.verify_queue vq on vq.question_id = q.id
    where q.deleted_at is null
  )
  update public.verify_queue vq
  set priority = scored.prio,
      state = case when scored.requeue then 'pending' else vq.state end,
      attempts = case when scored.requeue then 0 else vq.attempts end,
      locked_at = case when scored.requeue then null else vq.locked_at end,
      last_error = case when scored.requeue then null else vq.last_error end
  from scored
  where vq.question_id = scored.id
    and (vq.priority is distinct from scored.prio or scored.requeue);

  return v_inserted;
end;
$$;

-- ---------------------------------------------------------------------------
-- Claim the next batch atomically. Recovers stale locks first, honours
-- paused_until, and counts the claim as an attempt (3 attempts max).
-- ---------------------------------------------------------------------------
create or replace function public.claim_verify_batch(p_limit integer default 5)
returns table (
  question_id uuid,
  priority smallint,
  attempts smallint,
  revision integer,
  strong_verified boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paused timestamptz;
  v_take integer := greatest(least(coalesce(p_limit, 5), 10), 1);
  v_strong text[];
begin
  select paused_until, coalesce(strong_verifiers, '{}'::text[])
    into v_paused, v_strong
  from public.verify_config where id;
  if v_paused is not null and v_paused > now() then
    return;
  end if;
  if v_strong is null then
    v_strong := '{}'::text[];
  end if;

  -- Stale locks: a claim older than 10 minutes is abandoned.
  update public.verify_queue vq
  set state = case when vq.attempts >= 3 then 'failed' else 'pending' end,
      locked_at = null,
      last_error = coalesce(vq.last_error, 'stale_lock_recovered')
  where vq.state = 'processing'
    and vq.locked_at < now() - interval '10 minutes';

  return query
  with picked as (
    select q.question_id
    from public.verify_queue q
    where q.state = 'pending'
    order by q.priority, q.created_at
    limit v_take
    for update skip locked
  ),
  claimed as (
    update public.verify_queue q
    set state = 'processing',
        locked_at = now(),
        attempts = q.attempts + 1
    from picked p
    where q.question_id = p.question_id
    returning q.question_id, q.priority, q.attempts
  )
  select c.question_id,
         c.priority,
         c.attempts,
         coalesce(qq.revision, 0),
         exists (
           select 1 from public.question_verifications v
           where v.question_id = c.question_id
             and v.status = 'verified'
             and v.stage in ('answer', 'final')
             and v.verified_by = any(v_strong)
         )
  from claimed c
  join public.questions qq on qq.id = c.question_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reserve one model request inside the current minute. False means
-- "not now" (paused, or the minute window is full).
-- ---------------------------------------------------------------------------
create or replace function public.reserve_verify_request()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz;
  v_count smallint;
  v_paused timestamptz;
  v_found boolean;
begin
  select request_window_started_at, request_count, paused_until
    into v_start, v_count, v_paused
  from public.verify_config where id for update;
  get diagnostics v_found = row_count;
  if not v_found then
    return false;
  end if;

  if v_paused is not null and v_paused > now() then
    return false;
  end if;

  if v_start is null or v_start <= now() - interval '60 seconds' then
    v_start := now();
    v_count := 0;
  end if;

  if v_count >= 8 then
    return false;
  end if;

  update public.verify_config
  set request_window_started_at = v_start,
      request_count = (v_count + 1)::smallint,
      updated_at = now()
  where id;

  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pause the pipeline until a moment (used on a daily-quota 429).
-- ---------------------------------------------------------------------------
create or replace function public.pause_verify_until(p_until timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update public.verify_config
  set paused_until = case
        when paused_until is null or paused_until < p_until then p_until
        else paused_until
      end,
      updated_at = now()
  where id;
$$;

revoke all on function public.refill_verify_queue() from public, anon, authenticated;
revoke all on function public.claim_verify_batch(integer) from public, anon, authenticated;
revoke all on function public.reserve_verify_request() from public, anon, authenticated;
revoke all on function public.pause_verify_until(timestamptz) from public, anon, authenticated;

grant execute on function public.refill_verify_queue() to service_role;
grant execute on function public.claim_verify_batch(integer) to service_role;
grant execute on function public.reserve_verify_request() to service_role;
grant execute on function public.pause_verify_until(timestamptz) to service_role;
