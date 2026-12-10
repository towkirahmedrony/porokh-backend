-- Enterprise report exports: generated CSV files in Supabase Storage.
--
-- The `report_exports` table already tracks each admin export request
-- (report_type, filters, status, file_url, generated_at); this migration only
-- adds the private bucket the generated CSVs are uploaded to. The bucket is
-- deliberately NOT public and has no read/write policies: uploads come from
-- the backend holding the service-role key, and downloads are handed out as
-- short-lived signed URLs by GET /api/v1/enterprise/reports. `file_url`
-- stores the object path (e.g. `financial-7.csv`), never a public URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'report-exports',
  'report-exports',
  false,
  10485760, -- 10 MiB; the backend caps exports at 10k rows
  array[
    'text/csv',
    'application/csv',
    'text/plain'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Defence in depth: drop any policies a previous setup may have left behind.
-- There must be no anon/authenticated read or write access to export files;
-- the service role bypasses RLS for the backend's upload and signed URLs.
drop policy if exists "report-exports public read" on storage.objects;
drop policy if exists "report-exports read" on storage.objects;
drop policy if exists "report-exports write" on storage.objects;
