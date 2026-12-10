import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import { ExamGenerationService } from './exam.generation.service';
import { ExamTemplateService, parseTemplateInput } from './exam.templates.service';
import { cache } from '../../lib/cache/cache';
import { parseGenerationConfig } from './exam.generation';

const adminId = (req: Request): string | null => {
  const id = (req as Request & { user?: { id?: unknown } }).user?.id;

  return typeof id === 'string' && id ? id : null;
};

const readString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** Question bank analytics for the dashboard. Counted in the database. */
export const getQuestionBankAnalytics = catchAsync(async (req: Request, res: Response) => {
  const requested = Number(req.query.min_questions);
  const minQuestions = Number.isFinite(requested) && requested > 0 ? Math.min(Math.round(requested), 100000) : 50;

  const result = await cache.readThrough(
    'qbank',
    `analytics:${minQuestions}`,
    60,
    () => ExamGenerationService.analytics(minQuestions)
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Question bank analytics fetched',
    data: result,
  });
});

/** Admission units with their shifts and years, for cascading filters. */
export const getAdmissionScopeCatalog = catchAsync(async (_req: Request, res: Response) => {
  const result = await cache.readThrough(
    'qbank',
    'scope-catalog',
    300,
    () => ExamGenerationService.scopeCatalog()
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Admission scope catalog fetched',
    data: result,
  });
});

/**
 * Eligible question counts for one unit/shift/year scope, per subject.
 * The distribution builder's "available" column reads this.
 */
export const getQuestionPool = catchAsync(async (req: Request, res: Response) => {
  const admissionUnitId = readString(req.query.admission_unit_id);

  const subjectIds = readString(req.query.subject_ids)
    ? String(req.query.subject_ids)
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    : null;

  const result = await ExamGenerationService.getPool({
    admissionUnitId: admissionUnitId as string,
    shift: readString(req.query.shift),
    examYearLabel: readString(req.query.exam_year_label) ?? readString(req.query.year),
    subjectIds,
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Question pool fetched',
    data: result,
  });
});

/** Draws a full question set for a configuration. Writes nothing. */
export const previewGeneratedExam = catchAsync(async (req: Request, res: Response) => {
  const config = parseGenerationConfig(req.body);
  const result = await ExamGenerationService.preview(config);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Exam preview generated',
    data: result,
  });
});

/**
 * Redraws only the named subjects and keeps every other selection.
 * Used by "regenerate this subject" in the preview.
 */
export const regenerateGeneratedQuestions = catchAsync(async (req: Request, res: Response) => {
  const config = parseGenerationConfig(req.body);

  const subjectIds = Array.isArray(req.body?.subject_ids)
    ? (req.body.subject_ids as unknown[]).filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
    : [];

  const keepQuestionIds = Array.isArray(req.body?.keep_question_ids)
    ? (req.body.keep_question_ids as unknown[]).filter(
        (value): value is string => typeof value === 'string' && Boolean(value.trim())
      )
    : [];

  const replacedQuestionIds = Array.isArray(req.body?.replaced_question_ids)
    ? (req.body.replaced_question_ids as unknown[]).filter(
        (value): value is string => typeof value === 'string' && Boolean(value.trim())
      )
    : [];

  const result = await ExamGenerationService.regenerate({
    config,
    subjectIds,
    keepQuestionIds,
    replacedQuestionIds,
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Questions regenerated',
    data: result,
  });
});

/** Persists a generated exam. Atomic: a failed link insert rolls the paper back. */
export const createGeneratedExam = catchAsync(async (req: Request, res: Response) => {
  const config = parseGenerationConfig(req.body);

  const questionIds = Array.isArray(req.body?.question_ids)
    ? (req.body.question_ids as unknown[]).filter(
        (value): value is string => typeof value === 'string' && Boolean(value.trim())
      )
    : null;

  const result = await ExamGenerationService.create({
    config,
    adminId: adminId(req),
    questionIds,
  });

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: 'Exam generated',
    data: result,
  });
});

/** What a saved paper can be regenerated from: scope, distribution, subjects. */
export const getExamGenerationState = catchAsync(async (req: Request, res: Response) => {
  const result = await ExamGenerationService.getGenerationState(readString(req.params.id) as string);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Exam generation state fetched',
    data: result,
  });
});

/** Replaces the questions of a saved generated paper, subject by subject. */
export const regenerateExamQuestions = catchAsync(async (req: Request, res: Response) => {
  const examId = readString(req.params.id) as string;

  const subjectIds = Array.isArray(req.body?.subject_ids)
    ? (req.body.subject_ids as unknown[]).filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
    : [];

  const result = await ExamGenerationService.regenerateExamQuestions({
    examId,
    subjectIds,
    adminId: adminId(req),
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Exam questions regenerated',
    data: result,
  });
});

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

export const listExamTemplates = catchAsync(async (_req: Request, res: Response) => {
  const result = await ExamTemplateService.list();

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: 'Templates fetched',
    data: result,
  });
});

export const getExamTemplate = catchAsync(async (req: Request, res: Response) => {
  const result = await ExamTemplateService.get(readString(req.params.id) as string);

  sendResponse(res, { statusCode: 200, success: true, message: 'Template fetched', data: result });
});

export const createExamTemplate = catchAsync(async (req: Request, res: Response) => {
  const input = parseTemplateInput(req.body);
  const result = await ExamTemplateService.create(input, adminId(req));

  sendResponse(res, { statusCode: 201, success: true, message: 'Template created', data: result });
});

export const updateExamTemplate = catchAsync(async (req: Request, res: Response) => {
  const input = parseTemplateInput(req.body);
  const result = await ExamTemplateService.update(readString(req.params.id) as string, input);

  sendResponse(res, { statusCode: 200, success: true, message: 'Template updated', data: result });
});

export const duplicateExamTemplate = catchAsync(async (req: Request, res: Response) => {
  const result = await ExamTemplateService.duplicate(readString(req.params.id) as string, adminId(req));

  sendResponse(res, { statusCode: 201, success: true, message: 'Template duplicated', data: result });
});

export const deleteExamTemplate = catchAsync(async (req: Request, res: Response) => {
  const result = await ExamTemplateService.remove(readString(req.params.id) as string);

  sendResponse(res, { statusCode: 200, success: true, message: 'Template deleted', data: result });
});
