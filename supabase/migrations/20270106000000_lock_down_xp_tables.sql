-- F7: these three tables were writable by anon and authenticated at the grant
-- level. RLS denied the writes, but a single future permissive policy would
-- have let any client rewrite the level ladder, the XP config or the day's
-- activity row (and with it xp_earned).
--
-- Verified no client writes to them with a user token: every browser-side use
-- of levels_master / user_daily_activities / app_configs is a SELECT, and the
-- backend writes them through the service role.

revoke insert, update, delete on public.levels_master from anon, authenticated;
revoke insert, update, delete on public.user_daily_activities from anon, authenticated;
revoke insert, update, delete on public.app_configs from anon, authenticated;
