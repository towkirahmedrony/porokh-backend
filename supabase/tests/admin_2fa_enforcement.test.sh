#!/usr/bin/env bash
# Verifies the F-01 migration against a throwaway Postgres 17 container.
# Usage: bash supabase/tests/admin_2fa_enforcement.test.sh
# Never touches a real Supabase project.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MIGRATION="$HERE/../migrations/20261228120000_admin_2fa_enforcement.sql"
NAME="${NAME:-porokh-2fa-test}"

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw postgres:17-alpine >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do
  docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done

run() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -At -f - ; }

run <<'SQL'
create schema if not exists auth;
create table auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table public.profiles (
  id uuid primary key,
  account_status text not null default 'active',
  is_2fa_enabled boolean not null default false
);
create table public.user_roles (
  id bigserial primary key,
  user_id uuid not null,
  role text not null,
  is_active boolean not null default true
);
create table public.admin_auth_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  auth_session_id uuid not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid
);
insert into auth.users(id) values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333');
insert into public.profiles(id, account_status, is_2fa_enabled) values
  ('11111111-1111-1111-1111-111111111111','active', true),
  ('22222222-2222-2222-2222-222222222222','active', false),
  ('33333333-3333-3333-3333-333333333333','active', false);
insert into public.user_roles(user_id, role) values
  ('11111111-1111-1111-1111-111111111111','admin'),
  ('22222222-2222-2222-2222-222222222222','super_admin'),
  ('33333333-3333-3333-3333-333333333333','student');
grant usage on schema public to authenticated, service_role;
grant execute on function auth.uid() to authenticated, service_role;
grant execute on function auth.jwt() to authenticated, service_role;
grant select, insert, update on public.profiles, public.user_roles, public.admin_auth_sessions to authenticated, service_role;
SQL

run < "$MIGRATION"

run <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111', false);
select set_config('request.jwt.claims','{"session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
do $$
begin
  perform public.register_admin_auth_session();
  raise exception 'FAIL: 2FA-enabled admin was registered';
exception when others then
  if sqlerrm <> 'two_factor_required' then raise; end if;
  raise notice 'PASS: 2FA-enabled admin refused (%)', sqlerrm;
end $$;

select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222', false);
select set_config('request.jwt.claims','{"session_id":"bbbbbbbb-2222-2222-2222-222222222222"}', false);
select case when public.register_admin_auth_session() is not null then 'PASS: non-2FA admin registered' else 'FAIL' end;
reset role;

select case when public.consume_admin_totp_step('11111111-1111-1111-1111-111111111111', 100) then 'PASS: first step consumed' else 'FAIL' end;
select case when not public.consume_admin_totp_step('11111111-1111-1111-1111-111111111111', 100) then 'PASS: replay rejected' else 'FAIL: replay accepted' end;
select case when not public.consume_admin_totp_step('11111111-1111-1111-1111-111111111111', 99) then 'PASS: older step rejected' else 'FAIL' end;
select case when public.consume_admin_totp_step('11111111-1111-1111-1111-111111111111', 101) then 'PASS: next step accepted' else 'FAIL' end;

select case when public.record_admin_2fa_session('11111111-1111-1111-1111-111111111111','aaaaaaaa-1111-1111-1111-111111111111') is not null
            then 'PASS: verified session recorded' else 'FAIL' end;
select case when (select two_factor_verified_at is not null from public.admin_auth_sessions where auth_session_id='aaaaaaaa-1111-1111-1111-111111111111')
            then 'PASS: two_factor_verified_at set' else 'FAIL' end;
select case when public.record_admin_2fa_session('11111111-1111-1111-1111-111111111111','aaaaaaaa-1111-1111-1111-111111111111') is not null
            then 'PASS: recording is idempotent' else 'FAIL' end;

do $$
begin
  perform public.record_admin_2fa_session('33333333-3333-3333-3333-333333333333','cccccccc-3333-3333-3333-333333333333');
  raise exception 'FAIL: student recorded';
exception when others then
  if sqlerrm <> 'forbidden' then raise; end if;
  raise notice 'PASS: student refused';
end $$;

select case when has_function_privilege('anon','public.consume_admin_totp_step(uuid,bigint)','execute') then 'FAIL: anon can consume' else 'PASS: anon has no consume privilege' end;
select case when has_function_privilege('authenticated','public.record_admin_2fa_session(uuid,uuid)','execute') then 'FAIL: authenticated can record' else 'PASS: authenticated cannot record 2FA sessions' end;
select case when has_function_privilege('service_role','public.record_admin_2fa_session(uuid,uuid)','execute') then 'PASS: service_role can record' else 'FAIL' end;
SQL
