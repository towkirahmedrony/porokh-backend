-- Question bank: one paper, exactly as the admission page knows it.
--
-- The unit screen now lists the unit's published historical papers from
-- exam_papers, so the title, the printed duration and the negative marking are
-- the same ones the admission screen shows. Opening a paper filters the listing
-- by that paper's own question links instead of guessing from a year label.

-- The listing grows one optional filter, and the paper list changes shape.
-- Both are replaced rather than overloaded so PostgREST never has to choose
-- between two candidates for the same call.
drop function if exists public.get_student_question_bank_v3(
  text, text, boolean, text, text, text, text, text, boolean, boolean, boolean,
  uuid, uuid, text, integer, integer
);
drop function if exists public._qb_base(
  uuid, text, text, text, boolean, text, text, text, uuid, uuid, text, text,
  boolean, boolean, boolean, boolean, text
);
drop function if exists public.get_question_bank_papers(
  text, text, boolean, uuid, uuid
);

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
  p_ignore text default null,
  p_exam_id text default null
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
    -- One exam paper is a stricter scope than a year: the paper's own question
    -- list wins over whatever reference year the question happens to carry.
    and (
      p_exam_id is null
      or exists (
        select 1 from public.exam_paper_questions ex
        where ex.question_id = q.id and ex.exam_id::text = p_exam_id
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

revoke all on function public._qb_base(
  uuid, text, text, text, boolean, text, text, text, uuid, uuid, text, text,
  boolean, boolean, boolean, boolean, text, text
) from public, anon, authenticated;
grant execute on function public._qb_base(
  uuid, text, text, text, boolean, text, text, text, uuid, uuid, text, text,
  boolean, boolean, boolean, boolean, text, text
) to service_role;

create or replace function public.get_student_question_bank_v3(
  p_level text default null,
  p_track text default null,
  p_include_other_admission_tracks boolean default false,
  p_subject_id text default null,
  p_chapter_id text default null,
  p_topic_id text default null,
  p_sort text default 'newest',
  p_search text default null,
  p_bookmarked_only boolean default false,
  p_mistakes_only boolean default false,
  p_premium_only boolean default false,
  p_institution_id uuid default null,
  p_admission_unit_id uuid default null,
  p_year text default null,
  p_limit integer default 20,
  p_offset integer default 0,
  p_exam_id text default null
)
returns setof jsonb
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
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_access := public.get_user_access(v_uid);
  v_has_premium := coalesce((v_access ->> 'premium')::boolean, false)
    or coalesce((v_access ->> 'unlimited_all')::boolean, false);

  -- get_my_stage() raises when there is no profile row; a missing profile means
  -- "no stage yet", which the bank renders as its neutral state.
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    v_stage := null;
  else
    v_stage := public.get_my_stage() ->> 'stage';
  end if;

  return query
  with matched as (
    select
      b.*,
      (
        (
          coalesce(b.s_prem, false)
          or coalesce(b.c_prem, false)
          or coalesce(b.t_prem, false)
        )
        and not v_has_premium
      ) as locked,
      count(*) over () as total_count
    from public._qb_base(
      v_uid, v_stage, p_level, p_track, p_include_other_admission_tracks,
      p_subject_id, p_chapter_id, p_topic_id, p_institution_id, p_admission_unit_id,
      p_year, p_search, p_bookmarked_only, p_mistakes_only, p_premium_only,
      v_has_premium, null, p_exam_id
    ) b
  )
  select jsonb_build_object(
    'id', m.question_id,
    'type', q.type,
    'difficulty_level', q.difficulty_level,
    'source_type', q.source_type,
    'tags', to_jsonb(coalesce(q.tags, '{}'::text[])),
    'exam_references', coalesce(q.exam_references, '[]'::jsonb),
    'subject_id', m.subject_id,
    'chapter_id', m.chapter_id,
    'topic_id', m.topic_id,
    'total_attempts', m.total_attempts,
    'correct_attempts', m.correct_attempts,
    'created_at', m.created_at,
    'level', case when m.is_admission then 'admission' else 'hsc' end,
    'levels', case
      when m.is_hsc and m.is_admission then jsonb_build_array('hsc', 'admission')
      when m.is_admission then jsonb_build_array('admission')
      else jsonb_build_array('hsc')
    end,
    'tracks', to_jsonb(m.track_ids),
    'institution', case when m.ref_institution_id is null then null else jsonb_build_object(
      'id', m.ref_institution_id,
      'name_bn', m.ref_institution_name_bn,
      'name_en', m.ref_institution_name_en,
      'short_name', m.ref_institution_short
    ) end,
    'admission_unit', case when m.ref_admission_unit_id is null then null else jsonb_build_object(
      'id', m.ref_admission_unit_id,
      'name_bn', m.ref_unit_name_bn,
      'code', m.ref_unit_code
    ) end,
    'exam_year', m.exam_year,
    'total_count', m.total_count,
    'body',
      case
        when m.locked then '{}'::jsonb
        else jsonb_strip_nulls(
          jsonb_build_object(
            'text_bn', case when jsonb_typeof(q.body -> 'text_bn') = 'string' then q.body -> 'text_bn' end,
            'text_en', case when jsonb_typeof(q.body -> 'text_en') = 'string' then q.body -> 'text_en' end,
            'image_url', case when jsonb_typeof(q.body -> 'image_url') = 'string' then q.body -> 'image_url' end
          )
        )
      end,
    'options',
      case
        when m.locked or jsonb_typeof(q.options) <> 'array' then '[]'::jsonb
        else (
          select coalesce(
            jsonb_agg(
              jsonb_strip_nulls(
                jsonb_build_object(
                  'id', case when jsonb_typeof(o.item -> 'id') in ('string', 'number') then o.item -> 'id' end,
                  'text_bn', case when jsonb_typeof(o.item -> 'text_bn') = 'string' then o.item -> 'text_bn' end,
                  'text_en', case when jsonb_typeof(o.item -> 'text_en') = 'string' then o.item -> 'text_en' end
                )
              )
              order by o.ord
            ),
            '[]'::jsonb
          )
          from jsonb_array_elements(q.options) with ordinality as o(item, ord)
        )
      end,
    'explanation', case when m.locked then null else to_jsonb(q.explanation) end,
    'subjects', jsonb_build_object(
      'id', m.s_id,
      'name_bn', m.s_name_bn,
      'name_en', m.s_name_en,
      'slug', m.s_slug,
      'is_premium', m.s_prem,
      'sequence', m.s_seq
    ),
    'chapters', case when m.c_id is null then null else jsonb_build_object(
      'id', m.c_id,
      'subject_id', m.subject_id,
      'name_bn', m.c_name_bn,
      'name_en', m.c_name_en,
      'slug', m.c_slug,
      'is_premium', m.c_prem,
      'sequence', m.c_seq
    ) end,
    'topics', case when m.t_id is null then null else jsonb_build_object(
      'id', m.t_id,
      'chapter_id', m.chapter_id,
      'name_bn', m.t_name_bn,
      'name_en', m.t_name_en,
      'slug', m.t_slug,
      'is_premium', m.t_prem,
      'sequence', m.t_seq,
      'total_questions', m.t_total
    ) end
  )
  from matched m
  join public.questions q on q.id = m.question_id
  order by
    case when p_sort = 'oldest' then m.created_at end asc nulls last,
    case when p_sort = 'most_attempted' then m.total_attempts end desc nulls last,
    case when p_sort = 'least_attempted' then m.total_attempts end asc nulls last,
    m.created_at desc,
    m.question_id asc
  limit v_limit
  offset v_offset;
end;
$function$;

revoke all on function public.get_student_question_bank_v3(
  text, text, boolean, text, text, text, text, text, boolean, boolean, boolean,
  uuid, uuid, text, integer, integer, text
) from public, anon;
grant execute on function public.get_student_question_bank_v3(
  text, text, boolean, text, text, text, text, text, boolean, boolean, boolean,
  uuid, uuid, text, integer, integer, text
) to authenticated;


-- ---------------------------------------------------------------------------
-- A unit's past papers, the same papers the admission page lists
-- ---------------------------------------------------------------------------
-- The older version counted question references, which cannot tell a paper
-- apart from its year. The paper itself is the row a student recognises: its
-- own title, its printed duration and its negative marking. Only published,
-- unit-linked historical papers are returned, and a count only includes
-- questions an attempt could actually serve.
create or replace function public.get_question_bank_papers(
  p_level text default null,
  p_track text default null,
  p_include_other_admission_tracks boolean default false,
  p_institution_id uuid default null,
  p_admission_unit_id uuid default null
)
returns table (
  paper_id text,
  title text,
  exam_year text,
  duration_min integer,
  negative_marks numeric,
  question_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_admission_unit_id is null then
    return;
  end if;

  return query
  select
    ep.id::text,
    ep.title,
    coalesce(
      nullif(btrim(ep.meta_data ->> 'admission_session'), ''),
      (regexp_match(ep.title, '[০-৯0-9]{4}[-–][০-৯0-9]{2}'))[1],
      (regexp_match(ep.title, '(19|20)[0-9]{2}'))[1]
    ) as exam_year,
    ep.duration_min,
    ep.default_negative_marks,
    (
      select count(*)::integer
      from public.exam_paper_questions eq
      join public.questions q on q.id = eq.question_id
      where eq.exam_id = ep.id
        and q.is_active is true
        and q.status = 'published'
        and q.deleted_at is null
    ) as question_count
  from public.exam_papers ep
  where ep.admission_unit_id = p_admission_unit_id
    and ep.category = 'admission'
    and ep.is_published is true
    -- The admission screen's own rule: canonical exam_mode first, then the
    -- declared session, then the title. Model tests are not past papers.
    and case
      when lower(coalesce(ep.meta_data ->> 'exam_mode', '')) in ('past_exam', 'past_exams')
        then 'past_exam'
      when coalesce(ep.meta_data ->> 'exam_mode', '') <> ''
        then 'other'
      when coalesce(
        nullif(btrim(ep.meta_data ->> 'admission_session'), ''),
        nullif(btrim(ep.meta_data ->> 'session'), ''),
        nullif(btrim(ep.meta_data ->> 'exam_year'), ''),
        nullif(btrim(ep.meta_data ->> 'year'), '')
      ) is not null then 'past_exam'
      when coalesce(ep.meta_data ->> 'model_test_no', ep.meta_data ->> 'model_no') is not null
        then 'model_test'
      when ep.title ~* '(model|মডেল)' then 'model_test'
      when ep.title ~ '(19|20)[0-9]{2}' then 'past_exam'
      else 'other'
    end = 'past_exam'
  order by exam_year desc nulls last, ep.created_at desc;
end;
$function$;

revoke all on function public.get_question_bank_papers(
  text, text, boolean, uuid, uuid
) from public, anon;
grant execute on function public.get_question_bank_papers(
  text, text, boolean, uuid, uuid
) to authenticated;
