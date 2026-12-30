-- Per-item confirmation retry counter. A mismatch whose confirmation fails is
-- retried on a later tick; after 3 failures it is saved as a low-severity
-- "unconfirmed" flag instead of being dropped.
--
-- Writes only to verify_queue. The claim function now also returns
-- confirm_failures so the worker can see how many strikes an item already has.

alter table public.verify_queue
  add column if not exists confirm_failures smallint not null default 0;

drop function if exists public.claim_verify_batch(integer);

create function public.claim_verify_batch(p_limit integer default 5)
returns table (
  question_id uuid,
  priority smallint,
  attempts smallint,
  revision integer,
  strong_verified boolean,
  fingerprint text,
  confirm_failures smallint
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
    returning q.question_id, q.priority, q.attempts, q.confirm_failures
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
         qq.content_fingerprint,
         c.confirm_failures
  from claimed c
  join public.questions qq on qq.id = c.question_id;
end;
$$;

revoke all on function public.claim_verify_batch(integer) from public, anon, authenticated;
grant execute on function public.claim_verify_batch(integer) to service_role;
