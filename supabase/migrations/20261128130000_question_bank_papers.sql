-- Paper-level browsing for the question bank.
--
-- A unit's exam year is not one paper: "2025-26" was sat in four shifts, and a
-- student picks the paper, not the year. This rebuilds the internal base query
-- so a paper key ("2025-26|shift-1|") narrows the listing to one paper, and
-- adds the function that lists the papers of one unit with their question counts.
-- Nothing else changes: same arguments, same row contract.

create or replace function public._qb_base(
  p_user_id uuid,
  p_stage text,
  p_level text,
  p_track text,
  p_include_other_admission_tracks boolean,
  p_subject_id text,
  p_chapter_id text,
  p_topic_id text,
  p_institution_id uuid,
  p_admission_unit_id uuid,
  p_year text,
  p_search text,
  p_bookmarked_only boolean,
  p_mistakes_only boolean,
  p_premium_only boolean,
  p_has_premium boolean,
  p_ignore text default null
)
returns table (
  question_id uuid,
  subject_id text,
  chapter_id text,
  topic_id text,
  total_attempts integer,
  correct_attempts integer,
  created_at timestamp with time zone,
  exam_year text,
  is_hsc boolean,
  is_admission boolean,
  track_ids text[],
  s_id text,
  s_name_bn text,
  s_name_en text,
  s_slug text,
  s_prem boolean,
  s_seq integer,
  c_id text,
  c_name_bn text,
  c_name_en text,
  c_slug text,
  c_prem boolean,
  c_seq integer,
  t_id text,
  t_name_bn text,
  t_name_en text,
  t_slug text,
  t_prem boolean,
  t_seq integer,
  t_total integer,
  ref_institution_id uuid,
  ref_institution_name_bn text,
  ref_institution_name_en text,
  ref_institution_short text,
  ref_admission_unit_id uuid,
  ref_unit_name_bn text,
  ref_unit_code text,
  body_text text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_level text;
  v_track text;
  v_subject_id text := nullif(btrim(coalesce(p_subject_id, '')), '');
  v_chapter_id text := nullif(btrim(coalesce(p_chapter_id, '')), '');
  v_topic_id text := nullif(btrim(coalesce(p_topic_id, '')), '');
  v_year text := nullif(btrim(coalesce(p_year, '')), '');
  v_shift text := null;
  v_paper_set text := null;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  -- A paper is one year plus the shift/set of that year. The client packs the
  -- three into p_year as "2025-26|shift-1|" so a paper list and the question
  -- list it opens share one key without a new argument on every caller.
  if v_year is not null and position('|' in v_year) > 0 then
    v_shift := nullif(btrim(split_part(v_year, '|', 2)), '');
    v_paper_set := nullif(btrim(split_part(v_year, '|', 3)), '');
    v_year := nullif(btrim(split_part(v_year, '|', 1)), '');
  end if;
  if p_user_id is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  -- Defence in depth: every public entry point passes auth.uid(), so a mismatch
  -- means this function was reached some other way.
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'forbidden' using errcode = 'P0403';
  end if;

  if p_track is not null and p_track not in ('varsity', 'medical', 'engineering') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  if p_ignore is not null and p_ignore not in (
    'subject', 'chapter', 'topic', 'institution', 'admission_unit', 'exam_year'
  ) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  -- A student whose HSC is over is never shown HSC content, whatever the client
  -- asks for. A stale tab or a crafted request must not reveal it, so the rule
  -- is enforced here rather than in the app.
  if p_stage = 'admission_prep' and coalesce(p_level, 'admission') = 'hsc' then
    return;
  end if;

  -- post_hsc is sent to the goal gate before it reaches the bank. Returning
  -- nothing is the honest answer for the one request that slips past it.
  if p_stage is null or p_stage = 'post_hsc' then
    return;
  end if;

  v_level := case
    when p_stage = 'admission_prep' then 'admission'
    else coalesce(p_level, 'hsc')
  end;

  if v_level not in ('hsc', 'admission') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  -- "সব ভর্তি প্রশ্ন" widens the goal, never the level.
  v_track := case
    when v_level = 'admission' and not coalesce(p_include_other_admission_tracks, false)
      then p_track
    else null
  end;

  return query
  select
    q.id,
    q.subject_id,
    q.chapter_id,
    q.topic_id,
    coalesce(q.total_attempts, 0),
    coalesce(q.correct_attempts, 0),
    q.created_at,
    coalesce(nullif(btrim(r.exam_year_label), ''), r.exam_year::text),
    l.is_hsc,
    l.is_admission,
    l.track_ids,
    s.id, s.name_bn, s.name_en, s.slug, s.is_premium, s.sequence,
    c.id, c.name_bn, c.name_en, c.slug, c.is_premium, c.sequence,
    t.id, t.name_bn, t.name_en, t.slug, t.is_premium, t.sequence, t.total_questions,
    r.institution_id,
    ri.name_bn,
    ri.name_en,
    ri.short_name,
    r.admission_unit_id,
    au.name_bn,
    au.code,
    concat_ws(' ',
      q.body ->> 'text_bn',
      q.body ->> 'text_en',
      q.body ->> 'text',
      q.body ->> 'bn',
      q.body ->> 'en'
    )
  from public.questions q
  join public.subjects s on s.id = q.subject_id and s.is_active is true
  join public.v_question_levels l on l.question_id = q.id
  left join public.chapters c on c.id = q.chapter_id
  left join public.topics t on t.id = q.topic_id
  -- The chip names the reference the current filter is about, so a question
  -- that appeared in three university exams labels itself with the one the
  -- student is looking at.
  left join lateral (
    select
      ref.institution_id,
      ref.admission_unit_id,
      ref.exam_year,
      ref.exam_year_label
    from public.question_institution_references ref
    join public.institutions refi on refi.id = ref.institution_id
    where ref.question_id = q.id
      and refi.type = 'university'
    order by
      (ref.institution_id = p_institution_id) desc nulls last,
      (ref.admission_unit_id = p_admission_unit_id) desc nulls last,
      (coalesce(nullif(btrim(ref.exam_year_label), ''), ref.exam_year::text) = v_year) desc nulls last,
      ref.exam_year desc nulls last,
      ref.created_at
    limit 1
  ) r on true
  left join public.institutions ri on ri.id = r.institution_id
  left join public.admission_units au on au.id = r.admission_unit_id
  where q.status = 'published'
    and q.is_active is true
    and q.deleted_at is null
    and (q.chapter_id is null or c.is_active is true)
    and (q.topic_id is null or t.is_active is true)
    and (v_level <> 'hsc' or l.is_hsc)
    and (v_level <> 'admission' or l.is_admission)
    and (v_track is null or v_track = any (l.track_ids))
    and (p_ignore = 'subject' or v_subject_id is null or q.subject_id = v_subject_id)
    and (p_ignore = 'chapter' or v_chapter_id is null or q.chapter_id = v_chapter_id)
    and (p_ignore = 'topic' or v_topic_id is null or q.topic_id = v_topic_id)
    and (
      p_ignore = 'institution'
      or p_institution_id is null
      or exists (
        select 1 from public.question_institution_references ir
        where ir.question_id = q.id and ir.institution_id = p_institution_id
      )
    )
    and (
      p_ignore = 'admission_unit'
      or p_admission_unit_id is null
      or exists (
        select 1 from public.question_institution_references ur
        where ur.question_id = q.id and ur.admission_unit_id = p_admission_unit_id
      )
    )
    -- Year and paper live on the same reference row: when a shift/set is asked
    -- for, the row has to match all of them, not one condition per row.
    and (
      p_ignore = 'exam_year'
      or (v_year is null and v_shift is null and v_paper_set is null)
      or exists (
        select 1 from public.question_institution_references yr
        where yr.question_id = q.id
          and (
            v_year is null
            or coalesce(nullif(btrim(yr.exam_year_label), ''), yr.exam_year::text) = v_year
          )
          and (v_shift is null or nullif(btrim(yr.shift), '') = v_shift)
          and (v_paper_set is null or nullif(btrim(yr.paper_set), '') = v_paper_set)
      )
    )
    and (
      v_search is null
      or concat_ws(' ',
           q.body ->> 'text_bn',
           q.body ->> 'text_en',
           q.body ->> 'text',
           q.body ->> 'bn',
           q.body ->> 'en'
         ) ilike '%' || v_search || '%'
      or coalesce(q.explanation ->> 'bn', '') ilike '%' || v_search || '%'
      or coalesce(q.explanation ->> 'en', '') ilike '%' || v_search || '%'
      or exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(q.options) = 'array' then q.options else '[]'::jsonb end
        ) as opt
        where coalesce(opt ->> 'text_bn', '') ilike '%' || v_search || '%'
           or coalesce(opt ->> 'text_en', '') ilike '%' || v_search || '%'
      )
    )
    and (
      coalesce(p_bookmarked_only, false) is false
      or exists (
        select 1 from public.bookmarks b
        where b.question_id = q.id and b.user_id = p_user_id
      )
    )
    and (
      coalesce(p_mistakes_only, false) is false
      or exists (
        select 1 from public.user_mistake_questions(p_user_id) m
        where m.question_id = q.id
      )
    )
    and (
      coalesce(p_premium_only, false) is false
      or coalesce(s.is_premium, false)
      or coalesce(c.is_premium, false)
      or coalesce(t.is_premium, false)
    )
    -- A paper hides its questions only while it is genuinely running: published,
    -- already started, and not yet ended. Every archived paper in this project is
    -- stored with start_time and end_time both null, so the test inherited from
    -- get_student_question_bank_v2 (end_time is null or end_time > now()) read all
    -- 49 past papers as live forever and hid 3352 of 3685 questions from the bank.
    -- That is why the bank showed 333 questions instead of the whole set, and why
    -- a goal filter could return 0 for engineering.
    and not exists (
      select 1
      from public.exam_paper_questions epq
      join public.exam_papers ep on ep.id = epq.exam_id
      where epq.question_id = q.id
        and ep.is_published
        and ep.start_time is not null
        and ep.start_time <= now()
        and (ep.end_time is null or ep.end_time > now())
    );
end;
$function$;



-- ---------------------------------------------------------------------------
-- Every paper of one unit
-- ---------------------------------------------------------------------------
-- One row per exam paper, not per year: a year can be sat in four shifts or
-- several sets, and each of those is the paper a student actually wants. The
-- id is the same composite key the listing understands, so tapping a row opens
-- exactly that paper.
create or replace function public.get_question_bank_papers(
  p_level text default null,
  p_track text default null,
  p_include_other_admission_tracks boolean default false,
  p_institution_id uuid default null,
  p_admission_unit_id uuid default null
)
returns table (
  paper_key text,
  exam_year text,
  shift text,
  paper_set text,
  question_count integer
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
  select
    case
      when y.shift is null and y.paper_set is null then y.exam_year
      else y.exam_year || '|' || coalesce(y.shift, '') || '|' || coalesce(y.paper_set, '')
    end as paper_key,
    y.exam_year,
    y.shift,
    y.paper_set,
    count(distinct y.question_id)::integer
  from (
    select
      r.question_id,
      coalesce(nullif(btrim(r.exam_year_label), ''), r.exam_year::text) as exam_year,
      nullif(btrim(r.shift), '') as shift,
      nullif(btrim(r.paper_set), '') as paper_set
    from public.question_institution_references r
    where r.question_id in (
      select b.question_id from public._qb_base(
        v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
        null, null, null, p_institution_id, p_admission_unit_id,
        null, null, false, false, false,
        v_has_premium, 'exam_year'
      ) b
    )
      and (p_institution_id is null or r.institution_id = p_institution_id)
      and (p_admission_unit_id is null or r.admission_unit_id = p_admission_unit_id)
  ) y
  where y.exam_year is not null
  group by y.exam_year, y.shift, y.paper_set
  order by y.exam_year desc, y.shift asc nulls first, y.paper_set asc nulls first;
end;
$function$;

revoke all on function public.get_question_bank_papers(
  text, text, boolean, uuid, uuid
) from public, anon;
grant execute on function public.get_question_bank_papers(
  text, text, boolean, uuid, uuid
) to authenticated;
