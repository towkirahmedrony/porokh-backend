-- Automatic publishing of exam papers to the R2 content cache.
--
-- Until now the cache was written by whoever happened to publish or edit a
-- paper (best effort) plus a manual "Sync public cache" button. A paper that
-- was never written, a live window that ended with no database write at all,
-- and a Worker outage all left the bucket stale.
--
-- This adds a queue the database fills by itself:
--
--   content change  -> trigger -> cache_publish_queue(paper_id)
--   every minute    -> cache_publish_tick() -> pg_net POST -> backend drain
--   backend drain   -> publish eligible, remove the rest -> delete the row
--
-- The queue is database-only: nothing in the student or admin app can read it.
-- Reuses the trigger shape of content_versions (one small function per source
-- table, insert/update/delete all counted).

-- 1. The queue ---------------------------------------------------------------
-- `changed_at` is the claim version: the drain deletes a row only when the
-- timestamp it read is still the one on the row, so a change that lands while
-- publishing is never lost.
create table if not exists public.cache_publish_queue (
  paper_id    text primary key,
  changed_at  timestamptz not null default now(),
  attempts    integer not null default 0,
  last_error  text
);

create index if not exists idx_cache_publish_queue_changed_at
  on public.cache_publish_queue (changed_at);

-- No policy is defined on purpose: RLS with no policies denies every client
-- role. `revoke` is belt and braces for a role that bypasses RLS by accident.
alter table public.cache_publish_queue enable row level security;
revoke all on table public.cache_publish_queue from public, anon, authenticated;
grant select, insert, update, delete on table public.cache_publish_queue to service_role;

-- 2. Enqueue helpers ---------------------------------------------------------
-- One upsert for a set of paper ids. Called only from triggers and the tick,
-- which run as the writing user (anon/authenticated via PostgREST), so the
-- function must be SECURITY DEFINER to reach a table those roles cannot see.
create or replace function public.cache_publish_enqueue(p_paper_ids text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_paper_ids is null then return; end if;

  insert into public.cache_publish_queue (paper_id, changed_at)
  select distinct id, now()
    from unnest(p_paper_ids) as id
   where id is not null and id <> ''
  on conflict (paper_id) do update set changed_at = now();
end;
$$;

revoke all on function public.cache_publish_enqueue(text[]) from public, anon, authenticated;
grant execute on function public.cache_publish_enqueue(text[]) to service_role;

-- The papers that contain any of these questions. A deleted question row no
-- longer answers this, which is why the link table is read on delete too.
create or replace function public.cache_publish_enqueue_for_questions(p_question_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_papers text[];
begin
  if p_question_ids is null then return; end if;

  select coalesce(array_agg(distinct epq.exam_id), '{}'::text[])
    into v_papers
    from public.exam_paper_questions epq
   where epq.question_id = any(p_question_ids)
     and epq.exam_id is not null;

  perform public.cache_publish_enqueue(v_papers);
end;
$$;

revoke all on function public.cache_publish_enqueue_for_questions(uuid[]) from public, anon, authenticated;
grant execute on function public.cache_publish_enqueue_for_questions(uuid[]) to service_role;

-- 3. Triggers ----------------------------------------------------------------
-- `trg_cp_*` beside the existing `trg_cv_*`: the version triggers count that
-- something changed, these record *which paper* has to be rebuilt.

-- Papers: the row itself (publish, unpublish, premium, window, title, marks).
create or replace function public.trg_cp_exam_papers()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.cache_publish_enqueue(array[old.id]);
    return null;
  end if;

  perform public.cache_publish_enqueue(array[new.id]);

  -- An id changed by an update is two papers to rebuild.
  if tg_op = 'UPDATE' and old.id is distinct from new.id then
    perform public.cache_publish_enqueue(array[old.id]);
  end if;

  return null;
end;
$$;

drop trigger if exists trg_cp_exam_papers on public.exam_papers;
create trigger trg_cp_exam_papers
  after insert or update or delete on public.exam_papers
  for each row execute function public.trg_cp_exam_papers();

-- The paper's question set: links added, removed, reordered or re-marked.
create or replace function public.trg_cp_exam_paper_questions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.cache_publish_enqueue(array[old.exam_id]);
    return null;
  end if;

  perform public.cache_publish_enqueue(array[new.exam_id]);

  if tg_op = 'UPDATE' and old.exam_id is distinct from new.exam_id then
    perform public.cache_publish_enqueue(array[old.exam_id]);
  end if;

  return null;
end;
$$;

drop trigger if exists trg_cp_exam_paper_questions on public.exam_paper_questions;
create trigger trg_cp_exam_paper_questions
  after insert or update or delete on public.exam_paper_questions
  for each row execute function public.trg_cp_exam_paper_questions();

-- Questions: wording, options, explanation, publication state, taxonomy.
-- The attempt counters are the one thing ignored: they move on every student
-- attempt, and rebuilding a paper for a counter nobody reads offline would
-- publish the whole catalogue continuously. Everything else in the row counts,
-- so a new column is covered by default instead of needing to be remembered.
create or replace function public.trg_cp_questions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.cache_publish_enqueue_for_questions(array[old.id]);
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if (to_jsonb(old) - 'total_attempts' - 'correct_attempts')
       is not distinct from (to_jsonb(new) - 'total_attempts' - 'correct_attempts') then
      return null;
    end if;
  end if;

  perform public.cache_publish_enqueue_for_questions(array[new.id]);
  return null;
end;
$$;

drop trigger if exists trg_cp_questions on public.questions;
create trigger trg_cp_questions
  after insert or update or delete on public.questions
  for each row execute function public.trg_cp_questions();

-- Stimulus data: the shared passage a question belongs to.
create or replace function public.trg_cp_comprehensions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_questions uuid[];
begin
  select coalesce(array_agg(q.id), '{}'::uuid[])
    into v_questions
    from public.questions q
   where q.comprehension_id = case when tg_op = 'DELETE' then old.id else new.id end;

  perform public.cache_publish_enqueue_for_questions(v_questions);
  return null;
end;
$$;

drop trigger if exists trg_cp_comprehensions on public.comprehensions;
create trigger trg_cp_comprehensions
  after insert or update or delete on public.comprehensions
  for each row execute function public.trg_cp_comprehensions();

-- The stimulus image is a media_library row, so its URL is part of the payload.
create or replace function public.trg_cp_media_library()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_questions uuid[];
begin
  -- The file's URL is the only part of a media row the payload carries. A
  -- rename or a size update is not a reason to rebuild a paper. (A trigger's
  -- WHEN clause cannot see tg_op, so the check lives here.)
  if tg_op = 'UPDATE' and old.file_url is not distinct from new.file_url then
    return null;
  end if;

  select coalesce(array_agg(q.id), '{}'::uuid[])
    into v_questions
    from public.comprehensions c
    join public.questions q on q.comprehension_id = c.id
   where c.media_id = case when tg_op = 'DELETE' then old.id else new.id end;

  perform public.cache_publish_enqueue_for_questions(v_questions);
  return null;
end;
$$;

drop trigger if exists trg_cp_media_library on public.media_library;
create trigger trg_cp_media_library
  after update or delete on public.media_library
  for each row execute function public.trg_cp_media_library();

-- 4. Live windows ------------------------------------------------------------
-- A paper can become live, or stop being live, with no write anywhere: only the
-- clock moves. The publisher derives that state from start_time/end_time, so
-- the paper is queued when either boundary is crossed. A five-minute window
-- around the moment covers a missed or delayed tick.
create or replace function public.cache_publish_enqueue_window_changes()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with boundary as (
    select p.id
      from public.exam_papers p
     where p.is_published is true
       and (
         p.start_time between now() - interval '2 minutes' and now() + interval '1 minute'
         or p.end_time between now() - interval '2 minutes' and now() + interval '1 minute'
       )
  )
  insert into public.cache_publish_queue (paper_id, changed_at)
  select distinct id, now() from boundary
  on conflict (paper_id) do update set changed_at = now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.cache_publish_enqueue_window_changes() from public, anon, authenticated;
grant execute on function public.cache_publish_enqueue_window_changes() to service_role;

-- 5. Vault secrets -----------------------------------------------------------
-- Same shape as verify_store_cron_secret: the secret is written into Vault, not
-- into a migration. The same value must exist on Render as CONTENT_SYNC_SECRET.
create or replace function public.cache_publish_store_cron_secret(p_secret text, p_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from vault.secrets where name in ('content_publish_secret', 'content_publish_url');
  perform vault.create_secret(p_secret, 'content_publish_secret');
  perform vault.create_secret(p_url, 'content_publish_url');
end;
$$;

revoke all on function public.cache_publish_store_cron_secret(text, text) from public, anon, authenticated;
grant execute on function public.cache_publish_store_cron_secret(text, text) to service_role;

-- 6. The tick ----------------------------------------------------------------
-- One minute, one call. Queueing a newly crossed window is the only work that
-- runs every minute; the backend is called only when something has been waiting
-- longer than 60 seconds, so a burst of edits becomes one small batch.
create or replace function public.cache_publish_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  perform public.cache_publish_enqueue_window_changes();

  if not exists (
    select 1 from public.cache_publish_queue
     where changed_at < now() - interval '60 seconds'
  ) then
    return;
  end if;

  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'content_publish_url';
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'content_publish_secret';

  if v_url is null or v_secret is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-content-sync-secret', v_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  );
end;
$$;

revoke all on function public.cache_publish_tick() from public, anon, authenticated;
grant execute on function public.cache_publish_tick() to service_role;

-- 7. Schedule ----------------------------------------------------------------
create extension if not exists pg_net;

select cron.schedule(
  'content-cache-publish-tick',
  '* * * * *',
  $cron$ select public.cache_publish_tick(); $cron$
);

-- Rollback:
--   select cron.unschedule('content-cache-publish-tick');
--   drop trigger if exists trg_cp_media_library on public.media_library;
--   drop trigger if exists trg_cp_comprehensions on public.comprehensions;
--   drop trigger if exists trg_cp_questions on public.questions;
--   drop trigger if exists trg_cp_exam_paper_questions on public.exam_paper_questions;
--   drop trigger if exists trg_cp_exam_papers on public.exam_papers;
--   drop function if exists public.cache_publish_tick();
--   drop table if exists public.cache_publish_queue;

-- Verification (run after applying):
--   update public.exam_papers set title = title where id = '<some id>';
--   select paper_id, changed_at from public.cache_publish_queue;   -- one row
--   select public.cache_publish_tick();                            -- no POST yet
--   select * from net._http_response order by created desc limit 1; -- after 60 s
