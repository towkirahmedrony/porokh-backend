-- Phase 3: `get_question_bank_facets` computes all six facets from one scan.
--
-- The function called `_qb_base` six times (once per facet, each with its own
-- `p_ignore` so a selected filter does not hide its own facet). One `_qb_base`
-- call spends ~430 ms on the current data, so the filter sheet cost ~2.6 s
-- before it could render.
--
-- The rule that matters is unchanged: a facet ignores its own selection. That
-- only needs a second scan when the selection is actually set. With no filter
-- active — the case the sheet opens in, and the one that pays for all six
-- scans today — every facet shares a single `_qb_base` result.
--
-- Measured on the Singapore project (admission / varsity, no filters):
--   before 2 600-2 900 ms   after  ~450 ms (one scan)
--
-- NOT applied automatically by this repository — apply it explicitly.

create or replace function public.get_question_bank_facets(
  p_level text default null,
  p_track text default null,
  p_include_other_admission_tracks boolean default false,
  p_subject_id text default null,
  p_chapter_id text default null,
  p_topic_id text default null,
  p_institution_id uuid default null,
  p_admission_unit_id uuid default null,
  p_year text default null,
  p_search text default null,
  p_bookmarked_only boolean default false,
  p_mistakes_only boolean default false,
  p_premium_only boolean default false
)
returns table (
  facet text,
  id text,
  parent_id text,
  label_bn text,
  label_en text,
  cnt integer
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_access jsonb;
  v_has_premium boolean := false;
  v_stage text;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_access := public.get_user_access(v_uid);
  v_has_premium := coalesce((v_access ->> 'premium')::boolean, false)
    or coalesce((v_access ->> 'unlimited_all')::boolean, false);

  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    v_stage := null;
  else
    v_stage := public.get_my_stage() ->> 'stage';
  end if;

  return query
  with b_all as (
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, null
    )
  ),
  -- A facet hides its own selection. When that selection is empty the shared
  -- scan already is the "ignore own filter" answer, so no second scan runs.
  b_subject as (
    select * from b_all
    where nullif(btrim(coalesce(p_subject_id, '')), '') is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'subject'
    )
    where nullif(btrim(coalesce(p_subject_id, '')), '') is not null
  ),
  b_chapter as (
    select * from b_all
    where nullif(btrim(coalesce(p_chapter_id, '')), '') is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'chapter'
    )
    where nullif(btrim(coalesce(p_chapter_id, '')), '') is not null
  ),
  b_topic as (
    select * from b_all
    where nullif(btrim(coalesce(p_topic_id, '')), '') is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'topic'
    )
    where nullif(btrim(coalesce(p_topic_id, '')), '') is not null
  ),
  b_institution as (
    select * from b_all
    where p_institution_id is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'institution'
    )
    where p_institution_id is not null
  ),
  b_unit as (
    select * from b_all
    where p_admission_unit_id is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'admission_unit'
    )
    where p_admission_unit_id is not null
  ),
  b_year as (
    select * from b_all
    where nullif(btrim(coalesce(p_year, '')), '') is null
    union all
    select * from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, 'exam_year'
    )
    where nullif(btrim(coalesce(p_year, '')), '') is not null
  )
  select 'subject'::text,
         b.subject_id,
         null::text,
         min(b.s_name_bn),
         min(b.s_name_en),
         count(*)::integer
  from b_subject b
  where b.subject_id is not null
  group by b.subject_id

  union all

  select 'chapter'::text,
         b.chapter_id,
         b.subject_id,
         min(b.c_name_bn),
         min(b.c_name_en),
         count(*)::integer
  from b_chapter b
  where b.chapter_id is not null
  group by b.chapter_id, b.subject_id

  union all

  select 'topic'::text,
         b.topic_id,
         b.chapter_id,
         min(b.t_name_bn),
         min(b.t_name_en),
         count(*)::integer
  from b_topic b
  where b.topic_id is not null
  group by b.topic_id, b.chapter_id

  union all

  select 'institution'::text,
         i.id::text,
         null::text,
         i.name_bn,
         coalesce(i.short_name, i.name_en),
         count(distinct r.question_id)::integer
  from public.question_institution_references r
  join public.institutions i on i.id = r.institution_id and i.type = 'university'
  join b_institution b on b.question_id = r.question_id
  group by i.id, i.name_bn, i.short_name, i.name_en

  union all

  select 'admission_unit'::text,
         au.id::text,
         au.institution_id::text,
         au.name_bn,
         coalesce(au.name_en, au.code),
         count(distinct r.question_id)::integer
  from public.question_institution_references r
  join public.admission_units au on au.id = r.admission_unit_id
  join b_unit b on b.question_id = r.question_id
  where (p_institution_id is null or au.institution_id = p_institution_id)
  group by au.id, au.institution_id, au.name_bn, au.name_en, au.code

  union all

  select 'exam_year'::text,
         y.exam_year,
         null::text,
         y.exam_year,
         y.exam_year,
         count(distinct y.question_id)::integer
  from (
    select r.question_id,
           coalesce(nullif(btrim(r.exam_year_label), ''), r.exam_year::text) as exam_year
    from public.question_institution_references r
    join b_year b on b.question_id = r.question_id
    where (p_institution_id is null or r.institution_id = p_institution_id)
      and (p_admission_unit_id is null or r.admission_unit_id = p_admission_unit_id)
  ) y
  where y.exam_year is not null
  group by y.exam_year

  order by 1, 6 desc;
end;
$function$;

revoke all on function public.get_question_bank_facets(
  text, text, boolean, text, text, text, uuid, uuid, text, text, boolean, boolean, boolean
) from public, anon;
grant execute on function public.get_question_bank_facets(
  text, text, boolean, text, text, text, uuid, uuid, text, text, boolean, boolean, boolean
) to authenticated;
