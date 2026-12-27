-- The next APK release is 1.0.6 (versionCode 10006). Keep the release policy
-- metadata aligned with the build the website and release API will serve.
--
-- The minimum supported version is deliberately left at 1.0.0 and enforcement
-- stays off; this only updates the "latest released APK" identity used by the
-- optional update prompt and the admin version information card.

update public.app_configs
set value = jsonb_set(
  value,
  '{latest_native_version}',
  to_jsonb('1.0.6'::text),
  true
)
where key = 'update_policy'
  and value->>'latest_native_version' <> '1.0.6';
