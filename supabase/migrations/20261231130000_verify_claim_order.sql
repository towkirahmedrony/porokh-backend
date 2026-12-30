-- Deterministic claim order: created_at ties are common (one bulk insert),
-- so question_id is the tie-breaker. Lets a fixed set of questions be re-run.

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
    order by q.priority, q.created_at, q.question_id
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

