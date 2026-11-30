-- Exam catalog: university- and unit-wise exam counts.
--
-- The exam list filters by status, category and track, but an admin asking
-- "how many papers does Rajshahi unit A have?" had no answer anywhere: the
-- catalog rows carry admission_unit_id, and nothing aggregated them.
--
-- One row per admission unit, plus one row for the papers that carry no unit at
-- all (legacy and non-admission papers), so the total always reconciles with the
-- catalog. Every count is taken live; nothing is cached.
--
-- Units with zero papers are included on purpose: "this unit has no exam yet" is
-- exactly the gap the panel should show, not hide.
CREATE OR REPLACE FUNCTION public.admin_exam_scope_summary()
RETURNS TABLE (
  institution_id uuid,
  institution_code text,
  institution_name_bn text,
  institution_name_en text,
  admission_unit_id uuid,
  unit_code text,
  unit_name_bn text,
  unit_name_en text,
  total_exams bigint,
  published_exams bigint,
  draft_exams bigint,
  question_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH paper_counts AS (
    SELECT
      paper.admission_unit_id AS unit_id,
      count(*) AS total_exams,
      count(*) FILTER (WHERE paper.is_published) AS published_exams,
      count(*) FILTER (WHERE NOT paper.is_published) AS draft_exams
    FROM public.exam_papers AS paper
    WHERE paper.admission_unit_id IS NOT NULL
    GROUP BY paper.admission_unit_id
  ),
  question_counts AS (
    SELECT
      paper.admission_unit_id AS unit_id,
      count(link.id) AS question_count
    FROM public.exam_papers AS paper
    JOIN public.exam_paper_questions AS link ON link.exam_id = paper.id
    WHERE paper.admission_unit_id IS NOT NULL
    GROUP BY paper.admission_unit_id
  ),
  unlinked AS (
    SELECT
      count(*) AS total_exams,
      count(*) FILTER (WHERE paper.is_published) AS published_exams,
      count(*) FILTER (WHERE NOT paper.is_published) AS draft_exams,
      (SELECT count(link.id)
       FROM public.exam_papers AS paper
       JOIN public.exam_paper_questions AS link ON link.exam_id = paper.id
       WHERE paper.admission_unit_id IS NULL) AS question_count
    FROM public.exam_papers AS paper
    WHERE paper.admission_unit_id IS NULL
  )
  -- Units with at least one paper, with their university.
  SELECT
    institution.id,
    institution.code,
    institution.name_bn,
    institution.name_en,
    unit.id,
    unit.code,
    unit.name_bn,
    unit.name_en,
    paper_counts.total_exams,
    paper_counts.published_exams,
    paper_counts.draft_exams,
    COALESCE(question_counts.question_count, 0)
  FROM public.admission_units AS unit
  JOIN public.institutions AS institution ON institution.id = unit.institution_id
  JOIN paper_counts ON paper_counts.unit_id = unit.id
  LEFT JOIN question_counts ON question_counts.unit_id = unit.id

  UNION ALL

  -- Papers with no unit, reported once so the panel total matches the catalog.
  SELECT
    NULL::uuid,
    NULL::text,
    NULL::text,
    NULL::text,
    NULL::uuid,
    NULL::text,
    'ইউনিট লিংক নেই',
    'No unit linked',
    unlinked.total_exams,
    unlinked.published_exams,
    unlinked.draft_exams,
    unlinked.question_count
  FROM unlinked
  WHERE unlinked.total_exams > 0

  -- Ordinal positions: inside a RETURNS TABLE function the output column
  -- names are also variable names, so an ORDER BY on the name would be
  -- ambiguous. 4 = institution_name_en, 8 = unit_name_en.
  ORDER BY 4 NULLS LAST, 8 NULLS LAST;
$$;

COMMENT ON FUNCTION public.admin_exam_scope_summary() IS
  'Exam counts per university and unit, plus one row for papers without a unit. Live counts; units with zero papers are included so gaps stay visible.';

REVOKE ALL ON FUNCTION public.admin_exam_scope_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_exam_scope_summary() TO service_role;
