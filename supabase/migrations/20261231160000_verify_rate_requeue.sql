-- Phase 2 queue plumbing: tick interval gate, per-key rate limit, edit
-- re-queue by content fingerprint, dry-run rotation, non-MCQ / deleted skip.
--
-- Writes only to verify_config and verify_queue. No new triggers on questions.

alter table public.verify_queue
  add column if not exists checked_fingerprint text,
  add column if not exists rotated_at timestamptz;

alter table public.verify_config
  add column if not exists last_tick_at timestamptz,
  add column if not exists per_key_rpm smallint not null default 10;

create index if not exists verify_queue_rot_idx
  on public.verify_queue ((rotated_at is not null), priority, created_at)
  where state = 'pending';

-- ---------------------------------------------------------------------------
-- One tick at a time. True only when tick_interval_seconds passed since the
-- previous tick; stamps last_tick_at when it grants the tick.
-- ---------------------------------------------------------------------------
create or replace function public.claim_verify_tick()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_interval integer;
  v_last timestamptz;
begin
  select tick_interval_seconds, last_tick_at
    into v_interval, v_last
  from public.verify_config where id
  for update;
  if not found then
    return false;
  end if;

  if v_last is not null
     and v_last > now() - make_interval(secs => greatest(coalesce(v_interval, 0), 0)) then
    return false;
  end if;

  update public.verify_config
  set last_tick_at = now(), updated_at = now()
  where id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reserve one Gemini request for one key inside the current minute.
-- {allowed:true} or {allowed:false, wait_ms:N}. Stored in key_state[worker]
-- so each key has its own window; verify_record_usage keeps these keys.
-- ---------------------------------------------------------------------------
create or replace function public.verify_reserve_request(p_worker integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_state jsonb;
  v_start timestamptz;
  v_count integer;
  v_now timestamptz := now();
  v_wait integer;
begin
  if p_worker is null or p_worker < 0 then
    return jsonb_build_object('allowed', false, 'wait_ms', 60000);
  end if;

  select greatest(coalesce(per_key_rpm, 0), 0),
         coalesce(key_state -> p_worker::text, '{}'::jsonb)
    into v_limit, v_state
  from public.verify_config where id
  for update;
  if not found then
    return jsonb_build_object('allowed', false, 'wait_ms', 60000);
  end if;

  if v_limit <= 0 then
    return jsonb_build_object('allowed', true);
  end if;

  v_start := nullif(v_state ->> 'rpm_window_start', '')::timestamptz;
  v_count := coalesce((v_state ->> 'rpm_count')::integer, 0);
  if v_start is null or v_start <= v_now - interval '60 seconds' then
    v_start := v_now;
    v_count := 0;
  end if;

  if v_count >= v_limit then
    v_wait := greatest(
      1,
      ceil(extract(epoch from ((v_start + interval '60 seconds') - v_now)))::integer
    );
    return jsonb_build_object('allowed', false, 'wait_ms', v_wait * 1000);
  end if;

  update public.verify_config
  set key_state = jsonb_set(
        key_state,
        array[p_worker::text],
        coalesce(key_state -> p_worker::text, '{}'::jsonb) || jsonb_build_object(
          'rpm_window_start', to_char(v_start at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'rpm_count', v_count + 1
        ),
        true
      ),
      updated_at = now()
  where id;

  return jsonb_build_object('allowed', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Old row-wide window helper, superseded by verify_reserve_request.
-- ---------------------------------------------------------------------------
drop function if exists public.reserve_verify_request();

-- ---------------------------------------------------------------------------
-- Claim the next batch atomically. Skips soft-deleted and non-MCQ questions,
-- rotates dry-run items behind unrotated ones, recovers stale locks, counts
-- the claim as an attempt. Returns the question's content fingerprint.
-- ---------------------------------------------------------------------------
drop function if exists public.claim_verify_batch(integer);

create function public.claim_verify_batch(p_limit integer default 5)
returns table (
  question_id uuid,
  priority smallint,
  attempts smallint,
  revision integer,
  strong_verified boolean,
  fingerprint text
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
    join public.questions qq on qq.id = q.question_id
    where q.state = 'pending'
      and qq.deleted_at is null
      and qq.type = 'mcq'
    order by (q.rotated_at is not null), q.priority, q.created_at, q.question_id
    limit v_take
    for update of q skip locked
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
         ),
         qq.content_fingerprint
  from claimed c
  join public.questions qq on qq.id = c.question_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Refill / re-prioritise. Re-queue a finished item only when the question's
-- content fingerprint changed since it was checked. A permanently failed item
-- is re-queued only if it had been checked before and its content changed, so
-- an item that never produced valid output stops retrying.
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
  where q.deleted_at is null and q.type = 'mcq'
  on conflict (question_id) do nothing;

  get diagnostics v_inserted = row_count;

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
           (vq.state = 'done'
             and vq.checked_fingerprint is distinct from q.content_fingerprint) as requeue_done,
           (vq.state = 'failed' and vq.attempts >= 3
             and vq.checked_fingerprint is not null
             and vq.checked_fingerprint is distinct from q.content_fingerprint) as requeue_failed
    from public.questions q
    join public.verify_queue vq on vq.question_id = q.id
    where q.deleted_at is null and q.type = 'mcq'
  )
  update public.verify_queue vq
  set priority = scored.prio,
      state = case
                when scored.requeue_done or scored.requeue_failed then 'pending'
                else vq.state
              end,
      attempts = case
                   when scored.requeue_done or scored.requeue_failed then 0
                   else vq.attempts
                 end,
      locked_at = case
                    when scored.requeue_done or scored.requeue_failed then null
                    else vq.locked_at
                  end,
      last_error = case
                     when scored.requeue_done or scored.requeue_failed then null
                     else vq.last_error
                   end
  from scored
  where vq.question_id = scored.id
    and (vq.priority is distinct from scored.prio
         or scored.requeue_done
         or scored.requeue_failed);

  return v_inserted;
end;
$$;

revoke all on function public.claim_verify_tick() from public, anon, authenticated;
revoke all on function public.verify_reserve_request(integer) from public, anon, authenticated;
revoke all on function public.claim_verify_batch(integer) from public, anon, authenticated;
revoke all on function public.refill_verify_queue() from public, anon, authenticated;

grant execute on function public.claim_verify_tick() to service_role;
grant execute on function public.verify_reserve_request(integer) to service_role;
grant execute on function public.claim_verify_batch(integer) to service_role;
grant execute on function public.refill_verify_queue() to service_role;

-- The first version of the per-minute limiter (reserve_verify_request, from
-- 20261231120000) was replaced by verify_reserve_request above. Drop it so a
-- fresh database ends in the same state as production.
drop function if exists public.reserve_verify_request();
