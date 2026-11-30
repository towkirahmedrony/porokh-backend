-- Eligibility check for an explicit question set.
--
-- The generator previews by drawing questions server-side, but an admin may then
-- remove, replace or add a question by hand. Those edits must be re-checked at
-- save time, and the check has to be the same predicate the selector used:
-- otherwise "it was in the preview" and "it is allowed in the paper" drift apart.
--
-- Returning the subject alongside `eligible` lets the caller re-verify the
-- subject distribution of an edited set in the same round trip, instead of one
-- query per subject.
CREATE OR REPLACE FUNCTION public.admin_question_scope_check(
  p_admission_unit_id uuid,
  p_shift text,
  p_exam_year_label text,
  p_question_ids uuid[]
)
RETURNS TABLE (
  question_id uuid,
  subject_id text,
  eligible boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH asked AS (
    SELECT DISTINCT unnest(COALESCE(p_question_ids, ARRAY[]::uuid[])) AS id
  ),
  scoped AS (
    SELECT DISTINCT
      reference.question_id
    FROM public.question_institution_references AS reference
    WHERE reference.admission_unit_id = p_admission_unit_id
      AND (p_shift IS NULL OR reference.shift = p_shift)
      AND (p_exam_year_label IS NULL OR reference.exam_year_label = p_exam_year_label)
      AND reference.question_id = ANY (COALESCE(p_question_ids, ARRAY[]::uuid[]))
  )
  SELECT
    asked.id,
    question.subject_id,
    (
      scoped.question_id IS NOT NULL
      AND question.is_active
      AND question.status = 'published'
      AND question.deleted_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(question.options) = 'array' THEN question.options ELSE '[]'::jsonb END
        ) AS option
        WHERE option->>'isCorrect' = 'true'
      )
    ) AS eligible
  FROM asked
  LEFT JOIN public.questions AS question ON question.id = asked.id
  LEFT JOIN scoped ON scoped.question_id = asked.id;
$$;

COMMENT ON FUNCTION public.admin_question_scope_check(uuid, text, text, uuid[]) IS
  'Reports, for each supplied question id, whether it is eligible inside one admission unit/shift/year scope. Uses the same predicate as admin_pick_exam_questions.';

REVOKE ALL ON FUNCTION public.admin_question_scope_check(uuid, text, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_scope_check(uuid, text, text, uuid[]) TO service_role;
