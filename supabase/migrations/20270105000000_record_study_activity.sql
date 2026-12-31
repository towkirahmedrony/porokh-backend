-- F3 + F5: one atomic write for the day's activity and its XP.
--
-- Before this the day's row was read without a lock, the reward was decided in
-- Node and written back, and the exam XP went to profiles.total_xp in a
-- separate call. Two concurrent submissions could both read exams_taken = 0
-- and both pay the "first session of the day" reward, and the exam XP never
-- reached user_daily_activities.xp_earned at all.
--
-- This function owns the whole step: the row is created if missing, locked,
-- the "first session" decision is made under the lock, and the exam XP and the
-- daily reward land in xp_earned and profiles.total_xp together. The caller
-- supplies the amounts; the database decides whether this call is the first
-- session of the day and therefore whether the reward applies.

create or replace function public.record_study_activity(
  p_user_id uuid,
  p_exam_xp integer,
  p_reward_xp integer,
  p_study_time_minutes integer
)
returns table (
  xp_awarded integer,
  first_session boolean,
  xp_earned integer,
  exams_taken integer,
  total_xp_before integer,
  total_xp_after integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The same calendar day the heatmap and the streak triggers use.
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_first boolean;
  v_award integer;
  v_earned integer;
  v_exams integer;
  v_before integer;
  v_after integer;
begin
  if p_user_id is null then
    return;
  end if;

  -- Create the day's row if it does not exist yet. A concurrent insert blocks
  -- here on the unique index and then sees the winner's row below.
  insert into public.user_daily_activities (user_id, activity_date)
  values (p_user_id, v_today)
  on conflict (user_id, activity_date) do nothing;

  select (a.exams_taken = 0), a.xp_earned, a.exams_taken
    into v_first, v_earned, v_exams
    from public.user_daily_activities a
   where a.user_id = p_user_id
     and a.activity_date = v_today
     for update;

  if not found then
    return;
  end if;

  select coalesce(p.total_xp, 0) into v_before
    from public.profiles p
   where p.id = p_user_id;

  v_award := greatest(coalesce(p_exam_xp, 0), 0)
           + case when v_first then greatest(coalesce(p_reward_xp, 0), 0) else 0 end;

  update public.user_daily_activities a
     set exams_taken = a.exams_taken + 1,
         study_time_minutes = greatest(
           a.study_time_minutes,
           greatest(coalesce(p_study_time_minutes, 0), 0)
         ),
         xp_earned = a.xp_earned + v_award,
         updated_at = now()
   where a.user_id = p_user_id
     and a.activity_date = v_today;

  if v_award > 0 then
    update public.profiles p
       set total_xp = coalesce(p.total_xp, 0) + v_award
     where p.id = p_user_id
    returning p.total_xp into v_after;
  end if;

  -- The real before/after totals, so a level-up notification can never be
  -- triggered by an XP amount the profile never actually gained.
  return query select v_award, v_first, v_earned + v_award, v_exams + 1,
                      v_before, coalesce(v_after, v_before);
end;
$$;

-- Only the backend may move a student's XP.
revoke all on function public.record_study_activity(uuid, integer, integer, integer)
  from public, anon, authenticated;

grant execute on function public.record_study_activity(uuid, integer, integer, integer)
  to service_role;
