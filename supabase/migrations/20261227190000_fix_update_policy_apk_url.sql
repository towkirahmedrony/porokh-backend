-- Replace the retired Vercel download path with the canonical Supabase Storage
-- object.
--
-- `https://porokhbd.vercel.app/downloads/porokh.apk` returns the SPA HTML (the
-- deployment is paused), so a mandatory APK update could never complete. The
-- canonical object is `porokh-apk/releases/latest/Porokh.apk`, the same URL the
-- release API and the GitHub publisher use. The backend also rewrites this
-- field on read, so an older row can never send a device to the broken path
-- even before this migration runs.

update public.app_configs
set value = jsonb_set(
  value,
  '{apk_download_url}',
  to_jsonb(
    'https://hugqmqjxkxpnvyqedtrx.supabase.co/storage/v1/object/public/porokh-apk/releases/latest/Porokh.apk'::text
  ),
  true
)
where key = 'update_policy'
  and (
    value->>'apk_download_url' like 'https://porokhbd.vercel.app/%'
    or value->>'apk_download_url' like 'http://porokhbd.vercel.app/%'
  );
