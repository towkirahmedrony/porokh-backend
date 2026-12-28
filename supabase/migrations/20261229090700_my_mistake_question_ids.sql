-- Which of these questions are still in MY mistake pool?
--
-- The student app marks a question card as "wrong" in the question bank. It
-- cannot read public.user_mistake_questions (service_role only, and rightly so:
-- that function takes an arbitrary p_user_id). This entry point takes no user
-- argument — it is always auth.uid() — and only answers for the ids it is
-- handed, so a student can learn nothing about anyone else.
--
-- The definition of a mistake is not repeated here: it is whatever
-- public.user_mistake_questions says (latest response wins, dismissed rows
-- excluded), the same source the v3 `p_mistakes_only` filter reads, so the
-- badge and the filter can never disagree.

create or replace function public.get_my_mistake_question_ids(p_question_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(array_agg(distinct m.question_id), '{}'::uuid[])
  from public.user_mistake_questions(auth.uid()) m
  where auth.uid() is not null
    and m.question_id = any (coalesce(p_question_ids, '{}'::uuid[]));
$function$;

revoke all on function public.get_my_mistake_question_ids(uuid[]) from public, anon;
grant execute on function public.get_my_mistake_question_ids(uuid[]) to authenticated;
