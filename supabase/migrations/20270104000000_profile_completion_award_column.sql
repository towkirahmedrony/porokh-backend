-- One-shot profile-completion XP claim marker.
--
-- The award used to be inferred from "the profile was incomplete, now it is
-- complete", which can be replayed forever by clearing avatar_url and setting
-- it again. A stored timestamp makes the reward a one-shot claim owned by the
-- database instead of a comparison between two snapshots.

alter table public.profiles
  add column if not exists profile_completion_awarded_at timestamptz;

comment on column public.profiles.profile_completion_awarded_at is
  'Set once, when the profile-completion XP was granted. NULL means still claimable.';

-- Every profile that is already complete has been served by the old logic (or
-- is presumed to have been) and must never be paid again.
update public.profiles
   set profile_completion_awarded_at = now()
 where profile_completion_awarded_at is null
   and nullif(btrim(coalesce(avatar_url, '')), '') is not null
   and nullif(btrim(coalesce(institution, '')), '') is not null
   and nullif(btrim(coalesce(hsc_batch, '')), '') is not null;
