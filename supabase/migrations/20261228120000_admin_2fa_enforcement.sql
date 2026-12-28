-- Admin 2FA enforcement (F-01).
--
-- Problems fixed:
--   * Any valid Supabase session of an admin/super_admin was accepted by
--     rbacGuard, because register_admin_auth_session() recorded it without
--     checking that the second factor had been presented.
--   * The TOTP code itself could be replayed inside its 30 second window.
--
-- This migration is additive only: one nullable column, one small ledger table
-- and three SECURITY DEFINER functions. Existing administrator 2FA secrets are
-- untouched.

-- 1. Which session was proven with a TOTP (or a trusted device) ---------------
alter table public.admin_auth_sessions
  add column if not exists two_factor_verified_at timestamptz;

comment on column public.admin_auth_sessions.two_factor_verified_at is
  'Set by the backend (service role) only after a TOTP or trusted-device login. Required for 2FA-enabled staff accounts.';

-- 2. TOTP replay ledger -------------------------------------------------------
create table if not exists public.admin_totp_replay (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  last_step  bigint not null,
  updated_at timestamptz not null default now()
);

alter table public.admin_totp_replay enable row level security;
revoke all on public.admin_totp_replay from public, anon, authenticated;
grant select, insert, update, delete on public.admin_totp_replay to service_role;

comment on table public.admin_totp_replay is
  'Highest TOTP time step consumed per administrator. Blocks replay of a valid code within its window.';

-- 3. Consume a TOTP step (service role only) ---------------------------------
create or replace function public.consume_admin_totp_step(
  p_user_id uuid,
  p_step bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer := 0;
begin
  if p_user_id is null or p_step is null then
    return false;
  end if;

  insert into public.admin_totp_replay(user_id, last_step, updated_at)
  values (p_user_id, p_step, now())
  on conflict (user_id) do update
    set last_step = excluded.last_step,
        updated_at = now()
    where public.admin_totp_replay.last_step < excluded.last_step;

  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.consume_admin_totp_step(uuid, bigint) from public, anon, authenticated;
grant execute on function public.consume_admin_totp_step(uuid, bigint) to service_role;

-- 4. Record a 2FA-verified admin session (service role only) -----------------
create or replace function public.record_admin_2fa_session(
  p_user_id uuid,
  p_auth_session_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_user_id is null or p_auth_session_id is null then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.user_roles ur
    join public.profiles pr on pr.id = ur.user_id and pr.account_status = 'active'
    where ur.user_id = p_user_id and ur.is_active is true
      and ur.role in ('super_admin', 'admin', 'moderator', 'editor', 'teacher')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.admin_auth_sessions(user_id, auth_session_id, two_factor_verified_at)
  values (p_user_id, p_auth_session_id, now())
  on conflict (auth_session_id) do update
    set two_factor_verified_at = now(),
        last_seen_at = now()
    where public.admin_auth_sessions.user_id = excluded.user_id
      and public.admin_auth_sessions.revoked_at is null;

  select s.id into v_id
  from public.admin_auth_sessions s
  where s.auth_session_id = p_auth_session_id
    and s.user_id = p_user_id
    and s.revoked_at is null
    and s.two_factor_verified_at is not null;

  if v_id is null then
    raise exception 'session could not be recorded' using errcode = '42501';
  end if;

  return v_id;
end;
$$;

revoke all on function public.record_admin_2fa_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_admin_2fa_session(uuid, uuid) to service_role;

-- 5. Harden the self-registration RPC ---------------------------------------
-- Staff without 2FA keep the password-only policy, so the RPC stays available
-- to them. It now refuses any account that requires 2FA: those sessions may
-- only be recorded by record_admin_2fa_session() after a TOTP proof.
create or replace function public.register_admin_auth_session()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
  v_id uuid;
  v_two_factor boolean := false;
begin
  if v_user is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_user and ur.is_active is true and ur.role in ('admin', 'super_admin')
      and exists (select 1 from public.profiles pr where pr.id = v_user and pr.account_status = 'active')
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(pr.is_2fa_enabled, false) into v_two_factor
  from public.profiles pr where pr.id = v_user;

  if v_two_factor then
    raise exception 'two_factor_required' using errcode = '42501';
  end if;

  v_session := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  if v_session is null then
    raise exception 'session unavailable' using errcode = '22023';
  end if;

  insert into public.admin_auth_sessions(user_id, auth_session_id)
  values (v_user, v_session)
  on conflict (auth_session_id) do update
    set last_seen_at = now()
    where public.admin_auth_sessions.user_id = excluded.user_id
      and public.admin_auth_sessions.revoked_at is null;

  select s.id into v_id from public.admin_auth_sessions s
  where s.auth_session_id = v_session and s.user_id = v_user;

  if v_id is null then
    raise exception 'session identity mismatch' using errcode = '42501';
  end if;

  return v_id;
end;
$$;

revoke all on function public.register_admin_auth_session() from public, anon;
revoke all on function public.register_admin_auth_session() from service_role;
grant execute on function public.register_admin_auth_session() to authenticated;
