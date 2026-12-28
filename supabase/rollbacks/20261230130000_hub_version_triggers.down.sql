-- Rollback for 20261230130000_hub_version_triggers.sql.
--
-- Drops only the five extra 'hub' version triggers added by that migration.
-- The pre-existing hub triggers (subjects, questions, exam_papers) and the
-- content_versions table stay as they were.

drop trigger if exists trg_cv_hub_admission_units on public.admission_units;
drop trigger if exists trg_cv_hub_institutions on public.institutions;
drop trigger if exists trg_cv_hub_chapters on public.chapters;
drop trigger if exists trg_cv_hub_topics on public.topics;
drop trigger if exists trg_cv_hub_question_institution_references
  on public.question_institution_references;
