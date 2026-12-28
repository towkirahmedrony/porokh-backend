-- Extend the 'hub' content version to every table the cached catalogs read.
--
-- The admission hub catalog and the question-bank facets are cached on the
-- device keyed on the `hub` version token. That token already moved on
-- subjects / questions / exam_papers; these five tables also feed those two
-- reads, so a change in them has to invalidate the cached copy as well. Without
-- them a renamed unit or institution, a new chapter/topic, or a re-linked
-- question reference would stay stale until some unrelated edit bumped the
-- version.
--
-- Additive only: it adds statement-level triggers that reuse the existing
-- bump_content_hub_version() function. Row data is untouched.

drop trigger if exists trg_cv_hub_admission_units on public.admission_units;
create trigger trg_cv_hub_admission_units
  after insert or update or delete on public.admission_units
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_institutions on public.institutions;
create trigger trg_cv_hub_institutions
  after insert or update or delete on public.institutions
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_chapters on public.chapters;
create trigger trg_cv_hub_chapters
  after insert or update or delete on public.chapters
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_topics on public.topics;
create trigger trg_cv_hub_topics
  after insert or update or delete on public.topics
  for each statement execute function public.bump_content_hub_version();

drop trigger if exists trg_cv_hub_question_institution_references
  on public.question_institution_references;
create trigger trg_cv_hub_question_institution_references
  after insert or update or delete on public.question_institution_references
  for each statement execute function public.bump_content_hub_version();
