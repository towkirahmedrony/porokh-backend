-- Staff activity & login-attempt log for the admin panel monitoring tab.
--
-- The legacy admin_login_history / admin_performance_stats tables exist but
-- nothing ever wrote to them, so the Admin Performance tab was permanently
-- empty. This table records every staff-relevant event (login success /
-- failure, logout, page view, action, permission denied) with who, their
-- email/role, where from (IP + user agent) and when. Login events are also
-- dual-written to admin_login_history by the backend so existing consumers
-- (dashboard health failed-login count, profile security section) work.
--
-- Writes happen only through the backend service role. RLS is enabled with
-- no policies for anon/authenticated: direct client reads are denied, the
-- backend mediates reads (super-admin only).

create table if not exists public.staff_activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  staff_email text,
  staff_role text,
  event_type text not null,
  page_path text,
  action text,
  outcome text not null default 'success',
  failure_reason text,
  ip_address text,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists staff_activity_logs_created_idx
  on public.staff_activity_logs (created_at desc);
create index if not exists staff_activity_logs_user_created_idx
  on public.staff_activity_logs (user_id, created_at desc);
create index if not exists staff_activity_logs_event_created_idx
  on public.staff_activity_logs (event_type, created_at desc);
create index if not exists staff_activity_logs_email_created_idx
  on public.staff_activity_logs (lower(staff_email), created_at desc);

alter table public.staff_activity_logs enable row level security;
revoke all on public.staff_activity_logs from anon, authenticated;

comment on table public.staff_activity_logs is
  'Staff panel activity: logins (success/failure), page views, actions and permission denials. Backend service-role only.';
