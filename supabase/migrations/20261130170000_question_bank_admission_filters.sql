-- Question bank: admission-scoped filtering with exact counts.
--
-- Why a separate path. The admin list filters `questions` through PostgREST.
-- That works for the taxonomy columns, but the admission scope lives on
-- question_institution_references, and one question can hold several reference
-- rows for the same unit (different years). An embedded `!inner` join would then
-- count that question once per matching reference: today that is 1,656 reference
-- rows for 1,639 distinct questions in Rajshahi unit A, and the error grows with
-- the bank. A dashboard that is wrong by 1% is worse than no dashboard, so the
-- admission filters resolve through an EXISTS semi-join in SQL instead, where a
-- question is counted once no matter how many references match.
--
-- The same predicate serves the page, the status counts and the data-quality
-- drill-down, so the number on a chip always equals the list it opens.

-- ---------------------------------------------------------------------------
-- 1. Data-quality issues as reusable SQL predicates
-- ---------------------------------------------------------------------------
-- Takes the placeholder text `{question}` and substitutes the caller's alias, so
-- one definition of an issue is shared by the drill-down list and the filter bar.
CREATE OR REPLACE FUNCTION public._admin_question_issue_predicate(p_issue text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_issue
    WHEN 'no_subject' THEN
      'question.subject_id IS NULL'
    WHEN 'no_university' THEN
      'NOT EXISTS (SELECT 1 FROM public.question_institution_references AS reference
        WHERE reference.question_id = question.id AND reference.institution_id IS NOT NULL)'
    WHEN 'no_unit' THEN
      'NOT EXISTS (SELECT 1 FROM public.question_institution_references AS reference
        WHERE reference.question_id = question.id AND reference.admission_unit_id IS NOT NULL)'
    WHEN 'missing_shift' THEN
      'EXISTS (SELECT 1 FROM public.question_institution_references AS reference
          JOIN (SELECT DISTINCT admission_unit_id FROM public.question_institution_references
                WHERE shift IS NOT NULL AND admission_unit_id IS NOT NULL) AS shifted
            ON shifted.admission_unit_id = reference.admission_unit_id
        WHERE reference.question_id = question.id)
       AND NOT EXISTS (SELECT 1 FROM public.question_institution_references AS reference
        WHERE reference.question_id = question.id AND reference.shift IS NOT NULL)'
    WHEN 'missing_year' THEN
      'NOT EXISTS (SELECT 1 FROM public.question_institution_references AS reference
        WHERE reference.question_id = question.id AND reference.exam_year_label IS NOT NULL)'
    WHEN 'no_correct_answer' THEN
      'NOT EXISTS (SELECT 1 FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(question.options) = ''array'' THEN question.options ELSE ''[]''::jsonb END
      ) AS option WHERE option->>''isCorrect'' = ''true'')'
    WHEN 'too_few_options' THEN
      '(CASE WHEN jsonb_typeof(question.options) = ''array''
        THEN jsonb_array_length(question.options) ELSE 0 END) < 2'
    WHEN 'no_explanation' THEN
      'question.explanation IS NULL'
    WHEN 'no_curriculum' THEN
      'question.chapter_id IS NULL AND question.topic_id IS NULL'
    ELSE NULL
  END;
$$;

COMMENT ON FUNCTION public._admin_question_issue_predicate(text) IS
  'Allowlisted data-quality issue rendered as a SQL predicate over the alias `question`. NULL for an unknown issue.';

-- ---------------------------------------------------------------------------
-- 2. Filter -> WHERE clause
-- ---------------------------------------------------------------------------
-- p_filter keys (all optional, "" and "all" mean "no restriction"):
--   subject_id, chapter_id, topic_id, difficulty, type, status, search,
--   university_id (institutions.id), admission_unit_id (admission_units.id),
--   shift, exam_year_label, issue.
--
-- Values are quoted with %L and ids cast to their column type, so a crafted
-- filter value cannot escape into the statement.
CREATE OR REPLACE FUNCTION public._admin_question_filter_where(p_filter jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  parts text[] := ARRAY['question.deleted_at IS NULL'];
  filter jsonb := COALESCE(p_filter, '{}'::jsonb);
  value text;
  scope_parts text[] := ARRAY[]::text[];
  issue_expr text;
BEGIN
  value := nullif(btrim(COALESCE(filter->>'subject_id', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    parts := parts || format('question.subject_id = %L', value);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'chapter_id', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    parts := parts || format('question.chapter_id = %L', value);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'topic_id', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    parts := parts || format('question.topic_id = %L', value);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'difficulty', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    parts := parts || format('question.difficulty_level = %L', value);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'type', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    parts := parts || format('question.type = %L', value);
  END IF;

  IF filter ? 'is_active' AND jsonb_typeof(filter->'is_active') = 'boolean' THEN
    parts := parts || format('question.is_active IS %s', CASE WHEN (filter->>'is_active')::boolean THEN 'TRUE' ELSE 'FALSE' END);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'status', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    IF value = 'active' THEN
      parts := parts || 'question.status NOT IN (''deleted'', ''archived'')';
    ELSE
      parts := parts || format('question.status = %L', value);
    END IF;
  END IF;

  -- Search covers the Bangla/English stems, the public number and an exact id.
  -- strpos() is used instead of LIKE so no value can inject a wildcard.
  value := nullif(btrim(COALESCE(filter->>'search', '')), '');
  IF value IS NOT NULL THEN
    parts := parts || format(
      '(strpos(lower(COALESCE(question.body->>''text_bn'', '''')), lower(%L)) > 0
        OR strpos(lower(COALESCE(question.body->>''text_en'', '''')), lower(%L)) > 0
        OR question.public_no::text = %L
        OR question.id::text = lower(%L))',
      value, value, value, value
    );
  END IF;

  -- Admission scope: one reference row must satisfy every supplied condition.
  -- EXISTS keeps the question counted exactly once.
  value := nullif(btrim(COALESCE(filter->>'university_id', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    IF value ~ '^[0-9a-fA-F-]{36}$' THEN
      scope_parts := scope_parts || format('reference.institution_id = %L::uuid', value);
    END IF;
  END IF;

  value := nullif(btrim(COALESCE(filter->>'admission_unit_id', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    IF value ~ '^[0-9a-fA-F-]{36}$' THEN
      scope_parts := scope_parts || format('reference.admission_unit_id = %L::uuid', value);
    END IF;
  END IF;

  value := nullif(btrim(COALESCE(filter->>'shift', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    scope_parts := scope_parts || format('reference.shift = %L', value);
  END IF;

  value := nullif(btrim(COALESCE(filter->>'exam_year_label', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    scope_parts := scope_parts || format('reference.exam_year_label = %L', value);
  END IF;

  IF array_length(scope_parts, 1) IS NOT NULL THEN
    parts := parts || format(
      'EXISTS (SELECT 1 FROM public.question_institution_references AS reference
        WHERE reference.question_id = question.id AND %s)',
      array_to_string(scope_parts, ' AND ')
    );
  END IF;

  value := nullif(btrim(COALESCE(filter->>'issue', '')), '');
  IF value IS NOT NULL AND value <> 'all' THEN
    issue_expr := public._admin_question_issue_predicate(value);

    IF issue_expr IS NULL THEN
      RAISE EXCEPTION 'unknown question quality issue: %', value
        USING ERRCODE = 'invalid_parameter_value';
    END IF;

    parts := parts || format('(%s)', issue_expr);
  END IF;

  RETURN array_to_string(parts, ' AND ');
END;
$$;

COMMENT ON FUNCTION public._admin_question_filter_where(jsonb) IS
  'Builds the WHERE clause shared by the question bank page, its counters and the quality drill-down.';

-- ---------------------------------------------------------------------------
-- 3. One page of matching ids
-- ---------------------------------------------------------------------------
-- Returns ids rather than rows so the caller can fetch the page through its
-- normal PostgREST select (same column contract as the unfiltered list) without
-- ever holding the full result set.
CREATE OR REPLACE FUNCTION public.admin_question_bank_filter_page(
  p_filter jsonb,
  p_page integer DEFAULT 1,
  p_limit integer DEFAULT 20,
  p_sort text DEFAULT 'newest',
  p_direction text DEFAULT 'desc'
)
RETURNS TABLE (
  question_id uuid,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  where_clause text := public._admin_question_filter_where(p_filter);
  safe_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  safe_page integer := GREATEST(COALESCE(p_page, 1), 1);
  offset_rows integer := (safe_page - 1) * safe_limit;
  sort_key text;
  direction text := CASE WHEN lower(COALESCE(p_direction, 'desc')) = 'asc' THEN 'ASC' ELSE 'DESC' END;
BEGIN
  sort_key := CASE lower(COALESCE(p_sort, 'newest'))
    WHEN 'oldest' THEN format('scoped.created_at %s NULLS LAST', direction)
    WHEN 'newest' THEN format('scoped.created_at %s NULLS LAST', direction)
    WHEN 'subject' THEN format('scoped.subject_id %s NULLS LAST', direction)
    WHEN 'difficulty' THEN format('scoped.difficulty_level %s NULLS LAST', direction)
    WHEN 'university' THEN format('scoped.institution_name %s NULLS LAST', direction)
    ELSE 'scoped.created_at DESC NULLS LAST'
  END;

  RETURN QUERY EXECUTE format(
    'WITH scoped AS (
       SELECT
         question.id,
         question.created_at,
         question.subject_id,
         question.difficulty_level,
         (
           SELECT min(institution.name_en)
           FROM public.question_institution_references AS reference
           JOIN public.institutions AS institution ON institution.id = reference.institution_id
           WHERE reference.question_id = question.id
         ) AS institution_name
       FROM public.questions AS question
       WHERE %s
     )
     SELECT scoped.id, count(*) OVER () FROM scoped
     ORDER BY %s, scoped.id
     LIMIT %s OFFSET %s',
    where_clause,
    sort_key,
    safe_limit,
    offset_rows
  );
END;
$$;

COMMENT ON FUNCTION public.admin_question_bank_filter_page(jsonb, integer, integer, text, text) IS
  'One page of question ids matching the admin filter, with the exact total. Sorting: newest | oldest | subject | difficulty | university.';

-- ---------------------------------------------------------------------------
-- 4. Counters for the same filter
-- ---------------------------------------------------------------------------
-- The status buckets ignore the status filter (a chip shows how many questions
-- each status holds inside the current scope), which is what the panel shows.
CREATE OR REPLACE FUNCTION public.admin_question_bank_filter_stats(p_filter jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  scoped_filter jsonb := COALESCE(p_filter, '{}'::jsonb) - 'status';
  where_clause text := public._admin_question_filter_where(scoped_filter);
  result jsonb;
BEGIN
  EXECUTE format(
    'SELECT jsonb_build_object(
       ''total'', count(*),
       ''published'', count(*) FILTER (WHERE question.status = ''published''),
       ''approved'', count(*) FILTER (WHERE question.status = ''approved''),
       ''pending'', count(*) FILTER (WHERE question.status = ''pending''),
       ''review'', count(*) FILTER (WHERE question.status = ''review''),
       ''draft'', count(*) FILTER (WHERE question.status = ''draft''),
       ''archived'', count(*) FILTER (WHERE question.status = ''archived''),
       ''deleted'', count(*) FILTER (WHERE question.status = ''deleted''),
       ''rejected'', count(*) FILTER (WHERE question.status = ''rejected''),
       ''flagged'', count(*) FILTER (WHERE question.status = ''flagged''),
       ''withExplanation'', count(*) FILTER (WHERE question.explanation IS NOT NULL),
       ''withoutExplanation'', count(*) FILTER (WHERE question.explanation IS NULL),
       ''withMedia'', count(*) FILTER (WHERE question.media_id IS NOT NULL OR question.explanation_media_id IS NOT NULL),
       ''withoutCorrectAnswer'', count(*) FILTER (WHERE NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(question.options) = ''array'' THEN question.options ELSE ''[]''::jsonb END
         ) AS option WHERE option->>''isCorrect'' = ''true''))
     )
     FROM public.questions AS question
     WHERE %s',
    where_clause
  )
  INTO result;

  RETURN COALESCE(result, '{}'::jsonb);
END;
$$;

COMMENT ON FUNCTION public.admin_question_bank_filter_stats(jsonb) IS
  'Status and quality counters for one admin question filter. Counted in SQL so the chips match the list exactly.';

-- ---------------------------------------------------------------------------
-- 5. Drill-down list shares the predicate
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_question_quality_ids(
  p_issue text,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  question_id uuid,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  issue_expr text := public._admin_question_issue_predicate(p_issue);
BEGIN
  IF issue_expr IS NULL THEN
    RAISE EXCEPTION 'unknown question quality issue: %', p_issue
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN QUERY EXECUTE format(
    'WITH problem AS (
       SELECT question.id FROM public.questions AS question
       WHERE question.deleted_at IS NULL AND (%s)
     )
     SELECT problem.id, count(*) OVER () FROM problem
     ORDER BY problem.id
     LIMIT %s OFFSET %s',
    issue_expr,
    LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100),
    GREATEST(COALESCE(p_offset, 0), 0)
  );
END;
$$;

COMMENT ON FUNCTION public.admin_question_quality_ids(text, integer, integer) IS
  'One page of question ids behind a data-quality issue, plus the exact total. Shares the predicate with the filter bar; never modifies a record.';

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._admin_question_issue_predicate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._admin_question_issue_predicate(text) TO service_role;

REVOKE ALL ON FUNCTION public._admin_question_filter_where(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._admin_question_filter_where(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.admin_question_bank_filter_page(jsonb, integer, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_bank_filter_page(jsonb, integer, integer, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_question_bank_filter_stats(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_bank_filter_stats(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.admin_question_quality_ids(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_quality_ids(text, integer, integer) TO service_role;
