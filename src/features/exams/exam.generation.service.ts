/**
 * Automatic exam generation: preview, preview-regenerate and create.
 *
 * The split of responsibility is deliberate.
 *
 *   - The database counts and selects (`admin_admission_question_pool`,
 *     `admin_pick_exam_questions`, `admin_question_scope_check`). Selection never
 *     happens in the browser and the browser never receives the candidate set.
 *   - exam.generation.ts validates the request and does the arithmetic.
 *   - This service resolves the unit, calls those functions, and writes the paper
 *     and its links with a compensating delete if the link insert fails.
 *
 * Generation produces an ordinary exam_papers row with ordinary
 * exam_paper_questions links. A student cannot tell a generated paper from a
 * hand-built one, which is what keeps the student app unchanged.
 */

import { randomUUID } from 'crypto';
import { supabase } from '../../config/supabase';
import { cache } from '../../lib/cache/cache';
import logger from '../../lib/utils/logger';
import { ExamAuthoringError, MAX_EXAM_QUESTIONS } from './exam.authoring';
import { publishPaperToContentCache } from '../content/r2.publisher';
import {
  assertNoDuplicateQuestions,
  assertSelectionMatchesDistribution,
  assessDistribution,
  buildGenerationMeta,
  computeExamTotals,
  distributionToRpcObject,
  totalQuestionsFromDistribution,
  type ExamGenerationConfig,
  type ExamGenerationDistributionItem,
  type SubjectAvailability,
} from './exam.generation';

type AnyObject = Record<string, any>;

/** PostgREST `in()` is a URL parameter, so ids are requested in chunks. */
const ID_CHUNK_SIZE = 100;

const chunk = <T>(values: T[], size = ID_CHUNK_SIZE): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
};

/**
 * Paper-set identifier for a generated model test.
 *
 * The sitting-unique index needs one paper per (unit, year, session, shift, set,
 * type); a model test has no year, so it carries its own set instead. The value is
 * readable (auto-20261201143005-9f3a) so an admin can identify a paper in the list.
 */
const derivePaperSet = (isoTimestamp: string): string => {
  const compact = isoTimestamp.replace(/[-:T.Z]/g, '').slice(0, 14);

  return `auto-${compact}-${randomUUID().slice(0, 4)}`;
};

export interface GenerationScopeSummary {
  admission_unit_id: string;
  unit_code: string | null;
  unit_name_bn: string | null;
  unit_name_en: string | null;
  institution_id: string | null;
  institution_name_bn: string | null;
  institution_name_en: string | null;
  shift: string | null;
  exam_year_label: string | null;
}

export interface PreviewQuestion {
  id: string;
  subject_id: string | null;
  subject_name_bn: string | null;
  subject_name_en: string | null;
  text_bn: string | null;
  text_en: string | null;
  difficulty_level: string | null;
  type: string | null;
  marks: number;
  sequence: number;
}

export interface GenerationPreview {
  scope: GenerationScopeSummary;
  distribution: Array<{
    subject_id: string;
    subject_name_bn: string | null;
    subject_name_en: string | null;
    requested: number;
    available: number;
    shortfall: number;
  }>;
  totals: {
    question_count: number;
    total_requested: number;
    total_available: number;
    total_marks: number;
    pass_mark: number;
    duration_min: number;
  };
  achievable: boolean;
  warnings: string[];
  questions: PreviewQuestion[];
}

export interface SubjectPoolRow {
  subject_id: string;
  subject_name_bn: string | null;
  subject_name_en: string | null;
  total_count: number;
  eligible_count: number;
  with_answer_count: number;
}

const questionText = (body: unknown): { bn: string | null; en: string | null } => {
  const value = (body ?? {}) as AnyObject;
  const bn = typeof value.text_bn === 'string' ? value.text_bn : null;
  const en = typeof value.text_en === 'string' ? value.text_en : null;

  return { bn, en };
};

export class ExamGenerationService {
  /** University/unit labels for the preview header; also validates the unit. */
  static async resolveScope(config: ExamGenerationConfig): Promise<GenerationScopeSummary> {
    const { data: unit, error } = await supabase
      .from('admission_units')
      .select('id, code, name_bn, name_en, institution_id')
      .eq('id', config.scope.admission_unit_id)
      .maybeSingle();

    if (error) throw new Error(error.message);

    if (!unit) {
      throw new ExamAuthoringError(
        'Admission unit not found',
        400,
        'ADMISSION_UNIT_NOT_FOUND'
      );
    }

    const institutionId = String(unit.institution_id ?? '');

    if (config.scope.admission_university_id && config.scope.admission_university_id !== institutionId) {
      throw new ExamAuthoringError(
        'The selected unit does not belong to the selected university',
        400,
        'ADMISSION_UNIT_MISMATCH'
      );
    }

    const { data: institution, error: institutionError } = await supabase
      .from('institutions')
      .select('id, name_bn, name_en, type')
      .eq('id', institutionId)
      .maybeSingle();

    if (institutionError) throw new Error(institutionError.message);

    if (!institution) {
      throw new ExamAuthoringError(
        'The admission unit is not attached to an institution',
        400,
        'ADMISSION_UNIT_NO_INSTITUTION'
      );
    }

    if (institution.type !== 'university') {
      throw new ExamAuthoringError(
        'The selected admission unit is not attached to a university',
        400,
        'ADMISSION_UNIT_NOT_UNIVERSITY'
      );
    }

    return {
      admission_unit_id: String(unit.id),
      unit_code: unit.code ?? null,
      unit_name_bn: unit.name_bn ?? null,
      unit_name_en: unit.name_en ?? null,
      institution_id: institutionId,
      institution_name_bn: institution.name_bn ?? null,
      institution_name_en: institution.name_en ?? null,
      shift: config.scope.shift,
      exam_year_label: config.scope.exam_year_label,
    };
  }

  /**
   * Eligible counts per subject for one unit/shift/year scope, with subject
   * labels so the builder can name a shortage instead of showing an id.
   */
  static async getPool(params: {
    admissionUnitId: string;
    shift?: string | null;
    examYearLabel?: string | null;
    subjectIds?: string[] | null;
  }): Promise<SubjectPoolRow[]> {
    if (!params.admissionUnitId) {
      throw new ExamAuthoringError('admission_unit_id is required', 400, 'VALIDATION_FAILED');
    }

    const { data, error } = await supabase.rpc('admin_admission_question_pool', {
      p_admission_unit_id: params.admissionUnitId,
      p_shift: params.shift ?? null,
      p_exam_year_label: params.examYearLabel ?? null,
      p_subject_ids: params.subjectIds && params.subjectIds.length > 0 ? params.subjectIds : null,
    });

    if (error) throw new Error(error.message);

    const rows = (data ?? []) as AnyObject[];
    const labels = await this.subjectLabels(rows.map((row) => String(row.subject_id)));

    return rows.map((row) => ({
      subject_id: String(row.subject_id),
      subject_name_bn: labels.get(String(row.subject_id))?.bn ?? null,
      subject_name_en: labels.get(String(row.subject_id))?.en ?? null,
      total_count: Number(row.total_count ?? 0),
      eligible_count: Number(row.eligible_count ?? 0),
      with_answer_count: Number(row.with_answer_count ?? 0),
    }));
  }

  static async subjectLabels(
    subjectIds: string[]
  ): Promise<Map<string, { bn: string | null; en: string | null }>> {
    const ids = [...new Set(subjectIds.filter(Boolean))];
    const labels = new Map<string, { bn: string | null; en: string | null }>();

    if (ids.length === 0) return labels;

    const { data, error } = await supabase.from('subjects').select('id, name_bn, name_en').in('id', ids);

    if (error) throw new Error(error.message);

    for (const row of (data ?? []) as AnyObject[]) {
      labels.set(String(row.id), { bn: row.name_bn ?? null, en: row.name_en ?? null });
    }

    return labels;
  }

  /**
   * Draws the questions for a config without writing anything.
   *
   * `excludeQuestionIds` is what makes subject-level regeneration safe: the
   * questions the admin is keeping are removed from the pool before the draw, so
   * a replacement can never collide with a kept question.
   */
  private static async drawQuestions(
    config: ExamGenerationConfig,
    { excludeQuestionIds = [] as string[], distribution = config.distribution } = {}
  ): Promise<{ questions: string[]; bySubject: Map<string, string[]> }> {
    const { data, error } = await supabase.rpc('admin_pick_exam_questions', {
      p_admission_unit_id: config.scope.admission_unit_id,
      p_shift: config.scope.shift,
      p_exam_year_label: config.scope.exam_year_label,
      p_distribution: distributionToRpcObject(distribution),
      p_exclude: excludeQuestionIds,
    });

    if (error) throw new Error(error.message);

    const bySubject = new Map<string, string[]>();

    for (const row of (data ?? []) as AnyObject[]) {
      const subjectId = String(row.subject_id);
      const questionId = String(row.question_id);

      if (!bySubject.has(subjectId)) bySubject.set(subjectId, []);
      bySubject.get(subjectId)!.push(questionId);
    }

    // The RPC returns subject-ranked rows; the paper keeps subject grouping in
    // the distribution order so a generated paper reads section by section.
    const questions: string[] = [];

    for (const item of distribution) {
      const picked = bySubject.get(item.subject_id) ?? [];
      questions.push(...picked);
    }

    return { questions, bySubject };
  }

  private static async questionDetails(
    questionIds: string[],
    config: ExamGenerationConfig
  ): Promise<Map<string, AnyObject>> {
    const details = new Map<string, AnyObject>();

    if (questionIds.length === 0) return details;

    const results = await Promise.all(
      chunk(questionIds).map((ids) =>
        supabase
          .from('questions')
          .select('id, body, subject_id, difficulty_level, type')
          .in('id', ids)
      )
    );

    const firstError = results.find((result) => result.error)?.error;
    if (firstError) throw new Error(firstError.message);

    for (const result of results) {
      for (const row of (result.data ?? []) as AnyObject[]) {
        details.set(String(row.id), row);
      }
    }

    // A selected question must exist: a missing row would silently shorten the
    // paper, so it is treated as a failed generation instead.
    const missing = questionIds.filter((id) => !details.has(id));
    if (missing.length > 0) {
      throw new ExamAuthoringError(
        'A selected question could not be read back. Regenerate the exam.',
        500,
        'QUESTION_READBACK_FAILED',
        { missing_question_ids: missing.slice(0, 25) }
      );
    }

    void config;
    return details;
  }

  private static async buildPreview(
    config: ExamGenerationConfig,
    scope: GenerationScopeSummary,
    questionIds: string[],
    distribution: ExamGenerationDistributionItem[],
    pool: SubjectPoolRow[]
  ): Promise<GenerationPreview> {
    const assessment = assessDistribution(distribution, pool.map((row): SubjectAvailability => ({
      subject_id: row.subject_id,
      total_count: row.total_count,
      eligible_count: row.eligible_count,
      with_answer_count: row.with_answer_count,
    })));

    const details = await this.questionDetails(questionIds, config);
    const labels = await this.subjectLabels(distribution.map((item) => item.subject_id));
    const totals = computeExamTotals(config, questionIds.length);

    const questions: PreviewQuestion[] = questionIds.map((id, index) => {
      const row = details.get(id) ?? {};
      const subjectId = String(row.subject_id ?? '');
      const text = questionText(row.body);

      return {
        id,
        subject_id: subjectId || null,
        subject_name_bn: labels.get(subjectId)?.bn ?? null,
        subject_name_en: labels.get(subjectId)?.en ?? null,
        text_bn: text.bn,
        text_en: text.en,
        difficulty_level: row.difficulty_level ?? null,
        type: row.type ?? null,
        marks: config.marks_per_question,
        sequence: index + 1,
      };
    });

    const warnings = [...assessment.messages];

    if (questionIds.length === 0) {
      warnings.push('No eligible question matched the selected scope.');
    }

    if (!config.scope.shift) {
      warnings.push('No shift filter: questions from every shift are eligible.');
    }

    if (!config.scope.exam_year_label) {
      warnings.push('No admission year filter: questions from every year are eligible.');
    }

    return {
      scope,
      distribution: distribution.map((item) => {
        const row = assessment.items.find((entry) => entry.subject_id === item.subject_id);
        const label = labels.get(item.subject_id);

        return {
          subject_id: item.subject_id,
          subject_name_bn: label?.bn ?? null,
          subject_name_en: label?.en ?? null,
          requested: item.question_count,
          available: row?.available ?? 0,
          shortfall: row?.shortfall ?? item.question_count,
        };
      }),
      totals: {
        question_count: questionIds.length,
        total_requested: assessment.total_requested,
        total_available: assessment.total_available,
        total_marks: totals.total_marks,
        pass_mark: totals.pass_mark,
        duration_min: config.duration_min,
      },
      achievable: assessment.achievable,
      warnings,
      questions,
    };
  }

  /**
   * Full preview: resolve the unit, count the pool, draw the questions.
   * Nothing is written.
   */
  static async preview(config: ExamGenerationConfig): Promise<GenerationPreview> {
    const scope = await this.resolveScope(config);

    const pool = await this.getPool({
      admissionUnitId: config.scope.admission_unit_id,
      shift: config.scope.shift,
      examYearLabel: config.scope.exam_year_label,
      subjectIds: config.distribution.map((item) => item.subject_id),
    });

    const availableSubjects = new Set(pool.map((row) => row.subject_id));
    const unknown = config.distribution
      .filter((item) => !availableSubjects.has(item.subject_id))
      .map((item) => item.subject_id);

    if (unknown.length > 0) {
      throw new ExamAuthoringError(
        'One or more subjects have no questions for the selected scope',
        400,
        'SUBJECT_NOT_IN_SCOPE',
        { subject_ids: unknown }
      );
    }

    const { questions } = await this.drawQuestions(config);

    return this.buildPreview(config, scope, questions, config.distribution, pool);
  }

  /**
   * Redraws a subset of subjects while keeping everything else.
   *
   * `keepQuestionIds` are the questions the admin is keeping; they are excluded
   * from the draw so the result cannot contain the same question twice, and the
   * kept rows are returned unchanged so the UI can rebuild the full set.
   */
  static async regenerate(params: {
    config: ExamGenerationConfig;
    subjectIds: string[];
    keepQuestionIds: string[];
    /**
     * Questions currently held per subject for the subjects being redrawn. They
     * are excluded too, so "regenerate" really means "different questions"
     * rather than "a fresh shuffle of the same pool".
     */
    replacedQuestionIds?: string[];
  }): Promise<GenerationPreview> {
    const { config, subjectIds, keepQuestionIds } = params;

    if (subjectIds.length === 0) {
      throw new ExamAuthoringError('Choose at least one subject to regenerate', 400, 'VALIDATION_FAILED');
    }

    const distribution = config.distribution.filter((item) => subjectIds.includes(item.subject_id));

    if (distribution.length === 0) {
      throw new ExamAuthoringError(
        'The requested subjects are not part of this exam configuration',
        400,
        'SUBJECT_NOT_IN_DISTRIBUTION'
      );
    }

    const scope = await this.resolveScope(config);

    const pool = await this.getPool({
      admissionUnitId: config.scope.admission_unit_id,
      shift: config.scope.shift,
      examYearLabel: config.scope.exam_year_label,
      subjectIds: distribution.map((item) => item.subject_id),
    });

    const exclude = [...new Set([...keepQuestionIds, ...(params.replacedQuestionIds ?? [])])];

    const { questions: redrawn } = await this.drawQuestions(config, { distribution, excludeQuestionIds: exclude });

    // Kept questions are ordered by the distribution first, then the redrawn
    // ones fill their own subject slots.
    const kept = keepQuestionIds.filter((id) => !redrawn.includes(id));
    const ordered = [
      ...kept,
      ...redrawn,
    ];

    assertNoDuplicateQuestions(ordered);

    return this.buildPreview(config, scope, ordered, config.distribution, pool);
  }

  /**
   * Verifies an explicit question set (the admin edited the selection).
   *
   * Eligibility is checked by the database against the same predicate the draw
   * used, so a hand-added question can never be one the selector would reject.
   */
  static async verifySelection(params: {
    config: ExamGenerationConfig;
    questionIds: string[];
  }): Promise<void> {
    const { config, questionIds } = params;

    assertNoDuplicateQuestions(questionIds);

    if (questionIds.length > MAX_EXAM_QUESTIONS) {
      throw new ExamAuthoringError(
        `An exam can hold at most ${MAX_EXAM_QUESTIONS} questions`,
        400,
        'TOO_MANY_QUESTIONS'
      );
    }

    const results = await Promise.all(
      chunk(questionIds).map((ids) =>
        supabase.rpc('admin_question_scope_check', {
          p_admission_unit_id: config.scope.admission_unit_id,
          p_shift: config.scope.shift,
          p_exam_year_label: config.scope.exam_year_label,
          p_question_ids: ids,
        })
      )
    );

    const firstError = results.find((result) => result.error)?.error;
    if (firstError) throw new Error(firstError.message);

    const rows = results.flatMap((result) => (result.data ?? []) as AnyObject[]);
    const byId = new Map(rows.map((row) => [String(row.question_id), row]));

    const ineligible = questionIds.filter((id) => byId.get(id)?.eligible !== true);

    if (ineligible.length > 0) {
      throw new ExamAuthoringError(
        'Some selected questions are not eligible for this university, unit, shift and year',
        400,
        'QUESTION_NOT_ELIGIBLE',
        { question_ids: ineligible.slice(0, 25) }
      );
    }

    assertSelectionMatchesDistribution(
      config.distribution,
      questionIds.map((id) => ({ subject_id: byId.get(id)?.subject_id ?? null }))
    );
  }

  /**
   * Creates the paper and its question links.
   *
   * The paper is inserted unpublished, linked, and only then published, so a
   * half-written paper can never be visible to a student. If the link insert
   * fails the paper is deleted again: Supabase gives no client transaction here,
   * which is why the compensation is explicit.
   */
  static async create(params: {
    config: ExamGenerationConfig;
    adminId: string | null;
    /**
     * An explicit selection from a preview the admin edited. When absent the
     * questions are drawn here, server-side.
     */
    questionIds?: string[] | null;
  }): Promise<AnyObject> {
    const { config, adminId } = params;

    const scope = await this.resolveScope(config);

    let questionIds: string[];

    if (params.questionIds && params.questionIds.length > 0) {
      await this.verifySelection({ config, questionIds: params.questionIds });
      questionIds = params.questionIds;
    } else {
      const pool = await this.getPool({
        admissionUnitId: config.scope.admission_unit_id,
        shift: config.scope.shift,
        examYearLabel: config.scope.exam_year_label,
        subjectIds: config.distribution.map((item) => item.subject_id),
      });

      const assessment = assessDistribution(config.distribution, pool.map((row) => ({
        subject_id: row.subject_id,
        total_count: row.total_count,
        eligible_count: row.eligible_count,
        with_answer_count: row.with_answer_count,
      })));

      if (!assessment.achievable) {
        throw new ExamAuthoringError(
          assessment.messages[0] ??
            'The selected scope does not hold enough questions for the requested distribution',
          400,
          'INSUFFICIENT_QUESTIONS',
          {
            shortfalls: assessment.items.filter((item) => item.shortfall > 0),
            total_requested: assessment.total_requested,
            total_available: assessment.total_available,
          }
        );
      }

      const drawn = await this.drawQuestions(config);
      questionIds = drawn.questions;

      // The RPC can only come back short if the pool changed between the count
      // and the draw. Never persist a paper quieter than the request.
      if (questionIds.length !== totalQuestionsFromDistribution(config.distribution)) {
        throw new ExamAuthoringError(
          `The question bank changed while generating: ${questionIds.length} of ${totalQuestionsFromDistribution(
            config.distribution
          )} questions could still be drawn. Generate again.`,
          409,
          'SELECTION_CHANGED_DURING_GENERATION'
        );
      }
    }

    assertNoDuplicateQuestions(questionIds);

    const totals = computeExamTotals(config, questionIds.length);
    const paperId = randomUUID();
    const generatedAt = new Date().toISOString();

    /*
     * The sitting identity.
     *
     * `exam_papers_admission_sitting_uniq` allows one paper per (unit, year,
     * session, shift, paper_set, exam_type). A historical paper is identified by
     * its year, but a model test has no year - two model tests for the same unit
     * and shift would therefore collide. The existing model tests already solve
     * this with a `paper_set` (model-test-01, model-test-02), so a generated paper
     * without a year gets its own set identifier instead of overwriting or being
     * rejected.
     */
    const paperSet = config.scope.paper_set ?? (config.scope.exam_year_label ? null : derivePaperSet(generatedAt));

    const paperRow: AnyObject = {
      id: paperId,
      title: config.title,
      title_en: config.title_en,
      // A unit paper spans subjects, so the paper-level subject stays empty; the
      // per-question subject lives on the questions themselves.
      subject_id: null,
      category: config.category,
      track: config.track,
      exam_type: config.exam_type ?? 'practice',
      duration_min: config.duration_min,
      start_time: config.start_time,
      end_time: config.end_time,
      result_publish_time: config.result_publish_time,
      instructions: config.instructions,
      instructions_en: config.instructions_en,
      total_marks: totals.total_marks,
      pass_mark: Math.min(config.pass_mark, totals.total_marks),
      default_negative_marks: config.default_negative_marks,
      show_leaderboard: config.show_leaderboard,
      is_premium: config.is_premium,
      is_published: false,
      admission_unit_id: scope.admission_unit_id,
      shift: config.scope.shift,
      exam_year_label: config.scope.exam_year_label,
      exam_session: config.scope.exam_session,
      paper_set: paperSet,
      meta_data: {
        exam_mode: config.exam_mode,
        ...(config.scope.exam_session ? { admission_session: config.scope.exam_session } : {}),
      },
      generation_meta: buildGenerationMeta(
        { ...config, scope: { ...config.scope, paper_set: paperSet } },
        { adminId, generatedAt }
      ),
    };

    const { data: created, error: paperError } = await supabase
      .from('exam_papers')
      .insert([paperRow])
      .select()
      .single();

    if (paperError) {
      // 23505 on the sitting index means an identical sitting already exists;
      // say so instead of leaking the constraint name.
      if (String(paperError.code ?? '') === '23505') {
        throw new ExamAuthoringError(
          'A paper already exists for this university, unit, shift and year. Change the shift, the year, or the paper set.',
          409,
          'EXAM_SITTING_EXISTS'
        );
      }

      throw new Error(paperError.message);
    }

    const { error: linkError } = await supabase.from('exam_paper_questions').insert(
      questionIds.map((questionId, index) => ({
        exam_id: paperId,
        question_id: questionId,
        sequence: index + 1,
        marks: config.marks_per_question,
        negative_marks: config.default_negative_marks,
      }))
    );

    if (linkError) {
      const { error: cleanupError } = await supabase.from('exam_papers').delete().eq('id', paperId);

      logger.error('[exam-generation] question links failed, paper rolled back', {
        paperId,
        adminId,
        message: linkError.message,
        cleanupError: cleanupError?.message ?? null,
      });

      throw new ExamAuthoringError(
        'The generated questions could not be saved, so the exam was not created.',
        500,
        'GENERATION_SAVE_FAILED'
      );
    }

    if (config.is_published) {
      const { error: publishError } = await supabase
        .from('exam_papers')
        .update({ is_published: true })
        .eq('id', paperId);

      if (publishError) {
        logger.error('[exam-generation] generated exam saved as draft; publish failed', {
          paperId,
          adminId,
          message: publishError.message,
        });

        throw new ExamAuthoringError(
          'The exam was generated and saved as a draft because publishing failed. Publish it again from the exam list.',
          500,
          'GENERATION_PUBLISH_FAILED'
        );
      }
    }

    // The generated paper was published directly above (it did not go through
    // the admin publish toggle), so the public static cache has to be written
    // here or the app never sees the file. Best-effort by design: a Worker
    // outage must not undo an exam that was created successfully.
    if (config.is_published) {
      await publishPaperToContentCache(paperId);
    }

    logger.info('[exam-generation] exam generated', {
      paperId,
      adminId,
      unitId: scope.admission_unit_id,
      shift: config.scope.shift,
      examYearLabel: config.scope.exam_year_label,
      questionCount: questionIds.length,
      published: config.is_published,
    });

    await cache.deleteEntry('admission-unit', String(scope.admission_unit_id));

    return {
      ...(created ?? paperRow),
      is_published: config.is_published,
      question_count: questionIds.length,
      generation_meta: paperRow.generation_meta,
    };
  }

  /**
   * What a saved paper can be regenerated from.
   *
   * The panel needs the stored distribution and the subject of every current
   * question before it can offer "regenerate these subjects", so this is one read
   * rather than a guess from the list row.
   */
  static async getGenerationState(examId: string): Promise<AnyObject> {
    const { data: paper, error } = await supabase
      .from('exam_papers')
      .select('id, admission_unit_id, shift, exam_year_label, generation_meta, is_published')
      .eq('id', examId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!paper) throw new ExamAuthoringError('Exam not found', 404, 'EXAM_NOT_FOUND');

    const meta = ((paper as AnyObject).generation_meta ?? {}) as AnyObject;
    const distribution = Array.isArray(meta.distribution)
      ? (meta.distribution as ExamGenerationDistributionItem[]).filter(
          (item) => typeof item?.subject_id === 'string' && Number(item?.question_count) > 0
        )
      : [];

    const { data: links, error: linkError } = await supabase
      .from('exam_paper_questions')
      .select('question_id')
      .eq('exam_id', examId);

    if (linkError) throw new Error(linkError.message);

    const ids = ((links ?? []) as AnyObject[]).map((row) => String(row.question_id));

    const { data: questionRows, error: questionError } = await supabase
      .from('questions')
      .select('id, subject_id')
      .in('id', ids.length > 0 ? ids : ['00000000-0000-0000-0000-000000000000']);

    if (questionError) throw new Error(questionError.message);

    const currentBySubject = new Map<string, number>();

    for (const row of (questionRows ?? []) as AnyObject[]) {
      const subject = String(row.subject_id ?? '');
      if (!subject) continue;
      currentBySubject.set(subject, (currentBySubject.get(subject) ?? 0) + 1);
    }

    const subjectIds = [
      ...new Set([...distribution.map((item) => item.subject_id), ...currentBySubject.keys()]),
    ];

    const labels = await this.subjectLabels(subjectIds);

    const subjects = subjectIds.map((subjectId) => ({
      subject_id: subjectId,
      subject_name_bn: labels.get(subjectId)?.bn ?? null,
      subject_name_en: labels.get(subjectId)?.en ?? null,
      current_count: currentBySubject.get(subjectId) ?? 0,
      requested_count:
        distribution.find((item) => item.subject_id === subjectId)?.question_count ?? 0,
    }));

    const admissionUnitId = (paper as AnyObject).admission_unit_id ?? null;
    const regenerable = Boolean(admissionUnitId) && distribution.length > 0;

    return {
      exam_id: String((paper as AnyObject).id),
      is_published: (paper as AnyObject).is_published === true,
      admission_unit_id: admissionUnitId,
      shift: (paper as AnyObject).shift ?? null,
      exam_year_label: (paper as AnyObject).exam_year_label ?? null,
      distribution,
      subjects,
      question_count: ids.length,
      regenerable,
      reason: regenerable
        ? null
        : admissionUnitId
          ? 'This exam has no stored generation distribution, so subjects cannot be redrawn. Build a replacement in the generator.'
          : 'This exam is not linked to an admission unit, so it cannot be regenerated.',
    };
  }

  /**
   * Replaces the questions of an existing paper for the given subjects.
   *
   * Used by "regenerate" on a saved paper. The current question set is read
   * first, the replacement is drawn, and the links are swapped. If the swap
   * fails the original links are restored, so a paper never ends up empty.
   */
  static async regenerateExamQuestions(params: {
    examId: string;
    subjectIds: string[];
    adminId: string | null;
  }): Promise<{ exam_id: string; question_count: number; replaced_subjects: string[] }> {
    const { examId, subjectIds, adminId } = params;

    const { data: paper, error } = await supabase
      .from('exam_papers')
      .select('id, admission_unit_id, shift, exam_year_label, generation_meta, category')
      .eq('id', examId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!paper) throw new ExamAuthoringError('Exam not found', 404, 'EXAM_NOT_FOUND');

    if (!paper.admission_unit_id) {
      throw new ExamAuthoringError(
        'Only exams linked to an admission unit can be regenerated',
        400,
        'NOT_AN_ADMISSION_EXAM'
      );
    }

    const meta = (paper.generation_meta ?? {}) as AnyObject;
    const distribution = Array.isArray(meta.distribution)
      ? (meta.distribution as ExamGenerationDistributionItem[]).filter(
          (item) => typeof item?.subject_id === 'string' && Number(item?.question_count) > 0
        )
      : [];

    if (distribution.length === 0) {
      throw new ExamAuthoringError(
        'This exam has no stored generation distribution to regenerate from. Use the generator to build a replacement.',
        400,
        'NO_GENERATION_CONFIG'
      );
    }

    const { data: links, error: linkError } = await supabase
      .from('exam_paper_questions')
      .select('id, question_id, sequence, marks, negative_marks')
      .eq('exam_id', examId)
      .order('sequence', { ascending: true });

    if (linkError) throw new Error(linkError.message);

    const current = (links ?? []) as AnyObject[];
    const currentIds = current.map((row) => String(row.question_id));

    const { data: questionRows, error: questionError } = await supabase
      .from('questions')
      .select('id, subject_id')
      .in('id', currentIds.length > 0 ? currentIds : ['00000000-0000-0000-0000-000000000000']);

    if (questionError) throw new Error(questionError.message);

    const subjectByQuestion = new Map(
      ((questionRows ?? []) as AnyObject[]).map((row) => [String(row.id), String(row.subject_id ?? '')])
    );

    const kept = currentIds.filter((id) => !subjectIds.includes(subjectByQuestion.get(id) ?? ''));
    const dropped = currentIds.filter((id) => subjectIds.includes(subjectByQuestion.get(id) ?? ''));

    const config = {
      scope: {
        admission_unit_id: String(paper.admission_unit_id),
        admission_university_id: null,
        shift: (paper.shift ?? null) as any,
        exam_year_label: paper.exam_year_label ?? null,
        exam_session: null,
        paper_set: null,
      },
      distribution,
      marks_per_question: Number(meta.marks_per_question ?? 1) || 1,
    } as ExamGenerationConfig;

    const { data: drawn, error: drawError } = await supabase.rpc('admin_pick_exam_questions', {
      p_admission_unit_id: config.scope.admission_unit_id,
      p_shift: config.scope.shift,
      p_exam_year_label: config.scope.exam_year_label,
      p_distribution: distributionToRpcObject(distribution.filter((item) => subjectIds.includes(item.subject_id))),
      p_exclude: [...kept, ...dropped],
    });

    if (drawError) throw new Error(drawError.message);

    const replacement = ((drawn ?? []) as AnyObject[]).map((row) => String(row.question_id));
    const requestedForSubjects = distribution
      .filter((item) => subjectIds.includes(item.subject_id))
      .reduce((sum, item) => sum + item.question_count, 0);

    if (replacement.length !== requestedForSubjects) {
      throw new ExamAuthoringError(
        `Only ${replacement.length} of ${requestedForSubjects} replacement questions could be drawn. The pool for these subjects is too small.`,
        400,
        'INSUFFICIENT_QUESTIONS',
        { drawn: replacement.length, requested: requestedForSubjects }
      );
    }

    const nextIds = [...kept, ...replacement];
    const flagged = new Set(replacement);

    assertNoDuplicateQuestions(nextIds);

    // Kept rows keep their marks; new rows take the paper's per-question marks.
    const defaultMarks = Number(meta.marks_per_question ?? 1) || 1;
    const sequenceRows = nextIds.map((questionId, index) => {
      const existing = current.find((row) => String(row.question_id) === questionId);

      return {
        exam_id: examId,
        question_id: questionId,
        sequence: index + 1,
        marks: existing ? Number(existing.marks ?? defaultMarks) : defaultMarks,
        negative_marks: existing ? existing.negative_marks ?? null : null,
      };
    });

    const { error: deleteError } = await supabase
      .from('exam_paper_questions')
      .delete()
      .eq('exam_id', examId);

    if (deleteError) throw new Error(deleteError.message);

    const { error: insertError } = await supabase.from('exam_paper_questions').insert(sequenceRows);

    if (insertError) {
      const { error: restoreError } = await supabase.from('exam_paper_questions').insert(current);

      logger.error('[exam-generation] regenerate failed, links restored', {
        examId,
        adminId,
        message: insertError.message,
        flagged: flagged.size,
        restoreError: restoreError?.message ?? null,
      });

      throw new ExamAuthoringError(
        'The replacement questions could not be saved. The exam was left as it was.',
        500,
        'GENERATION_SAVE_FAILED'
      );
    }

    logger.info('[exam-generation] exam questions regenerated', {
      examId,
      adminId,
      subjects: subjectIds,
      removed: dropped.length,
      added: replacement.length,
    });

    await cache.deleteEntry('admission-unit', String(paper.admission_unit_id));

    return {
      exam_id: examId,
      question_count: nextIds.length,
      replaced_subjects: subjectIds,
    };
  }

  /** Analytics passthrough. Counted in the database, never in the browser. */
  static async analytics(minQuestions: number): Promise<AnyObject> {
    const { data, error } = await supabase.rpc('admin_question_bank_analytics', {
      p_min_questions: minQuestions,
    });

    if (error) throw new Error(error.message);

    return (data ?? {}) as AnyObject;
  }

  /**
   * Admission units with their shifts and years, for the cascading filters and
   * the generator's unit picker. One query, no N+1.
   */
  static async scopeCatalog(): Promise<AnyObject[]> {
    const { data, error } = await supabase.rpc('admin_admission_scope_catalog');

    if (error) throw new Error(error.message);

    return (data ?? []) as AnyObject[];
  }
}
