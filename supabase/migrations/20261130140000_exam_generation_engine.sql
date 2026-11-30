-- Exam & Admission: automated exam generation engine and question bank analytics.
--
-- Additive only. Nothing here rewrites existing rows: every new object is a new
-- table, a nullable column, an index or a function. Existing exam papers,
-- question links, attempts and results keep their current shape, so the student
-- app reads exactly the same columns it reads today.
--
-- What this adds:
--
--   1. Indexes for the eligibility joins the generator and the analytics run.
--   2. exam_papers.generation_meta - the audit record of how a paper was built
--      (mode, filters, distribution, admin, timestamp). The selected question
--      ids are NOT copied here; they already live in exam_paper_questions.
--   3. exam_templates / exam_template_items - reusable generation configurations
--      (a configuration, never a frozen question set).
--   4. Five admin RPCs that do the counting, the eligibility filtering and the
--      random selection in the database. Selection never happens in the browser.
--
-- Security: every function is SECURITY DEFINER with an empty search_path and
-- fully-qualified names, and is revoked from public/anon/authenticated. They are
-- executable by service_role only, which is the backend's key. A student token
-- cannot reach them.

-- ---------------------------------------------------------------------------
-- 1. Indexes
-- ---------------------------------------------------------------------------
-- The generator filters a reference row by unit (+ optional shift and year) and
-- then joins it back to questions. Both directions are covered here.
CREATE INDEX IF NOT EXISTS idx_qir_unit_shift_year
  ON public.question_institution_references (admission_unit_id, shift, exam_year_label)
  WHERE admission_unit_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_qir_unit_question
  ON public.question_institution_references (admission_unit_id, question_id)
  WHERE admission_unit_id IS NOT NULL;

-- The eligibility predicate itself (active + published + not deleted) is the
-- same for the pool count, the analytics and the selection.
CREATE INDEX IF NOT EXISTS idx_questions_eligible_subject
  ON public.questions (subject_id)
  WHERE is_active AND status = 'published' AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Generation metadata on exam_papers
-- ---------------------------------------------------------------------------
ALTER TABLE public.exam_papers
  ADD COLUMN IF NOT EXISTS generation_meta jsonb;

COMMENT ON COLUMN public.exam_papers.generation_meta IS
  'How this paper was produced, when it came from the automatic generator. NULL for manually built and legacy papers. Shape: {mode: "auto"|"manual", filters: {admission_unit_id, shift, exam_year_label}, distribution: [{subject_id, requested}], generated_at, generated_by, template_id}. The selected question ids are not stored here: exam_paper_questions is the single source of truth for the question set.';

-- ---------------------------------------------------------------------------
-- 3. Exam generation templates
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.exam_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'admission',
  track text,
  exam_type text,
  institution_id uuid REFERENCES public.institutions(id) ON UPDATE CASCADE ON DELETE SET NULL,
  admission_unit_id uuid REFERENCES public.admission_units(id) ON UPDATE CASCADE ON DELETE SET NULL,
  shift text,
  exam_year_label text,
  duration_min integer,
  default_negative_marks numeric,
  pass_mark numeric,
  is_premium boolean NOT NULL DEFAULT false,
  show_leaderboard boolean NOT NULL DEFAULT true,
  instructions text,
  instructions_en text,
  created_by uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT exam_templates_name_not_blank CHECK (char_length(btrim(name)) > 0),
  CONSTRAINT exam_templates_shift_check
    CHECK (shift IS NULL OR shift IN ('shift-1', 'shift-2', 'shift-3', 'shift-4')),
  CONSTRAINT exam_templates_duration_check
    CHECK (duration_min IS NULL OR (duration_min >= 1 AND duration_min <= 600))
);

CREATE INDEX IF NOT EXISTS idx_exam_templates_unit
  ON public.exam_templates (admission_unit_id, is_active);

CREATE TABLE IF NOT EXISTS public.exam_template_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.exam_templates(id) ON UPDATE CASCADE ON DELETE CASCADE,
  subject_id text NOT NULL REFERENCES public.subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  question_count integer NOT NULL,
  sequence integer NOT NULL DEFAULT 0,
  CONSTRAINT exam_template_items_count_check CHECK (question_count > 0),
  CONSTRAINT exam_template_items_subject_unique UNIQUE (template_id, subject_id)
);

CREATE INDEX IF NOT EXISTS idx_exam_template_items_template
  ON public.exam_template_items (template_id, sequence);

DROP TRIGGER IF EXISTS trg_exam_templates_updated_at ON public.exam_templates;
CREATE TRIGGER trg_exam_templates_updated_at
  BEFORE UPDATE ON public.exam_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.exam_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_template_items ENABLE ROW LEVEL SECURITY;

-- Admins manage templates from the panel. Students have no reason to read them,
-- so no policy grants anon/authenticated access; the backend service_role keeps
-- its server-side bypass.
DROP POLICY IF EXISTS exam_templates_admin_manage ON public.exam_templates;
CREATE POLICY exam_templates_admin_manage
  ON public.exam_templates
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS exam_template_items_admin_manage ON public.exam_template_items;
CREATE POLICY exam_template_items_admin_manage
  ON public.exam_template_items
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON TABLE public.exam_templates FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.exam_template_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.exam_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.exam_template_items TO authenticated;
GRANT ALL ON TABLE public.exam_templates TO service_role;
GRANT ALL ON TABLE public.exam_template_items TO service_role;

COMMENT ON TABLE public.exam_templates IS
  'Reusable exam generation configurations. A template stores the target distribution and the admission scope, never a random question selection; reusing it draws a fresh question set.';
COMMENT ON TABLE public.exam_template_items IS
  'Subject-wise question counts for a template. One row per subject, enforced by the unique constraint.';

-- ---------------------------------------------------------------------------
-- 4. Analytics
-- ---------------------------------------------------------------------------
-- One round trip for the whole Question Bank dashboard. Every number is counted
-- from public.questions and public.question_institution_references; nothing is
-- stored, so the dashboard cannot drift from the bank.
--
-- p_min_questions is the sufficiency threshold used to flag a university whose
-- pool is too small to build a standard paper from. It is a parameter (default
-- 50, one admission paper) rather than a stored setting so the dashboard can be
-- re-pointed without a migration.
CREATE OR REPLACE FUNCTION public.admin_question_bank_analytics(
  p_min_questions integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
WITH q AS (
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
q_norm AS (
  SELECT
    q.*,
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
-- The same reference row must satisfy every filter, so the links are collapsed
-- to distinct (question, institution, unit, shift, year) tuples first.
links AS (
  SELECT DISTINCT
    reference.question_id,
    reference.institution_id,
    reference.admission_unit_id,
    reference.shift,
    reference.exam_year_label
  FROM public.question_institution_references AS reference
),
q_links AS (
  SELECT
    q_norm.id,
    link.institution_id,
    link.admission_unit_id,
    link.shift,
    link.exam_year_label
  FROM q_norm
  JOIN links AS link ON link.question_id = q_norm.id
),
unit_catalog AS (
  SELECT
    unit.id,
    unit.institution_id,
    unit.code,
    unit.name_bn,
    unit.name_en,
    unit.is_active,
    unit.display_order
  FROM public.admission_units AS unit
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
    max(q_links.exam_year_label) AS latest_year_label,
    jsonb_agg(DISTINCT q_links.shift) FILTER (WHERE q_links.shift IS NOT NULL) AS shifts,
    jsonb_agg(DISTINCT q_links.exam_year_label) FILTER (WHERE q_links.exam_year_label IS NOT NULL) AS years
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
-- A question only "misses a shift" when a unit it belongs to actually uses
-- shifts. Otherwise NULL is the correct value and must not be reported.
shift_required_units AS (
  SELECT DISTINCT admission_unit_id
  FROM public.question_institution_references
  WHERE shift IS NOT NULL AND admission_unit_id IS NOT NULL
),
quality AS (
  SELECT
    count(*) FILTER (WHERE q_norm.subject_id IS NULL) AS no_subject,
    count(*) FILTER (WHERE NOT q_norm.has_correct_option) AS no_correct_answer,
    count(*) FILTER (WHERE q_norm.option_count < 2) AS too_few_options,
    count(*) FILTER (WHERE q_norm.explanation IS NULL) AS no_explanation,
    count(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM links WHERE links.question_id = q_norm.id
    )) AS no_institution,
    count(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM links WHERE links.question_id = q_norm.id AND links.institution_id IS NOT NULL
    )) AS no_university_reference,
    count(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM links WHERE links.question_id = q_norm.id AND links.admission_unit_id IS NOT NULL
    )) AS no_unit,
    count(*) FILTER (WHERE EXISTS (
      SELECT 1 FROM links
      JOIN shift_required_units ON shift_required_units.admission_unit_id = links.admission_unit_id
      WHERE links.question_id = q_norm.id
    ) AND NOT EXISTS (
      SELECT 1 FROM links WHERE links.question_id = q_norm.id AND links.shift IS NOT NULL
    )) AS missing_shift,
    count(*) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM links WHERE links.question_id = q_norm.id AND links.exam_year_label IS NOT NULL
    )) AS missing_year,
    count(*) FILTER (WHERE q_norm.chapter_id IS NULL AND q_norm.topic_id IS NULL) AS no_curriculum
  FROM q_norm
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
      WHERE subject_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM links WHERE links.question_id = q_norm.id AND links.institution_id IS NOT NULL
      )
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
    FROM unit_catalog AS unit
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

REVOKE ALL ON FUNCTION public.admin_question_bank_analytics(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_bank_analytics(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Admission scope catalog (cascading filters)
-- ---------------------------------------------------------------------------
-- Feeds the admin filter bar: institution -> unit -> shifts/years. Only units
-- that a question actually references, plus the unit catalogue, are returned, so
-- the dropdown cannot offer a unit the bank has no questions for without saying
-- so (question_count = 0).
CREATE OR REPLACE FUNCTION public.admin_admission_scope_catalog()
RETURNS TABLE (
  admission_unit_id uuid,
  institution_id uuid,
  institution_code text,
  institution_name_bn text,
  institution_name_en text,
  unit_code text,
  unit_name_bn text,
  unit_name_en text,
  is_active boolean,
  question_count bigint,
  eligible_count bigint,
  shifts text[],
  years text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    unit.id,
    unit.institution_id,
    institution.code,
    institution.name_bn,
    institution.name_en,
    unit.code,
    unit.name_bn,
    unit.name_en,
    unit.is_active,
    COALESCE(counts.total, 0),
    COALESCE(counts.eligible, 0),
    COALESCE(counts.shifts, ARRAY[]::text[]),
    COALESCE(counts.years, ARRAY[]::text[])
  FROM public.admission_units AS unit
  JOIN public.institutions AS institution ON institution.id = unit.institution_id
  LEFT JOIN (
    SELECT
      reference.admission_unit_id AS unit_id,
      count(DISTINCT reference.question_id) AS total,
      count(DISTINCT reference.question_id) FILTER (
        WHERE question.is_active AND question.status = 'published' AND question.deleted_at IS NULL
      ) AS eligible,
      array_agg(DISTINCT reference.shift ORDER BY reference.shift)
        FILTER (WHERE reference.shift IS NOT NULL) AS shifts,
      array_agg(DISTINCT reference.exam_year_label ORDER BY reference.exam_year_label DESC)
        FILTER (WHERE reference.exam_year_label IS NOT NULL) AS years
    FROM public.question_institution_references AS reference
    JOIN public.questions AS question ON question.id = reference.question_id
    WHERE reference.admission_unit_id IS NOT NULL
    GROUP BY reference.admission_unit_id
  ) AS counts ON counts.unit_id = unit.id
  ORDER BY institution.name_bn, unit.display_order, unit.code;
$$;

COMMENT ON FUNCTION public.admin_admission_scope_catalog() IS
  'Admission units with their question counts, available shifts and exam years. Drives the cascading university > unit > shift > year filters.';

REVOKE ALL ON FUNCTION public.admin_admission_scope_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_admission_scope_catalog() TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Subject availability inside one admission scope
-- ---------------------------------------------------------------------------
-- "How many questions can I draw for this unit / shift / year, per subject?"
-- The same predicate the selector uses, so the builder's availability column and
-- the selection cannot disagree.
CREATE OR REPLACE FUNCTION public.admin_admission_question_pool(
  p_admission_unit_id uuid,
  p_shift text DEFAULT NULL,
  p_exam_year_label text DEFAULT NULL,
  p_subject_ids text[] DEFAULT NULL
)
RETURNS TABLE (
  subject_id text,
  total_count bigint,
  eligible_count bigint,
  with_answer_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH scoped AS (
    SELECT DISTINCT
      question.id,
      question.subject_id,
      question.is_active,
      question.status,
      question.deleted_at,
      question.options
    FROM public.question_institution_references AS reference
    JOIN public.questions AS question ON question.id = reference.question_id
    WHERE reference.admission_unit_id = p_admission_unit_id
      AND (p_shift IS NULL OR reference.shift = p_shift)
      AND (p_exam_year_label IS NULL OR reference.exam_year_label = p_exam_year_label)
      AND (p_subject_ids IS NULL OR question.subject_id = ANY (p_subject_ids))
  )
  SELECT
    scoped.subject_id,
    count(*) AS total_count,
    count(*) FILTER (
      WHERE scoped.is_active AND scoped.status = 'published' AND scoped.deleted_at IS NULL
    ) AS eligible_count,
    count(*) FILTER (
      WHERE scoped.is_active
        AND scoped.status = 'published'
        AND scoped.deleted_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(scoped.options) = 'array' THEN scoped.options ELSE '[]'::jsonb END
          ) AS option
          WHERE option->>'isCorrect' = 'true'
        )
    ) AS with_answer_count
  FROM scoped
  WHERE scoped.subject_id IS NOT NULL
  GROUP BY scoped.subject_id
  ORDER BY scoped.subject_id;
$$;

COMMENT ON FUNCTION public.admin_admission_question_pool(uuid, text, text, text[]) IS
  'Eligible question counts per subject for one admission unit/shift/year scope. Mirrors the selector predicate exactly.';

REVOKE ALL ON FUNCTION public.admin_admission_question_pool(uuid, text, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_admission_question_pool(uuid, text, text, text[]) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Random selection
-- ---------------------------------------------------------------------------
-- p_distribution is {"<subject_id>": <count>, ...}. Selection happens here, in
-- one statement, and returns at most `count` distinct question ids per subject.
--
-- Why it cannot repeat a question: a question has exactly one subject_id, so two
-- subjects can never draw the same row, and within a subject the pool is
-- DISTINCT ON the id before any limit is applied. p_exclude lets the caller keep
-- the questions it already holds (regeneration of a single subject).
--
-- Ordering is random() over the already-narrowed pool: a unit's pool is at most
-- a few thousand rows (the largest is 1,656), so this is a sort over a filtered
-- subset, not a full-table random sort. The filter is served by
-- idx_qir_unit_shift_year.
--
-- A subject with fewer eligible questions than requested returns fewer rows. The
-- caller must compare against the request; this function never pads, never
-- borrows from another subject and never silently reduces a count.
CREATE OR REPLACE FUNCTION public.admin_pick_exam_questions(
  p_admission_unit_id uuid,
  p_shift text,
  p_exam_year_label text,
  p_distribution jsonb,
  p_exclude uuid[] DEFAULT ARRAY[]::uuid[]
)
RETURNS TABLE (
  subject_id text,
  question_id uuid,
  subject_rank integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH requested AS (
    SELECT
      entry.key AS subject_key,
      (entry.value)::integer AS requested_count
    FROM jsonb_each_text(COALESCE(p_distribution, '{}'::jsonb)) AS entry
    WHERE (entry.value)::integer > 0
  ),
  pool AS (
    SELECT DISTINCT
      question.id,
      question.subject_id
    FROM public.question_institution_references AS reference
    JOIN public.questions AS question ON question.id = reference.question_id
    WHERE reference.admission_unit_id = p_admission_unit_id
      AND (p_shift IS NULL OR reference.shift = p_shift)
      AND (p_exam_year_label IS NULL OR reference.exam_year_label = p_exam_year_label)
      AND question.is_active
      AND question.status = 'published'
      AND question.deleted_at IS NULL
      AND question.subject_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(question.options) = 'array' THEN question.options ELSE '[]'::jsonb END
        ) AS option
        WHERE option->>'isCorrect' = 'true'
      )
      AND NOT (question.id = ANY (COALESCE(p_exclude, ARRAY[]::uuid[])))
  ),
  ranked AS (
    SELECT
      pool.subject_id,
      pool.id AS question_id,
      row_number() OVER (PARTITION BY pool.subject_id ORDER BY random()) AS position
    FROM pool
    JOIN requested ON requested.subject_key = pool.subject_id
  )
  SELECT
    ranked.subject_id,
    ranked.question_id,
    ranked.position::integer
  FROM ranked
  JOIN requested ON requested.subject_key = ranked.subject_id
  WHERE ranked.position <= requested.requested_count
  ORDER BY ranked.subject_id, ranked.position;
$$;

COMMENT ON FUNCTION public.admin_pick_exam_questions(uuid, text, text, jsonb, uuid[]) IS
  'Random, duplicate-free question selection for one admission unit/shift/year scope. Returns fewer rows than requested when the pool is short; the caller owns the shortfall report.';

REVOKE ALL ON FUNCTION public.admin_pick_exam_questions(uuid, text, text, jsonb, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_pick_exam_questions(uuid, text, text, jsonb, uuid[]) TO service_role;

-- ---------------------------------------------------------------------------
-- 8. Question ids for a data-quality issue
-- ---------------------------------------------------------------------------
-- The dashboard links a problem count to the questions behind it. Resolving the
-- id list in the browser would mean shipping thousands of ids, so the page is
-- resolved here and the caller fetches only the ids on screen.
--
-- p_issue is validated against an allowlist; an unknown value raises instead of
-- returning an empty page that would look like "no problems".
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
  problem_sql text;
  safe_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
  safe_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  problem_sql := CASE p_issue
    WHEN 'no_subject' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND question.subject_id IS NULL'
    WHEN 'no_university' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM public.question_institution_references AS reference
          WHERE reference.question_id = question.id AND reference.institution_id IS NOT NULL)'
    WHEN 'no_unit' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM public.question_institution_references AS reference
          WHERE reference.question_id = question.id AND reference.admission_unit_id IS NOT NULL)'
    WHEN 'missing_shift' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL
          AND EXISTS (
            SELECT 1 FROM public.question_institution_references AS reference
            JOIN (
              SELECT DISTINCT admission_unit_id FROM public.question_institution_references
              WHERE shift IS NOT NULL AND admission_unit_id IS NOT NULL
            ) AS shifted ON shifted.admission_unit_id = reference.admission_unit_id
            WHERE reference.question_id = question.id)
          AND NOT EXISTS (
            SELECT 1 FROM public.question_institution_references AS reference
            WHERE reference.question_id = question.id AND reference.shift IS NOT NULL)'
    WHEN 'missing_year' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM public.question_institution_references AS reference
          WHERE reference.question_id = question.id AND reference.exam_year_label IS NOT NULL)'
    WHEN 'no_correct_answer' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(question.options) = ''array'' THEN question.options ELSE ''[]''::jsonb END
          ) AS option WHERE option->>''isCorrect'' = ''true'')'
    WHEN 'too_few_options' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL
          AND (CASE WHEN jsonb_typeof(question.options) = ''array''
                    THEN jsonb_array_length(question.options) ELSE 0 END) < 2'
    WHEN 'no_explanation' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL AND question.explanation IS NULL'
    WHEN 'no_curriculum' THEN
      'SELECT question.id FROM public.questions AS question
        WHERE question.deleted_at IS NULL
          AND question.chapter_id IS NULL AND question.topic_id IS NULL'
    ELSE NULL
  END;

  IF problem_sql IS NULL THEN
    RAISE EXCEPTION 'unknown question quality issue: %', p_issue
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN QUERY EXECUTE format(
    'WITH problem AS (%s), counted AS (SELECT count(*) AS total FROM problem)
     SELECT problem.id, counted.total
     FROM problem, counted
     ORDER BY problem.id
     LIMIT %s OFFSET %s',
    problem_sql,
    safe_limit,
    safe_offset
  );
END;
$$;

COMMENT ON FUNCTION public.admin_question_quality_ids(text, integer, integer) IS
  'One page of question ids behind a data-quality issue, plus the exact total. Used by the dashboard drill-down; never modifies a record.';

REVOKE ALL ON FUNCTION public.admin_question_quality_ids(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_question_quality_ids(text, integer, integer) TO service_role;
