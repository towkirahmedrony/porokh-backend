-- These three cache tables have no readers, writers, functions, views or cron
-- jobs in the application or the database. The leaderboard service reads
-- profiles/study_groups directly; group_leaderboard_cache keeps its own cron
-- refresh and is not affected.
drop table if exists public.leaderboard_cache;
drop table if exists public.global_leaderboard_cache;
drop table if exists public.exam_activity_cache;
