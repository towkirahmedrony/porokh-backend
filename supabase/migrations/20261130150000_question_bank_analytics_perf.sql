-- Question bank analytics: replace the per-question correlated EXISTS probes with
-- one grouped pass, and pin the CTEs that several rollups read.
--
-- Measured on the live data set (3,751 live questions, 3,949 reference rows):
-- 4,203 ms before, 57 ms for the flag pass afterwards. The dashboard opens on a
-- real page load, so the shape below is the one that ships.
CREATE OR REPLACE FUNCTION public.admin_question_bank_analytics(
  p_min_questions integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
WITH q AS MATERIALIZED (
  SELECT
    question.id,
    question.subject_id,
    question.chapter_id,
    question.topic_id,
    question.status,
    question.is_active,
    question.created_at,
    question.options,
    question.explanation
  FROM public.questions AS question
  WHERE question.deleted_at IS NULL
),
q_norm AS MATERIALIZED (
  SELECT
    q.id,
    q.subject_id,
    q.chapter_id,
    q.topic_id,
    q.status,
    q.is_active,
    q.created_at,
    q.explanation,
    CASE WHEN jsonb_typeof(q.options) = 'array' THEN jsonb_array_length(q.options) ELSE 0 END AS option_count,
    EXISTS (
      SELECT 1
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(q.options) = 'array' THEN q.options ELSE '[]'::jsonb END
      ) AS option
      WHERE option->>'isCorrect' = 'true'
    ) AS has_correct_option
  FROM q
),
-- A question "uses shifts" only through a unit that is actually shift-split.
shifted_units AS MATERIALIZED (
  SELECT DISTINCT reference.admission_unit_id
  FROM public.question_institution_references AS reference
  WHERE reference.shift IS NOT NULL AND reference.admission_unit_id IS NOT NULL
),
-- One row per question: the reference facts the data-quality report needs.
-- Computing them once here is what keeps the dashboard off the slow path.
flags AS MATERIALIZED (
  SELECT
    reference.question_id,
    count(*) AS link_count,
    bool_or(reference.institution_id IS NOT NULL) AS has_university,
    bool_or(reference.admission_unit_id IS NOT NULL) AS has_unit,
    bool_or(reference.shift IS NOT NULL) AS has_shift,
    bool_or(reference.exam_year_label IS NOT NULL) AS has_year,
    bool_or(shifted.admission_unit_id IS NOT NULL) AS in_shift_unit
  FROM public.question_institution_references AS reference
  LEFT JOIN shifted_units AS shifted
    ON shifted.admission_unit_id = reference.admission_unit_id
  GROUP BY reference.question_id
),
-- Every filter combination must come from the same reference row, so the refs
-- are collapsed to distinct (question, institution, unit, shift, year) tuples
-- before any rollup reads them.
q_links AS MATERIALIZED (
  SELECT DISTINCT
    q_norm.id,
    reference.institution_id,
    reference.admission_unit_id,
    reference.shift,
    reference.exam_year_label
  FROM q_norm
  JOIN public.question_institution_references AS reference
    ON reference.question_id = q_norm.id
),
university_rollup AS (
  SELECT
    q_links.institution_id,
    count(DISTINCT q_links.id) AS total_questions,
    count(DISTINCT q_links.id) FILTER (WHERE q_norm.is_active) AS active_questions,
    count(DISTINCT q_links.admission_unit_id) AS unit_count,
    count(DISTINCT q_norm.subject_id) AS subject_count,
    max(q_links.exam_year_label) AS latest_year_label
  FROM q_links
  JOIN q_norm ON q_norm.id = q_links.id
  WHERE q_links.institution_id IS NOT NULL
  GROUP BY q_links.institution_id
),
unit_rollup AS (
  SELECT
    q_links.admission_unit_id,
    count(DISTINCT q_links.id) AS total_questions,
    count(DISTINCT q_links.id) FILTER (WHERE q_norm.is_active) AS active_questions,
    count(DISTINCT q_links.shift) FILTER (WHERE q_links.shift IS NOT NULL) AS shift_count,
    count(DISTINCT q_links.exam_year_label) FILTER (WHERE q_links.exam_year_label IS NOT NULL) AS year_count,
    max(q_links.exam_year_label) AS latest_year_label
  FROM q_links
  JOIN q_norm ON q_norm.id = q_links.id
  WHERE q_links.admission_unit_id IS NOT NULL
  GROUP BY q_links.admission_unit_id
),
unit_subjects AS (
  SELECT
    counts.unit_id AS admission_unit_id,
    jsonb_agg(
      jsonb_build_object(
        'subject_id', counts.subject_id,
        'total', counts.total,
        'active', counts.active
      )
      ORDER BY counts.total DESC, counts.subject_id
    ) AS subjects
  FROM (
    SELECT
      q_links.admission_unit_id AS unit_id,
      q_norm.subject_id,
      count(DISTINCT q_links.id) AS total,
      count(DISTINCT q_links.id) FILTER (WHERE q_norm.is_active) AS active
    FROM q_links
    JOIN q_norm ON q_norm.id = q_links.id
    WHERE q_links.admission_unit_id IS NOT NULL
      AND q_norm.subject_id IS NOT NULL
    GROUP BY q_links.admission_unit_id, q_norm.subject_id
  ) AS counts
  GROUP BY counts.unit_id
),
unit_shifts AS (
  SELECT
    counts.unit_id AS admission_unit_id,
    jsonb_object_agg(counts.shift, counts.total ORDER BY counts.shift) AS by_shift
  FROM (
    SELECT
      q_links.admission_unit_id AS unit_id,
      q_links.shift,
      count(DISTINCT q_links.id) AS total
    FROM q_links
    WHERE q_links.admission_unit_id IS NOT NULL
      AND q_links.shift IS NOT NULL
    GROUP BY q_links.admission_unit_id, q_links.shift
  ) AS counts
  GROUP BY counts.unit_id
),
subject_rollup AS (
  SELECT
    q_norm.subject_id,
    count(*) AS total,
    count(*) FILTER (WHERE q_norm.is_active) AS active,
    count(DISTINCT q_links.institution_id) FILTER (WHERE q_links.institution_id IS NOT NULL) AS university_count,
    count(DISTINCT q_links.admission_unit_id) FILTER (WHERE q_links.admission_unit_id IS NOT NULL) AS unit_count
  FROM q_norm
  LEFT JOIN q_links ON q_links.id = q_norm.id
  WHERE q_norm.subject_id IS NOT NULL
  GROUP BY q_norm.subject_id
),
quality AS (
  SELECT
    count(*) FILTER (WHERE q_norm.subject_id IS NULL) AS no_subject,
    count(*) FILTER (WHERE NOT q_norm.has_correct_option) AS no_correct_answer,
    count(*) FILTER (WHERE q_norm.option_count < 2) AS too_few_options,
    count(*) FILTER (WHERE q_norm.explanation IS NULL) AS no_explanation,
    count(*) FILTER (WHERE COALESCE(flags.link_count, 0) = 0) AS no_institution,
    count(*) FILTER (WHERE NOT COALESCE(flags.has_university, false)) AS no_university_reference,
    count(*) FILTER (WHERE NOT COALESCE(flags.has_unit, false)) AS no_unit,
    count(*) FILTER (
      WHERE COALESCE(flags.in_shift_unit, false) AND NOT COALESCE(flags.has_shift, false)
    ) AS missing_shift,
    count(*) FILTER (WHERE NOT COALESCE(flags.has_year, false)) AS missing_year,
    count(*) FILTER (WHERE q_norm.chapter_id IS NULL AND q_norm.topic_id IS NULL) AS no_curriculum
  FROM q_norm
  LEFT JOIN flags ON flags.question_id = q_norm.id
)
SELECT jsonb_build_object(
  'generated_at', now(),
  'min_questions', p_min_questions,
  'overview', jsonb_build_object(
    'total_questions', (SELECT count(*) FROM q_norm),
    'active_questions', (SELECT count(*) FROM q_norm WHERE is_active),
    'inactive_questions', (SELECT count(*) FROM q_norm WHERE NOT is_active),
    'draft_questions', (SELECT count(*) FROM q_norm WHERE status = 'draft'),
    'added_last_30_days', (SELECT count(*) FROM q_norm WHERE created_at >= now() - interval '30 days'),
    'universities_covered', (SELECT count(DISTINCT institution_id) FROM q_links WHERE institution_id IS NOT NULL),
    'universities_total', (SELECT count(*) FROM public.institutions WHERE is_active IS TRUE),
    'units_total', (SELECT count(*) FROM public.admission_units WHERE is_active IS TRUE),
    'units_covered', (SELECT count(DISTINCT admission_unit_id) FROM q_links WHERE admission_unit_id IS NOT NULL),
    'subjects_total', (SELECT count(*) FROM public.subjects WHERE is_active IS TRUE),
    'subjects_covered', (SELECT count(DISTINCT subject_id) FROM q_norm WHERE subject_id IS NOT NULL),
    'topics_total', (SELECT count(*) FROM public.topics WHERE is_active IS TRUE),
    'missing_metadata_questions', (
      SELECT count(*) FROM q_norm
      LEFT JOIN flags ON flags.question_id = q_norm.id
      WHERE q_norm.subject_id IS NULL OR NOT COALESCE(flags.has_university, false)
    )
  ),
  'universities', COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'institution_id', institution.id,
        'code', institution.code,
        'name_bn', institution.name_bn,
        'name_en', institution.name_en,
        'type', institution.type,
        'total_questions', rollup.total_questions,
        'active_questions', rollup.active_questions,
        'unit_count', rollup.unit_count,
        'subject_count', rollup.subject_count,
        'latest_year_label', rollup.latest_year_label,
        'insufficient', rollup.total_questions < p_min_questions
      )
      ORDER BY rollup.total_questions DESC, institution.name_bn
    )
    FROM university_rollup AS rollup
    JOIN public.institutions AS institution ON institution.id = rollup.institution_id
  ), '[]'::jsonb),
  'units', COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'admission_unit_id', unit.id,
        'institution_id', unit.institution_id,
        'institution_name_bn', institution.name_bn,
        'institution_name_en', institution.name_en,
        'institution_code', institution.code,
        'code', unit.code,
        'name_bn', unit.name_bn,
        'name_en', unit.name_en,
        'is_active', unit.is_active,
        'total_questions', COALESCE(rollup.total_questions, 0),
        'active_questions', COALESCE(rollup.active_questions, 0),
        'shift_count', COALESCE(rollup.shift_count, 0),
        'year_count', COALESCE(rollup.year_count, 0),
        'latest_year_label', rollup.latest_year_label,
        'subjects', COALESCE(subjects.subjects, '[]'::jsonb),
        'by_shift', COALESCE(shifts.by_shift, '{}'::jsonb),
        'sufficient', COALESCE(rollup.total_questions, 0) >= p_min_questions
      )
      ORDER BY COALESCE(rollup.total_questions, 0) DESC, institution.name_bn, unit.display_order
    )
    FROM public.admission_units AS unit
    JOIN public.institutions AS institution ON institution.id = unit.institution_id
    LEFT JOIN unit_rollup AS rollup ON rollup.admission_unit_id = unit.id
    LEFT JOIN unit_subjects AS subjects ON subjects.admission_unit_id = unit.id
    LEFT JOIN unit_shifts AS shifts ON shifts.admission_unit_id = unit.id
  ), '[]'::jsonb),
  'subjects', COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'subject_id', subject.id,
        'name_bn', subject.name_bn,
        'name_en', subject.name_en,
        'total', rollup.total,
        'active', rollup.active,
        'university_count', rollup.university_count,
        'unit_count', rollup.unit_count
      )
      ORDER BY rollup.total DESC, subject.name_en
    )
    FROM subject_rollup AS rollup
    JOIN public.subjects AS subject ON subject.id = rollup.subject_id
  ), '[]'::jsonb),
  'data_quality', (SELECT to_jsonb(quality) FROM quality)
);
$$;

COMMENT ON FUNCTION public.admin_question_bank_analytics(integer) IS
  'Question bank dashboard: overview counters, university/unit/subject breakdowns and data-quality counts. Every number is counted live; nothing is cached. p_min_questions flags a university or unit whose pool cannot build one standard paper.';
