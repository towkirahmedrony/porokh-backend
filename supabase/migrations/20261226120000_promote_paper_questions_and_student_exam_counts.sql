-- Promote linked draft questions when their paper is published, and serve
-- per-paper published-question counts from SQL.
--
-- Two defects made published admission papers advertise the wrong question
-- count (e.g. JNU A-unit: header "31 questions", reader/exam empty; JNU
-- B-unit: list "0 questions" for papers full of questions):
--
-- 1. Client-side counting read exam_paper_questions rows without pagination;
--    PostgREST caps one response at 1000 rows, so papers outside the first
--    slice reported 0. Counting in SQL (one row per paper) removes the cap.
-- 2. Every serving path (question-bank reader RPC, exam question loader)
--    requires questions.status = 'published', but paper imports linked
--    'draft' questions to already-published papers. A published paper's
--    linked active questions are therefore promoted to 'published', and
--    triggers keep that invariant for future imports: linking a question to
--    a published paper, or publishing a paper, promotes its draft questions.
--
-- Promotion is one-way on purpose: unpublishing a paper does not demote
-- questions, because a question may be shared with another published paper.
-- Only 'draft' is promoted; other statuses are editorial states left alone.

-- 1. Promotion trigger function -------------------------------------------
create or replace function public.trg_promote_paper_questions()
returns trigger
language plpgsql
security definer
set search_path = ''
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
  end if;
  return null;
end;
$$;

revoke all on function public.trg_promote_paper_questions() from public;

drop trigger if exists trg_promote_on_paper_publish on public.exam_papers;
create trigger trg_promote_on_paper_publish
  after update of is_published on public.exam_papers
  for each row
  when (new.is_published is true and old.is_published is distinct from true)
  execute function public.trg_promote_paper_questions();

drop trigger if exists trg_promote_on_paper_link on public.exam_paper_questions;
create trigger trg_promote_on_paper_link
  after insert or update of exam_id, question_id on public.exam_paper_questions
  for each row
  execute function public.trg_promote_paper_questions();

-- 2. Backfill: linked draft questions of already-published papers ---------
update public.questions q
   set status = 'published'
 where q.status = 'draft'
   and q.is_active is true
   and q.deleted_at is null
   and exists (
     select 1
       from public.exam_paper_questions epq
       join public.exam_papers p on p.id = epq.exam_id
      where epq.question_id = q.id
        and p.is_published is true
   );

-- 3. Student exam question counts ------------------------------------------
-- Counts only questions a student can actually be served (published, active,
-- not deleted) on published papers, so this number can never disagree with
-- the reader or a started exam. SECURITY DEFINER because students cannot
-- read the questions table; the function returns counts only, never content.
create or replace function public.student_exam_question_counts(p_exam_ids text[])
returns table (exam_id text, question_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null and coalesce((auth.jwt() ->> 'role')::text, '') <> 'service_role' then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_exam_ids is null or cardinality(p_exam_ids) = 0 then
    return;
  end if;

  return query
  with requested as (
    select distinct e as exam_id
      from unnest(p_exam_ids) as e
     where e is not null
  )
  select r.exam_id, count(q.id)::bigint
    from requested r
    join public.exam_papers p
      on p.id = r.exam_id and p.is_published is true
    left join public.exam_paper_questions epq
      on epq.exam_id = p.id
    left join public.questions q
      on q.id = epq.question_id
     and q.status = 'published'
     and q.is_active is true
     and q.deleted_at is null
   group by r.exam_id;
end;
$$;

revoke all on function public.student_exam_question_counts(text[]) from public, anon;
grant execute on function public.student_exam_question_counts(text[])
  to authenticated, service_role;
