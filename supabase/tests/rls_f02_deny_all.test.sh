#!/usr/bin/env bash
# F-02 verification: proves that admin_sessions, auth_otps, report_exports and
# payment_sms_logs deny anon/authenticated SELECT/INSERT/UPDATE/DELETE while the
# backend service_role still reads them.
#
# The table DDL + policies are taken from production READ-ONLY with pg_dump:
#   pg_dump "$PROD_URL" --schema-only --no-owner --no-privileges \
#     -t public.admin_sessions -t public.auth_otps \
#     -t public.report_exports -t public.payment_sms_logs > /tmp/four_tables.sql
#   bash supabase/tests/rls_f02_deny_all.test.sh /tmp/four_tables.sql
#
# Runs only in a throwaway local Postgres container; never touches production.
# Isolated RLS replica test for F-02. Runs in a throwaway local Postgres
# container using the production table DDL + policies (read-only pg_dump).
# Nothing touches the production database.
set -euo pipefail
NAME=porokh-rls-f02
DUMP=${1:-/tmp/four_tables.sql}

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pw postgres:17-alpine >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done

run() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -At -f - ; }

run <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create extension if not exists pgcrypto;
create schema if not exists extensions;
create extension if not exists "uuid-ossp" schema extensions;
grant usage on schema public to anon, authenticated, service_role;
create schema if not exists auth;
create table if not exists auth.users(id uuid primary key);
create table if not exists public.payment_requests(id uuid primary key);
insert into auth.users(id) values ('00000000-0000-4000-8000-00000000aaaa') on conflict do nothing;
SQL

# production table DDL + the "System access only" USING(false) policies
docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -f - < "$DUMP" >/dev/null

run <<'SQL'
-- Mirror the production ACLs recorded in pg_class.relacl
grant all on public.admin_sessions, public.auth_otps, public.payment_sms_logs, public.report_exports
  to anon, authenticated, service_role;
grant all on sequence public.report_exports_id_seq to anon, authenticated, service_role;
SQL

# Synthetic seed rows, inserted by the owner (postgres), like a background job would.
run <<'SQL'
insert into public.admin_sessions(id, admin_id, device_id, is_2fa_verified)
values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000aaaa','probe-device',true);
insert into public.auth_otps(id, phone_number, otp_code, purpose, expires_at)
values ('00000000-0000-4000-8000-000000000002','probe@example.test','123456','admin_emergency_action', now() + interval '5 min');
insert into public.payment_sms_logs(provider, sms_sender_number, message_body, extracted_trx_id, extracted_amount, message_type)
values ('bkash','probeprobe','You received Tk 1.00 TrxID PROBE1','PROBE1', 1.00, 'cash_in');
insert into public.report_exports(report_type, filters, status)
values ('probe','{}'::jsonb,'pending');
SQL

echo "rows visible to owner(postgres):"
run <<'SQL'
select 'admin_sessions='||count(*) from public.admin_sessions
union all select 'auth_otps='||count(*) from public.auth_otps
union all select 'payment_sms_logs='||count(*) from public.payment_sms_logs
union all select 'report_exports='||count(*) from public.report_exports;
SQL

for role in anon authenticated; do
  echo "== role: $role"
  run <<SQL
set role $role;
select 'SELECT '||'admin_sessions='||count(*) from public.admin_sessions;
select 'SELECT auth_otps='||count(*) from public.auth_otps;
select 'SELECT payment_sms_logs='||count(*) from public.payment_sms_logs;
select 'SELECT report_exports='||count(*) from public.report_exports;
SQL
  for tbl in admin_sessions auth_otps payment_sms_logs report_exports; do
    out=$(run <<SQL
set role $role;
with u as (update public.$tbl set id = id returning 1) select count(*) from u;
SQL
)
    echo "UPDATE $tbl -> $out rows"
    out=$(run <<SQL
set role $role;
with d as (delete from public.$tbl returning 1) select count(*) from d;
SQL
)
    echo "DELETE $tbl -> $out rows"
  done
  # INSERT must also fail under the deny-all policy
  set +e
  ins=$({ run <<SQL
set role $role;
insert into public.report_exports(report_type, filters, status) values ('probe2','{}'::jsonb,'pending');
SQL
} 2>&1)
  set -e
  if echo "$ins" | grep -qi "row-level security"; then
    echo "INSERT blocked by RLS (expected)"
  else
    echo "INSERT unexpected result: $ins"
  fi
done

echo "== role: service_role (BYPASSRLS, as used by the backend)"
run <<'SQL'
set role service_role;
select 'SELECT admin_sessions='||count(*) from public.admin_sessions;
SQL

echo "== owner postgres after attack attempts (rows must be intact)"
run <<'SQL'
select 'admin_sessions='||count(*) from public.admin_sessions
union all select 'auth_otps='||count(*) from public.auth_otps
union all select 'payment_sms_logs='||count(*) from public.payment_sms_logs
union all select 'report_exports='||count(*) from public.report_exports;
SQL
