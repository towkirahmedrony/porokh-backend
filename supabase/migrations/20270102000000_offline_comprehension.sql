-- Offline download: give the reader RPC the stimulus a question belongs to.
--
-- `get_student_question_bank_v3` returned neither `comprehension_id` nor the
-- stimulus itself, so a downloaded paper lost every shared passage and could
-- not show the questions it belongs to. This adds two keys to the same row
-- the caller was already allowed to read:
--
--   * `comprehension_id` — the link only, so the app can tell that a question
--     needs a stimulus (and must not be stored without one);
--   * `comprehension`  — the same `{ id, body, image_url }` shape the attempt
--     API already sends to the student (`sanitizeQuestionForClient`).
--
-- Nothing else moves: the grants, the premium `locked` redaction (a locked
-- row keeps an empty body and a null stimulus), the stage rule and the
-- live-exam exclusion inside `_qb_base` are unchanged. A premium question can
-- therefore not leak its passage either.

CREATE OR REPLACE FUNCTION public.get_student_question_bank_v3(p_level text DEFAULT NULL::text, p_track text DEFAULT NULL::text, p_include_other_admission_tracks boolean DEFAULT false, p_subject_id text DEFAULT NULL::text, p_chapter_id text DEFAULT NULL::text, p_topic_id text DEFAULT NULL::text, p_sort text DEFAULT 'newest'::text, p_search text DEFAULT NULL::text, p_bookmarked_only boolean DEFAULT false, p_mistakes_only boolean DEFAULT false, p_premium_only boolean DEFAULT false, p_institution_id uuid DEFAULT NULL::uuid, p_admission_unit_id uuid DEFAULT NULL::uuid, p_year text DEFAULT NULL::text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_exam_id text DEFAULT NULL::text)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'comprehension_id', q.comprehension_id,
    'comprehension',
      case
        when m.locked or q.comprehension_id is null then null
        else (
          select jsonb_build_object(
            'id', c.id,
            'body', c.body,
            'image_url', ml.file_url
          )
          from public.comprehensions c
          left join public.media_library ml on ml.id = c.media_id
          where c.id = q.comprehension_id
        )
      end,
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
