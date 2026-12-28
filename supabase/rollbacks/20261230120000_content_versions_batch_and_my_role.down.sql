-- Rollback for 20261230120000_content_versions_batch_and_my_role.sql.
--
-- Drops both read functions. get_content_version(text) and the trigger-maintained
-- content_versions table stay, so the app falls back to per-entity version calls
-- and to its table reads for role and permissions.

drop function if exists public.get_content_versions(text[]);
drop function if exists public.get_my_role_and_permissions();
