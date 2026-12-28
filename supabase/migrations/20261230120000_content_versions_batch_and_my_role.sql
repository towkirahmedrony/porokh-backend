-- Two read-side reductions for app startup.
--
-- 1. get_content_versions(p_entities text[])
--    The client caches on-device content by a per-entity version token. A cold
--    start that touches several collections called get_content_version() once
--    per collection. This returns the same tokens for a whole list in one call.
--    Values are identical to the single-entity function: '0' when a row is
--    missing, otherwise the counter as text.
--
-- 2. get_my_role_and_permissions()
--    Login used to make three sequential reads (auth user, own user_roles row,
--    then the role's permissions) for data that is one row plus one array. This
--    answers both in a single call for the *calling* user only: the user id
--    comes from auth.uid(), never from an argument, so it cannot be pointed at
--    another account. SECURITY DEFINER is used because the rules for which
--    role permissions a student may enumerate belong to the database, not to
--    the client; the result is the same row and permission set the client read
--    before, and a missing role still resolves to 'student'.

-- 1. Batched content versions ------------------------------------------------
create or replace function public.get_content_versions(p_entities text[])
returns table (entity text, version text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    req.entity,
    coalesce(cv.version::text, '0') as version
  from (
    select distinct e as entity
      from unnest(coalesce(p_entities, '{}'::text[])) as e
     where e is not null
  ) req
  left join public.content_versions cv on cv.entity = req.entity;
$$;

comment on function public.get_content_versions(text[]) is
  'On-device cache version tokens for several entities in one call. Same values as get_content_version().';

revoke all on function public.get_content_versions(text[]) from public;
grant execute on function public.get_content_versions(text[]) to anon, authenticated, service_role;

-- 2. Own role and permissions ------------------------------------------------
create or replace function public.get_my_role_and_permissions()
returns table (role text, permissions text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select ur.role
    into v_role
    from public.user_roles ur
   where ur.user_id = v_uid
     and ur.is_active is true
   order by ur.created_at
   limit 1;

  v_role := coalesce(v_role, 'student');

  return query
  select
    v_role,
    coalesce(
      array_agg(p.action order by p.action) filter (where p.action is not null),
      '{}'::text[]
    )
  from public.role_permissions rp
  join public.permissions p on p.id = rp.permission_id
  where rp.role = v_role;
end;
$$;

comment on function public.get_my_role_and_permissions() is
  'Role and permission actions of the calling user (auth.uid()), in one read. Defaults to student with no elevated permissions.';

revoke all on function public.get_my_role_and_permissions() from public, anon;
grant execute on function public.get_my_role_and_permissions() to authenticated, service_role;
