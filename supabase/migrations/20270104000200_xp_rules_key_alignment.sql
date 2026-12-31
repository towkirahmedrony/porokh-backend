-- F2, step 1 of 2 — run BEFORE the backend that reads the *_xp keys.
--
-- The backend used to read daily_login / streak_7_days / streak_30_days while
-- the admin panel wrote daily_login_xp / streak_7_days_xp / streak_30_days_xp,
-- so the two values disagreed. The readers now use the *_xp keys; this copies
-- the value that was actually in force into them so no payout changes.
--
-- The old keys stay in place for now: the running (old) backend still reads
-- them, so both must be correct until the new backend is deployed.

update public.app_configs
   set value = value || jsonb_build_object(
         'daily_login_xp',
           case when (value ->> 'daily_login') ~ '^[0-9]+$'
                then (value ->> 'daily_login')::int else 10 end,
         'streak_7_days_xp',
           case when (value ->> 'streak_7_days') ~ '^[0-9]+$'
                then (value ->> 'streak_7_days')::int else 50 end,
         'streak_30_days_xp',
           case when (value ->> 'streak_30_days') ~ '^[0-9]+$'
                then (value ->> 'streak_30_days')::int else 200 end
       )
 where key = 'xp_rules';
