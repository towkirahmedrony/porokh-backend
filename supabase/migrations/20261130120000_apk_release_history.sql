-- APK release history.
--
-- `apk_release` stays exactly as it is: one row, pinned to id = 1, describing the
-- APK that is downloadable right now. This table adds the audit trail that was
-- missing — what shipped, when, and with which checksum — without changing what
-- "published" means.
--
-- Deliberately NOT stored here: a copy of each historic APK file. The storage
-- bucket keeps one canonical object (`releases/latest/Porokh.apk`) that a publish
-- replaces, so a superseded build cannot be downloaded again. That is the
-- property the original migration chose on purpose: an old APK that is still
-- installable is a permanently reachable old bug. History is therefore metadata
-- only — enough to answer "what did we ship on the 29th, and was it this file?"
--
-- Rows are written by a trigger rather than by the two callers (the backend
-- admin API and the signed-APK GitHub workflow), so neither can forget to record
-- a release and the row can never drift from `apk_release`.

-- ---------------------------------------------------------------------------
-- 1. History table
-- ---------------------------------------------------------------------------
create table if not exists public.apk_release_history (
  id bigint generated always as identity primary key,
  version_name text not null,
  version_code integer not null check (version_code between 1 and 2100000000),
  original_filename text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 104857600),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- When the build was published (comes from apk_release, so history and the
  -- current row agree), and when this audit row was written.
  released_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null
);

comment on table public.apk_release_history is
  'Append-only audit trail of every published Android APK. Metadata only: the file itself lives at porokh-apk/releases/latest/Porokh.apk and is replaced on each publish.';

-- Publishing the same build twice (a re-run of the workflow, or an admin
-- re-uploading an identical file) must not create a second row. The build is
-- identified by version + version code + the bytes themselves.
create unique index if not exists apk_release_history_build_key
  on public.apk_release_history (version_name, version_code, sha256);

create index if not exists apk_release_history_released_at_idx
  on public.apk_release_history (released_at desc);

-- ---------------------------------------------------------------------------
-- 2. Access control
-- ---------------------------------------------------------------------------
-- Same posture as apk_release: no policy means anon/authenticated can neither
-- read nor write. The public reads release information through the backend's
-- endpoints, which is the only surface that knows what to expose.
alter table public.apk_release_history enable row level security;
revoke all on public.apk_release_history from anon, authenticated;
grant select, insert on public.apk_release_history to service_role;

-- ---------------------------------------------------------------------------
-- 3. Record every publish, once
-- ---------------------------------------------------------------------------
create or replace function public.record_apk_release_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- security definer is required: the GitHub workflow writes through PostgREST
  -- and would otherwise need direct grants on the history table. The function is
  -- never reachable as an API endpoint because it is a trigger, not an RPC, and
  -- execute is revoked below from the public roles.
  insert into public.apk_release_history (
    version_name,
    version_code,
    original_filename,
    file_size,
    sha256,
    released_at,
    published_by
  )
  values (
    new.version_name,
    new.version_code,
    new.original_filename,
    new.file_size,
    new.sha256,
    new.released_at,
    new.published_by
  )
  on conflict (version_name, version_code, sha256) do nothing;

  return null;
end;
$$;

revoke all on function public.record_apk_release_history() from public, anon, authenticated;

drop trigger if exists apk_release_history_capture on public.apk_release;
create trigger apk_release_history_capture
  after insert or update of version_name, version_code, sha256, released_at
  on public.apk_release
  for each row
  execute function public.record_apk_release_history();

-- ---------------------------------------------------------------------------
-- 4. Seed the audit trail with the release that is published today
-- ---------------------------------------------------------------------------
insert into public.apk_release_history (
  version_name,
  version_code,
  original_filename,
  file_size,
  sha256,
  released_at,
  published_by
)
select
  r.version_name,
  r.version_code,
  r.original_filename,
  r.file_size,
  r.sha256,
  r.released_at,
  r.published_by
from public.apk_release r
where r.id = 1
on conflict (version_name, version_code, sha256) do nothing;
