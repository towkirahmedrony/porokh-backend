-- F2, step 2 of 2 — run ONLY after the new backend (which reads the *_xp keys)
-- is deployed. Until then the old keys are still read by the running code.
--
-- Every key removed here has no reader left:
--   daily_login / streak_7_days / streak_30_days  replaced by the *_xp keys
--   signup_bonus                                  never read (no signup XP exists)
--   group_battle_win                              read only by removed dead code;
--                                                 group battle XP comes from the
--                                                 group settings table instead
--   daily_login_coins / streak_7_days_coins / streak_30_days_coins
--                                                 never read (no coin reward path)
--
-- Verified by reading every xp_rules reader in the backend after the F2 change.

update public.app_configs
   set value = value
             - 'daily_login'
             - 'streak_7_days'
             - 'streak_30_days'
             - 'signup_bonus'
             - 'group_battle_win'
             - 'daily_login_coins'
             - 'streak_7_days_coins'
             - 'streak_30_days_coins'
 where key = 'xp_rules';
