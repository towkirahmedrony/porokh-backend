-- HISTORY RECORD ONLY.
-- This migration is already applied in the live Supabase project
-- (migration name: staff_read_only_access_control).
-- It is saved here for repository history and MUST NOT be re-executed.
--
-- Summary of what the live migration created:
--   * staff_access_controls table + RLS (own row read, super_admin read all, no direct writes)
--   * permissions.is_write (false for users.read, analytics.read, audit_logs.read)
--   * has_permission(action) updated to be view-level (uses has_permission + access control)
--   * can_write(action) write-level check for auth.uid()
--   * staff_access_allows(p_user_id, p_action, p_write) service_role only
--   * set_staff_access(p_target_user_id, p_access_mode, p_denied_permissions,
--       p_write_until, p_reason) callable by super_admin with own JWT; writes audit log

-- ---------------------------------------------------------------------------
-- 1. Access control table
-- ---------------------------------------------------------------------------
create table if not exists public.staff_access_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  access_mode text not null default 'full' check (access_mode in ('full','read_only')),
  denied_permissions text[] not null default '{}',
  write_until timestamptz,
  reason text,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.staff_access_controls enable row level security;

revoke all on public.staff_access_controls from anon, authenticated;
grant select on public.staff_access_controls to authenticated;

drop policy if exists staff_access_controls_self_read on public.staff_access_controls;
create policy staff_access_controls_self_read on public.staff_access_controls
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid()
        and ur.role = 'super_admin'
        and ur.is_active is true
    )
  );

-- ---------------------------------------------------------------------------
-- 2. permissions.is_write
-- ---------------------------------------------------------------------------
alter table public.permissions
  add column if not exists is_write boolean not null default true;

update public.permissions set is_write = false
  where action in ('users.read', 'analytics.read', 'audit_logs.read');

-- ---------------------------------------------------------------------------
-- 3. has_permission(action): view-level check for auth.uid()
-- ---------------------------------------------------------------------------
create or replace function public.has_permission(p_action text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role = ur.role
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = auth.uid()
      and ur.is_active is true
      and p.action = p_action
      and exists (
        select 1 from public.profiles pr
        where pr.id = auth.uid() and pr.account_status = 'active'
      )
      and not exists (
        select 1 from public.staff_access_controls c
        where c.user_id = auth.uid()
          and p_action = any(c.denied_permissions)
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. can_write(action): write-level check for auth.uid()
-- ---------------------------------------------------------------------------
create or replace function public.can_write(p_action text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_permission(p_action)
    and not exists (
      select 1 from public.staff_access_controls c
      where c.user_id = auth.uid()
        and c.access_mode = 'read_only'
        and (c.write_until is null or c.write_until <= now())
    )
    and not exists (
      select 1 from public.staff_access_controls c
      where c.user_id = auth.uid()
        and p_action = any(c.denied_permissions)
    );
$$;

-- ---------------------------------------------------------------------------
-- 5. staff_access_allows: service_role only, used by backend guard
-- ---------------------------------------------------------------------------
create or replace function public.staff_access_allows(
  p_user_id uuid,
  p_action text,
  p_write boolean default false
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.user_roles ur
      join public.role_permissions rp on rp.role = ur.role
      join public.permissions p on p.id = rp.permission_id
      where ur.user_id = p_user_id
        and ur.is_active is true
        and p.action = p_action
        and exists (
          select 1 from public.profiles pr
          where pr.id = p_user_id and pr.account_status = 'active'
        )
    )
    and not exists (
      select 1 from public.staff_access_controls c
      where c.user_id = p_user_id
        and (p_action = any(c.denied_permissions)
          or (p_write is true
              and c.access_mode = 'read_only'
              and (c.write_until is null or c.write_until <= now())))
    );
$$;

revoke all on function public.staff_access_allows(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.staff_access_allows(uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. set_staff_access: super_admin only, caller JWT, writes audit log
-- ---------------------------------------------------------------------------
create or replace function public.set_staff_access(
  p_target_user_id uuid,
  p_access_mode text,
  p_denied_permissions text[] default '{}',
  p_write_until timestamptz default null,
  p_reason text default ''
)
returns public.staff_access_controls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_target_role text;
  v_row public.staff_access_controls;
begin
  if v_actor is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_actor and ur.role = 'super_admin' and ur.is_active is true
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_access_mode not in ('full','read_only') then
    raise exception 'Invalid access mode' using errcode = '22023';
  end if;

  if p_access_mode = 'full' and p_write_until is not null then
    raise exception 'write_until requires read_only' using errcode = '22023';
  end if;

  if coalesce(length(trim(p_reason)), 0) < 3 then
    raise exception 'Reason is required' using errcode = '22023';
  end if;

  select ur.role into v_target_role
  from public.user_roles ur
  where ur.user_id = p_target_user_id
    and ur.is_active is true
    and ur.role in ('admin','moderator','editor','teacher')
  limit 1;

  if v_target_role is null then
    raise exception 'Target is not a staff account' using errcode = '22023';
  end if;

  insert into public.staff_access_controls(
    user_id, access_mode, denied_permissions, write_until, reason, updated_by, updated_at
  ) values (
    p_target_user_id, p_access_mode, coalesce(p_denied_permissions, '{}'),
    p_write_until, p_reason, v_actor, now()
  )
  on conflict (user_id) do update set
    access_mode = excluded.access_mode,
    denied_permissions = excluded.denied_permissions,
    write_until = excluded.write_until,
    reason = excluded.reason,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning * into v_row;

  insert into public.security_audit_logs(
    actor_user_id, target_user_id, action, resource_type, resource_id, new_values, outcome
  ) values (
    v_actor, p_target_user_id, 'staff_access.updated', 'staff_access_control',
    p_target_user_id::text,
    jsonb_build_object(
      'access_mode', p_access_mode,
      'denied_permissions', coalesce(p_denied_permissions, '{}'),
      'write_until', p_write_until,
      'reason', p_reason
    ),
    'success'
  );

  return v_row;
end;
$$;

revoke all on function public.set_staff_access(uuid, text, text[], timestamptz, text) from public, anon;
grant execute on function public.set_staff_access(uuid, text, text[], timestamptz, text) to authenticated;
