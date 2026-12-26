-- Follow-up to 20261226120000: close the two gaps found in review/smoke tests.
--
-- 1. trg_promote_paper_questions ran with search_path = ''. Updating
--    public.questions from inside it fires the legacy
--    update_topic_question_count() trigger, which references topics/questions
--    unqualified and has no SET clause of its own — with an empty path the
--    promotion UPDATE failed ("relation topics does not exist"), which would
--    abort the admin link/publish write that fired it. The function now runs
--    with search_path = public, pg_temp (all its own references stay
--    fully qualified; it is EXECUTE-revoked and only ever fires on admin
--    link/paper writes).
-- 2. A draft question linked to a published paper while inactive/deleted was
--    never promoted when later reactivated. A questions trigger now promotes
--    on the inactive->active / deleted->restored transition. The promotion
--    itself updates only status, so it cannot re-fire this trigger.

create or replace function public.trg_promote_paper_questions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'exam_papers' then
    -- Fires only on the false->true transition (see WHEN clause).
    update public.questions q
       set status = 'published'
     where q.id in (
             select epq.question_id
               from public.exam_paper_questions epq
              where epq.exam_id = new.id
           )
       and q.status = 'draft'
       and q.is_active is true
       and q.deleted_at is null;
  elsif tg_table_name = 'exam_paper_questions' then
    if new.exam_id is null or new.question_id is null then
      return null;
    end if;
    if not exists (
      select 1 from public.exam_papers p
       where p.id = new.exam_id and p.is_published is true
    ) then
      return null;
    end if;
    update public.questions q
       set status = 'published'
     where q.id = new.question_id
       and q.status = 'draft'
       and q.is_active is true
       and q.deleted_at is null;
  elsif tg_table_name = 'questions' then
    if new.status is distinct from 'draft'
       or new.is_active is distinct from true
       or new.deleted_at is not null then
      return null;
    end if;
    if not exists (
      select 1
        from public.exam_paper_questions epq
        join public.exam_papers p on p.id = epq.exam_id
       where epq.question_id = new.id
         and p.is_published is true
    ) then
      return null;
    end if;
    update public.questions q
       set status = 'published'
     where q.id = new.id
       and q.status = 'draft'
       and q.is_active is true
       and q.deleted_at is null;
  end if;
  return null;
end;
$$;

revoke all on function public.trg_promote_paper_questions() from public;

drop trigger if exists trg_promote_on_question_reactivation on public.questions;
create trigger trg_promote_on_question_reactivation
  after update of is_active, deleted_at on public.questions
  for each row
  when (new.is_active is true
        and new.deleted_at is null
        and (old.is_active is distinct from true or old.deleted_at is not null))
  execute function public.trg_promote_paper_questions();
