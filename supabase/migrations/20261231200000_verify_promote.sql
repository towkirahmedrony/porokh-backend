-- Separate "promoter" step (a second worker, not the verify worker) plus a
-- review view.
--
-- The verify worker stays flag-only. This step reads what it produced and:
--   1. marks a question verified in question_verifications when the pipeline
--      finished it (state = done), the content has not changed since
--      (checked_fingerprint = content_fingerprint) and it has no open flags;
--   2. optionally publishes matching drafts (p_publish = true).
--
-- v_verify_review answers "which questions are clean / flagged / verified /
-- ready to publish" in one query instead of hunting through tables.

create or replace view public.v_verify_review as
with flags as (
  select question_id, count(*) as open_flags,
         string_agg(distinct category, ',' order by category) as categories
  from public.verify_flags
  where review_status = 'open'
  group by question_id
), ver as (
  select distinct on (qv.question_id) qv.question_id, qv.verified_by, qv.verified_at
  from public.question_verifications qv
  join public.questions q on q.id = qv.question_id
  where qv.status = 'verified' and qv.stage in ('answer', 'final')
    and qv.question_revision = q.revision
    and qv.content_fingerprint = q.content_fingerprint
  order by qv.question_id, qv.verified_at desc
)
select q.id as question_id,
       q.public_no,
       q.subject_id,
       q.status,
       q.revision,
       vq.state as queue_state,
       vq.checked_at,
       vq.confirm_failures,
       coalesce(f.open_flags, 0) as open_flags,
       f.categories,
       (ver.question_id is not null) as verified,
       ver.verified_by,
       ver.verified_at,
       case
         when q.deleted_at is not null then 'deleted'
         when vq.state is distinct from 'done' then 'pending'
         when vq.checked_fingerprint is distinct from q.content_fingerprint then 'changed'
         when coalesce(f.open_flags, 0) > 0 then 'flagged'
         when ver.question_id is not null then 'verified'
         else 'clean'
       end as verdict,
       case
         when q.status = 'draft' and vq.state = 'done'
          and vq.checked_fingerprint is not distinct from q.content_fingerprint
          and coalesce(f.open_flags, 0) = 0 then true
         else false
       end as publish_ready
from public.questions q
left join public.verify_queue vq on vq.question_id = q.id
left join flags f on f.question_id = q.id
left join ver on ver.question_id = q.id;

create or replace function public.promote_verified_questions(
  p_limit integer default 500,
  p_publish boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_verified integer := 0;
  v_published integer := 0;
begin
  with eligible as (
    select q.id, q.revision, q.content_fingerprint
    from public.questions q
    join public.verify_queue vq on vq.question_id = q.id
    where q.deleted_at is null and q.type = 'mcq'
      and vq.state = 'done'
      and vq.checked_fingerprint is not distinct from q.content_fingerprint
      and not exists (
        select 1 from public.verify_flags f
        where f.question_id = q.id and f.review_status = 'open'
      )
      and not exists (
        select 1 from public.question_verifications qv
        where qv.question_id = q.id and qv.stage = 'answer' and qv.status = 'verified'
          and qv.question_revision = q.revision
          and qv.content_fingerprint = q.content_fingerprint
      )
    limit p_limit
  )
  insert into public.question_verifications
    (question_id, stage, status, verified_by, verified_at, question_revision,
     content_fingerprint, notes, metadata)
  select e.id, 'answer', 'verified', 'gemini-3.5-flash-lite', now(), e.revision,
         e.content_fingerprint,
         'auto: verify-questions pipeline - blind solve matched the key, no open flags',
         jsonb_build_object('source', 'verify_pipeline', 'auto', true)
  from eligible e
  on conflict (question_id, stage, question_revision, content_fingerprint) do nothing;
  get diagnostics v_verified = row_count;

  if p_publish then
    with pub as (
      update public.questions q
      set status = 'published',
          approved_at = coalesce(q.approved_at, now())
      where q.status = 'draft' and q.deleted_at is null and q.type = 'mcq'
        and exists (
          select 1 from public.question_verifications qv
          where qv.question_id = q.id and qv.status = 'verified'
            and qv.stage in ('answer', 'final')
            and qv.question_revision = q.revision
            and qv.content_fingerprint = q.content_fingerprint
        )
        and not exists (
          select 1 from public.verify_flags f
          where f.question_id = q.id and f.review_status = 'open'
        )
      returning 1
    )
    select count(*) into v_published from pub;
  end if;

  return jsonb_build_object('verified', v_verified, 'published', v_published);
end;
$$;

revoke all on function public.promote_verified_questions(integer, boolean) from public, anon, authenticated;
grant execute on function public.promote_verified_questions(integer, boolean) to service_role;

-- Every 15 minutes: mark clean, finished questions verified and publish the
-- matching drafts (live setting: p_publish = true).
select cron.schedule(
  'verify-questions-promote',
  '*/15 * * * *',
  $cron$ select public.promote_verified_questions(500, true); $cron$
);
