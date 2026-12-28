-- Backfill user_daily_activities.study_time_minutes from exam_history.
--
-- time_taken is stored in seconds. One activity row is per Asia/Dhaka day.
-- Only existing activity rows are updated; no rows are invented.

update public.user_daily_activities u
   set study_time_minutes = s.minutes
  from (
    select h.user_id,
           (h.submitted_at at time zone 'Asia/Dhaka')::date as activity_date,
           round(sum(coalesce(h.time_taken, 0)) / 60.0)::int as minutes
      from public.exam_history h
     where h.submitted_at is not null
       and coalesce(h.status, '') <> 'fraud_detected'
     group by 1, 2
  ) s
 where u.user_id = s.user_id
   and u.activity_date = s.activity_date;
