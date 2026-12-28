-- Question attempt statistics (total_attempts / correct_attempts).
--
-- * Adds a unique (exam_history_id, question_id) index so one submitted
--   response can never be counted twice.
-- * Maintains questions.total_attempts / correct_attempts from
--   exam_history_details inserts. Only answered rows (selected_option is not
--   null) count as an attempt; correct_attempts counts is_correct = true.
--   Retakes are separate exam_history rows, so each retake counts once.
-- * A stats-only question update must NOT bump content_versions or
--   questions.updated_at. The stats trigger sets a transaction-local GUC
--   that the questions content-version and updated_at triggers honour.
-- * Backfills existing detail rows. No invented data.

create unique index if not exists exam_history_details_history_question_uidx
  on public.exam_history_details (exam_history_id, question_id);

-- Guard the questions updated_at trigger: skip when only stats are written.
create or replace function public.update_questions_updated_at_guard()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if current_setting('app.question_stats_only', true) = 'on' then
    return NEW;
  end if;
  NEW.updated_at = now();
  return NEW;
end;
$function$;

drop trigger if exists update_questions_updated_at on public.questions;
create trigger update_questions_updated_at
  before update on public.questions
  for each row execute function public.update_questions_updated_at_guard();

-- Content version bumps must also be skipped for a stats-only update.
create or replace function public.bump_content_version()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  target text;
begin
  if current_setting('app.question_stats_only', true) = 'on'
     and tg_table_name = 'questions' then
    return null;
  end if;

  target := tg_argv[0];

  insert into public.content_versions (entity, version, updated_at)
  values (target, 1, now())
  on conflict (entity)
  do update set version = public.content_versions.version + 1,
                updated_at = now();

  return null;
end;
$function$;

create or replace function public.bump_content_hub_version()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if current_setting('app.question_stats_only', true) = 'on'
     and tg_table_name = 'questions' then
    return null;
  end if;

  insert into public.content_versions (entity, version, updated_at)
  values ('hub', 1, now())
  on conflict (entity)
  do update set version = public.content_versions.version + 1,
                updated_at = now();

  return null;
end;
$function$;

-- Maintain stats from a newly inserted response row.
create or replace function public.apply_question_attempt_stat()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if NEW.question_id is null or NEW.selected_option is null then
    return null;
  end if;

  perform set_config('app.question_stats_only', 'on', true);
  update public.questions
     set total_attempts = coalesce(total_attempts, 0) + 1,
         correct_attempts = coalesce(correct_attempts, 0)
           + case when NEW.is_correct is true then 1 else 0 end
   where id = NEW.question_id;
  perform set_config('app.question_stats_only', 'off', true);

  return null;
end;
$function$;

drop trigger if exists trg_exam_history_details_question_stats on public.exam_history_details;
create trigger trg_exam_history_details_question_stats
  after insert on public.exam_history_details
  for each row execute function public.apply_question_attempt_stat();

-- Backfill from existing detail rows (only answered rows count).
select set_config('app.question_stats_only', 'on', true);

update public.questions q
   set total_attempts = coalesce(s.total, 0),
       correct_attempts = coalesce(s.correct, 0)
  from (
    select d.question_id,
           count(*) filter (where d.selected_option is not null) as total,
           count(*) filter (where d.is_correct is true) as correct
      from public.exam_history_details d
     group by d.question_id
  ) s
 where q.id = s.question_id;

select set_config('app.question_stats_only', 'off', true);
