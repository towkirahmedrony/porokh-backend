-- Content version for on-device cache invalidation
-- Applied as a migration to invalidate the on-device IndexedDB content cache.
--
-- Goal: give the app one cheap token per content entity so the IndexedDB cache
-- only re-downloads when something changed. It must catch:
--   * deletes / inserts,
--   * publishing or unpublishing (is_published / is_active flips),
--   * corrections (any UPDATE),
--   * reference changes (a question moving subject/chapter/topic, a paper's
--     question set changing, a unit changing institution, etc.),
-- not just max(updated_at).
--
-- Approach: a small counter table bumped by triggers on every change of the
-- tracked tables. Deletes count because DELETE triggers fire; unpublishing
-- counts because an UPDATE fires; reference changes count because updating the
-- FK column fires. No full-table scan is needed to read the version.

-- 1. The version table -------------------------------------------------------
create table if not exists public.content_versions (
  entity      text primary key,
  version     bigint not null default 1,
  updated_at  timestamptz not null default now()
);

-- 2. Trigger function: bump the entity's version and timestamp --------------
create or replace function public.bump_content_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target text;
begin
  -- The entity name comes from the trigger argument (e.g. 'questions').
  target := tg_argv[0];

  insert into public.content_versions (entity, version, updated_at)
  values (target, 1, now())
  on conflict (entity)
  do update set version = public.content_versions.version + 1,
                updated_at = now();

  return null;
end;
$$;

-- 3. Triggers ----------------------------------------------------------------
-- Insert/update/delete on each tracked table bumps its entity. Use a drop+create
-- so re-running this script is safe.

-- Subjects / chapters / topics
drop trigger if exists trg_cv_subjects on public.subjects;
create trigger trg_cv_subjects
  after insert or update or delete on public.subjects
  for each statement execute function public.bump_content_version('subjects');

drop trigger if exists trg_cv_chapters on public.chapters;
create trigger trg_cv_chapters
  after insert or update or delete on public.chapters
  for each statement execute function public.bump_content_version('chapters');

drop trigger if exists trg_cv_topics on public.topics;
create trigger trg_cv_topics
  after insert or update or delete on public.topics
  for each statement execute function public.bump_content_version('topics');

-- Questions (corrections, deletes, unpublishing via is_active, reference moves)
drop trigger if exists trg_cv_questions on public.questions;
create trigger trg_cv_questions
  after insert or update or delete on public.questions
  for each statement execute function public.bump_content_version('questions');

-- Papers: the paper row plus its question set and the units/institutions the
-- catalog is built from. Any of these changing invalidates the papers catalog.
drop trigger if exists trg_cv_exam_papers on public.exam_papers;
create trigger trg_cv_exam_papers
  after insert or update or delete on public.exam_papers
  for each statement execute function public.bump_content_version('papers');

drop trigger if exists trg_cv_exam_paper_questions on public.exam_paper_questions;
create trigger trg_cv_exam_paper_questions
  after insert or update or delete on public.exam_paper_questions
  for each statement execute function public.bump_content_version('papers');

drop trigger if exists trg_cv_admission_units on public.admission_units;
create trigger trg_cv_admission_units
  after insert or update or delete on public.admission_units
  for each statement execute function public.bump_content_version('papers');

drop trigger if exists trg_cv_institutions on public.institutions;
create trigger trg_cv_institutions
  after insert or update or delete on public.institutions
  for each statement execute function public.bump_content_version('papers');

-- The hub is derived from many tables; bump it on all the above too. Simpler:
-- one extra trigger per source table bumping 'hub' as well, via a second
-- function call. (A trigger can only take one argument set, so we add a second
-- trigger on the same events.)
create or replace function public.bump_content_hub_version()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.content_versions (entity, version, updated_at)
  values ('hub', 1, now())
  on conflict (entity)
  do update set version = public.content_versions.version + 1,
                updated_at = now();
  return null;
end;
$$;

drop trigger if exists trg_cv_hub_subjects on public.subjects;
create trigger trg_cv_hub_subjects
  after insert or update or delete on public.subjects
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_questions on public.questions;
create trigger trg_cv_hub_questions
  after insert or update or delete on public.questions
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_exam_papers on public.exam_papers;
create trigger trg_cv_hub_exam_papers
  after insert or update or delete on public.exam_papers
  for each statement execute function public.bump_content_hub_version();

-- 4. Read RPC ---------------------------------------------------------------
-- Returns the current version token as text, or '0' if the row does not exist
-- yet. Called directly from the app against Supabase (never via Render).
create or replace function public.get_content_version(p_entity text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select version::text from public.content_versions where entity = p_entity),
    '0'
  );
$$;

revoke all on function public.get_content_version(text) from public;
grant execute on function public.get_content_version(text) to authenticated;
grant execute on function public.get_content_version(text) to anon;

-- 5. Seed rows so the first read is deterministic ---------------------------
insert into public.content_versions (entity, version)
values ('subjects', 1), ('chapters', 1), ('topics', 1),
       ('questions', 1), ('papers', 1), ('hub', 1)
on conflict (entity) do nothing;

-- Verification (run after applying):
--   update public.questions set is_active = false where id = '<some id>';
--   select public.get_content_version('questions');  -- must increase
--   delete from public.questions where id = '<some id>';
--   select public.get_content_version('questions');  -- must increase again
