-- One-shot profile-completion XP.
--
-- The claim and the payout are the same UPDATE, gated on the claim timestamp
-- still being NULL. Two parallel callers race on the same row: the winner sets
-- the timestamp and credits the XP, and the loser re-evaluates the WHERE clause
-- after the winner commits, updates zero rows and returns 0.
--
-- "Complete" is the same definition the endpoint used: avatar_url, institution
-- and hsc_batch all present and not blank (an empty string is not completion).

create or replace function public.award_profile_completion_xp(
  p_user_id uuid,
  p_xp integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
  v_xp integer := greatest(coalesce(p_xp, 0), 0);
begin
  if p_user_id is null then
    return 0;
  end if;

  update public.profiles
     set profile_completion_awarded_at = now(),
         total_xp = coalesce(total_xp, 0) + v_xp
   where id = p_user_id
     and profile_completion_awarded_at is null
     and nullif(btrim(coalesce(avatar_url, '')), '') is not null
     and nullif(btrim(coalesce(institution, '')), '') is not null
     and nullif(btrim(coalesce(hsc_batch, '')), '') is not null;

  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    return 0;
  end if;

  return v_xp;
end;
$$;

-- Only the backend may pay XP; a signed-in client must never reach this.
revoke all on function public.award_profile_completion_xp(uuid, integer) from public, anon, authenticated;

grant execute on function public.award_profile_completion_xp(uuid, integer) to service_role;
