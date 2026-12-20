-- Exam hub overview: exact per-paper question counts.
--
-- `getOverview()` built its "papers without questions" alerts from a
-- `exam_paper_questions` read capped at 20 000 rows. The table holds ~36 000
-- links spread across every paper, and the read had no ORDER BY, so the capped
-- slice was an arbitrary subset: papers whose links fell outside it were
-- reported as having no questions. The panel showed "19 published exam(s) have
-- no questions" while exactly one paper (a draft) is empty.
--
-- Counting in SQL removes the cap entirely: one row per paper with links, so a
-- paper is absent only when it genuinely has no questions.
CREATE OR REPLACE FUNCTION public.admin_exam_question_counts()
RETURNS TABLE (exam_id text, question_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT link.exam_id, count(*) AS question_count
  FROM public.exam_paper_questions AS link
  GROUP BY link.exam_id;
$$;

COMMENT ON FUNCTION public.admin_exam_question_counts() IS
  'Question links per exam paper. Papers with no links are absent, so a missing row means zero questions.';

REVOKE ALL ON FUNCTION public.admin_exam_question_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_exam_question_counts() TO service_role;
