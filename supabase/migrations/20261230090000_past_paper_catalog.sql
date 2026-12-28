-- Past-paper catalog of the question bank in one request.
--
-- The institution shelf (question bank → প্রতিষ্ঠান ভিত্তিক) was built by the app
-- from four sequential reads: exam_papers, student_exam_question_counts,
-- admission_units and institutions. On a cold start — first login, nothing in
-- the on-device cache yet — that is four round trips to the database, plus the
-- id arrays in the request URLs. This function returns the same rows with one
-- statement and one round trip.
--
-- One row per published admission paper: institution → unit → paper, with the
-- served-question count from the same rule student_exam_question_counts uses
-- (published, active, not deleted). A paper with no served question still
-- appears with a count of 0, exactly as the left join in that function did.
--
-- SECURITY DEFINER because students cannot read `questions`; the function never
-- returns question content, only a count. Every row filter mirrors the RLS the
-- client read under, so nothing becomes visible that the client could not
-- already see: published papers only, active units only (plus inactive units
-- for admins, who may read them today through admission_units_staff_select),
-- institutions as before. No answer key and no question body is reachable here.
create or replace function public.get_past_paper_catalog()
returns table (
  institution_id uuid,
  institution_name_bn text,
  institution_name_en text,
  institution_short_name text,
  institution_logo_url text,
  institution_type text,
  unit_id uuid,
  unit_name_bn text,
  unit_name_en text,
  unit_code text,
  unit_display_order integer,
  paper_id text,
  paper_title text,
  paper_title_en text,
  paper_exam_year_label text,
  paper_exam_session text,
  paper_shift text,
  paper_paper_set text,
  paper_duration_min integer,
  paper_total_marks numeric,
  paper_default_negative_marks numeric,
  paper_is_premium boolean,
  paper_created_at timestamptz,
  question_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean;
begin
  if v_uid is null and coalesce((auth.jwt() ->> 'role')::text, '') <> 'service_role' then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_is_admin := public.is_admin();

  return query
  with papers as (
    select
      ep.id,
      ep.admission_unit_id,
      ep.title,
      ep.title_en,
      ep.exam_year_label,
      ep.exam_session,
      ep.shift,
      ep.paper_set,
      ep.duration_min,
      ep.total_marks,
      ep.default_negative_marks,
      ep.is_premium,
      ep.created_at
    from public.exam_papers ep
    where ep.category = 'admission'
      and ep.is_published is true
      and ep.admission_unit_id is not null
  ),
  counts as (
    select epq.exam_id, count(*)::bigint as question_count
    from papers p
    join public.exam_paper_questions epq on epq.exam_id = p.id
    join public.questions q
      on q.id = epq.question_id
     and q.status = 'published'
     and q.is_active is true
     and q.deleted_at is null
    group by epq.exam_id
  )
  select
    i.id,
    i.name_bn,
    i.name_en,
    i.short_name,
    i.logo_url,
    i.type,
    u.id,
    u.name_bn,
    u.name_en,
    u.code,
    u.display_order,
    p.id,
    p.title,
    p.title_en,
    p.exam_year_label,
    p.exam_session,
    p.shift,
    p.paper_set,
    p.duration_min,
    p.total_marks,
    p.default_negative_marks,
    p.is_premium,
    p.created_at,
    coalesce(c.question_count, 0)
  from papers p
  join public.admission_units u
    on u.id = p.admission_unit_id
   and (u.is_active is true or v_is_admin)
  join public.institutions i on i.id = u.institution_id
  left join counts c on c.exam_id = p.id;
end;
$$;

comment on function public.get_past_paper_catalog() is
  'Question-bank past-paper catalog: published admission papers with their institution, unit and served-question count, in one read.';

revoke all on function public.get_past_paper_catalog() from public, anon;
grant execute on function public.get_past_paper_catalog() to authenticated, service_role;
