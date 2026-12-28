-- Rollback for 20261230090000_past_paper_catalog.sql.
--
-- Drops the catalog function only. The tables, indexes and the
-- student_exam_question_counts function it reads are untouched, so the app can
-- fall back to the four-read path without a data change.

drop function if exists public.get_past_paper_catalog();
