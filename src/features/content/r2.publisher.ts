import { supabase } from '../../config/supabase';
import logger from '../../lib/utils/logger';
import {
  CONTENT_ADMIN_HEADER,
  readContentPublishConfig,
  type ContentPublishConfig,
} from './r2.config';
import {
  asArray,
  asNumber,
  asString,
  chunk,
  isPubliclyCacheable,
  revisionOf,
  sanitizeBody,
  sanitizeComprehension,
  sanitizeQuestionOptions,
  type AnyRecord,
  type ContentPaperMeta,
  type ContentPaperPayload,
} from './r2.payload';

/**
 * Publisher for the public static-content cache (R2 through the `porokh-content`
 * Worker).
 *
 * What goes public: a paper that is published, free and not inside a live or
 * scheduled window. Everything else is removed from the cache on the same call,
 * so an admin flipping `is_published`, `is_premium` or the exam window cannot
 * leave a stale copy readable by anyone with the URL.
 *
 * Every function here is best-effort: a Worker outage must never fail the admin
 * action that triggered the publish. Failures are logged and the next publish of
 * that paper repairs the manifest.
 */

const QUESTION_CHUNK = 100;
const MAX_PAPER_QUESTIONS = 500;

export type PublishStatus = 'published' | 'removed' | 'skipped' | 'cached-disabled' | 'failed';

export interface PublishOutcome {
  status: PublishStatus;
  paperId: string;
  revision?: string;
  reason?: string;
}

const loadLabelRows = async (
  table: 'subjects' | 'chapters' | 'topics',
  ids: string[]
): Promise<Map<string, AnyRecord>> => {
  const map = new Map<string, AnyRecord>();
  if (ids.length === 0) return map;

  const columns =
    table === 'topics'
      ? 'id, chapter_id, name_bn, name_en, slug, is_premium, sequence, total_questions'
      : table === 'chapters'
        ? 'id, subject_id, name_bn, name_en, slug, is_premium, sequence'
        : 'id, name_bn, name_en, slug, is_premium, sequence';

  for (const part of chunk(ids, QUESTION_CHUNK)) {
    const { data } = await supabase.from(table).select(columns).in('id', part);
    for (const row of (data ?? []) as AnyRecord[]) {
      const id = asString(row?.id);
      if (id) map.set(id, row);
    }
  }

  return map;
};

const focus = (row: AnyRecord | undefined): AnyRecord | null => {
  if (!row) return null;
  const picked: AnyRecord = {};
  for (const key of Object.keys(row)) {
    if (row[key] !== null && row[key] !== undefined) picked[key] = row[key];
  }
  return picked;
};

/**
 * Builds the public payload for one paper, or `null` when the paper is missing,
 * ineligible, or has no published questions left.
 */
export const buildContentPaper = async (
  paperId: string,
  nowMs: number = Date.now()
): Promise<{ payload: ContentPaperPayload; meta: ContentPaperMeta } | null> => {
  const { data: paperRow, error: paperError } = await supabase
    .from('exam_papers')
    .select(
      'id, title, title_en, subject_id, category, track, is_premium, is_published, total_marks, pass_mark, duration_min, default_negative_marks, start_time, end_time, instructions, instructions_en, admission_unit_id, exam_year_label, exam_session, shift, paper_set, updated_at'
    )
    .eq('id', paperId)
    .maybeSingle();

  if (paperError) throw new Error(paperError.message);
  const paper = paperRow as AnyRecord | null;

  if (!paper || !isPubliclyCacheable(paper, nowMs)) return null;

  const { data: linkRows, error: linkError } = await supabase
    .from('exam_paper_questions')
    .select('question_id, sequence, marks, negative_marks')
    .eq('exam_id', paperId)
    .order('sequence', { ascending: true })
    .limit(MAX_PAPER_QUESTIONS);

  if (linkError) throw new Error(linkError.message);

  const links = ((linkRows ?? []) as AnyRecord[]).filter((row) =>
    Boolean(asString(row?.question_id))
  );
  if (links.length === 0) return null;

  const questionIds = links.map((row) => String(row.question_id));
  const questionById = new Map<string, AnyRecord>();

  for (const part of chunk(questionIds, QUESTION_CHUNK)) {
    const { data, error } = await supabase
      .from('questions')
      .select(
        'id, type, difficulty_level, source_type, tags, exam_references, subject_id, chapter_id, topic_id, total_attempts, correct_attempts, created_at, body, options, explanation, comprehension_id, comprehension:comprehensions!questions_comprehension_id_fkey(id, body, media_id, media_library!comprehensions_media_id_fkey(file_url))'
      )
      .in('id', part)
      .eq('status', 'published')
      .eq('is_active', true)
      .is('deleted_at', null);

    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as AnyRecord[]) {
      const id = asString(row?.id);
      if (id) questionById.set(id, row);
    }
  }

  const collect = (field: string): string[] =>
    Array.from(
      new Set(
        Array.from(questionById.values())
          .map((row) => asString(row[field]))
          .filter((value): value is string => Boolean(value))
      )
    );

  const [subjects, chapters, topics] = await Promise.all([
    loadLabelRows('subjects', collect('subject_id')),
    loadLabelRows('chapters', collect('chapter_id')),
    loadLabelRows('topics', collect('topic_id')),
  ]);

  const unit = asString(paper.admission_unit_id);
  let admissionUnit: AnyRecord | null = null;
  let institution: AnyRecord | null = null;

  if (unit) {
    const { data: unitRow } = await supabase
      .from('admission_units')
      .select('id, name_bn, name_en, code, institution_id')
      .eq('id', unit)
      .maybeSingle();

    if (unitRow) {
      const row = unitRow as AnyRecord;
      admissionUnit = { id: row.id, name_bn: row.name_bn, code: row.code };
      const institutionId = asString(row.institution_id);
      if (institutionId) {
        const { data: institutionRow } = await supabase
          .from('institutions')
          .select('id, name_bn, name_en, short_name')
          .eq('id', institutionId)
          .maybeSingle();
        if (institutionRow) institution = institutionRow as AnyRecord;
      }
    }
  }

  const questions: AnyRecord[] = [];
  const answers: ContentPaperPayload['answers'] = [];

  for (const link of links) {
    const questionId = String(link.question_id);
    const question = questionById.get(questionId);
    if (!question) continue;

    const subject = subjects.get(asString(question.subject_id) ?? '');
    const chapter = chapters.get(asString(question.chapter_id) ?? '');
    const topic = topics.get(asString(question.topic_id) ?? '');

    // Premium is inherited from the taxonomy, so a premium chapter inside a free
    // paper stays private.
    if (
      subject?.is_premium === true ||
      chapter?.is_premium === true ||
      topic?.is_premium === true
    ) {
      continue;
    }

    const { options, correctOptionIds } = sanitizeQuestionOptions(question.options);

    questions.push({
      id: questionId,
      type: question.type ?? 'MCQ',
      difficulty_level: question.difficulty_level ?? null,
      source_type: question.source_type ?? null,
      tags: asArray(question.tags),
      exam_references: asArray(question.exam_references),
      subject_id: asString(question.subject_id),
      chapter_id: asString(question.chapter_id),
      topic_id: asString(question.topic_id),
      total_attempts: asNumber(question.total_attempts) ?? 0,
      correct_attempts: asNumber(question.correct_attempts) ?? 0,
      created_at: asString(question.created_at),
      body: sanitizeBody(question.body),
      options,
      explanation: question.explanation ?? null,
      // The shared passage a question belongs to. Premium questions never
      // reach this point (they are dropped above), so a stimulus cannot carry
      // a passage out of a locked paper.
      comprehension_id: asString(question.comprehension_id),
      comprehension: sanitizeComprehension(question.comprehension),
      subjects: focus(subject),
      chapters: focus(chapter),
      topics: focus(topic),
      levels: ['admission'],
      tracks: asString(paper.track) ? [asString(paper.track)] : [],
      exam_year: asString(paper.exam_year_label),
      institution,
      admission_unit: admissionUnit,
      sequence: asNumber(link.sequence),
      marks: asNumber(link.marks),
      negative_marks: asNumber(link.negative_marks),
    });

    answers.push({ id: questionId, correct_option_ids: correctOptionIds });
  }

  if (questions.length === 0) return null;

  const payload: ContentPaperPayload = {
    schemaVersion: 1,
    generatedAt: new Date(nowMs).toISOString(),
    paper: {
      id: String(paper.id),
      title: asString(paper.title),
      titleEn: asString(paper.title_en),
      examYearLabel: asString(paper.exam_year_label),
      examSession: asString(paper.exam_session),
      shift: asString(paper.shift),
      paperSet: asString(paper.paper_set),
      durationMin: asNumber(paper.duration_min),
      totalMarks: asNumber(paper.total_marks),
      passMark: asNumber(paper.pass_mark),
      negativeMarks: asNumber(paper.default_negative_marks),
      subjectId: asString(paper.subject_id),
      track: asString(paper.track),
      category: asString(paper.category),
      admissionUnitId: unit,
      instructions: asString(paper.instructions),
      instructionsEn: asString(paper.instructions_en),
      questionCount: questions.length,
    },
    questions,
    answers,
  };

  const meta: ContentPaperMeta = {
    title: payload.paper.title,
    titleEn: payload.paper.titleEn,
    subjectId: payload.paper.subjectId,
    admissionUnitId: payload.paper.admissionUnitId,
    examYearLabel: payload.paper.examYearLabel,
    examSession: payload.paper.examSession,
    questionCount: questions.length,
    durationMin: payload.paper.durationMin,
    totalMarks: payload.paper.totalMarks,
    negativeMarks: payload.paper.negativeMarks,
    updatedAt: asString(paper.updated_at),
  };

  return { payload, meta };
};

const adminHeaders = (config: ContentPublishConfig, withJson = false): Record<string, string> => ({
  [CONTENT_ADMIN_HEADER]: config.pass,
  ...(withJson ? { 'content-type': 'application/json' } : {}),
});

const request = async (
  config: ContentPublishConfig,
  path: string,
  init: { method: string; body?: unknown }
): Promise<{ ok: boolean; status: number; body: AnyRecord | null }> => {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: init.method,
    headers: adminHeaders(config, init.body !== undefined),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

  let body: AnyRecord | null = null;
  try {
    body = (await response.json()) as AnyRecord;
  } catch {
    body = null;
  }

  return { ok: response.ok, status: response.status, body };
};

/**
 * One manifest write at a time.
 *
 * The Worker keeps the manifest as a single object: two publishes that both
 * read it and write it back would lose one of the two entries. The admin
 * hooks, the manual full sync and the queue drain all end up here, so the
 * queue is the lock — the drain holds it for its whole batch.
 */
let publishChain: Promise<unknown> = Promise.resolve();

const withPublishLock = async <T>(work: () => Promise<T>): Promise<T> => {
  const run = publishChain.then(work, work);
  publishChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

/** Removes a paper from the public cache (unpublish, premium, delete). */
const removePaperUnlocked = async (
  paperId: string,
  config: ContentPublishConfig | null
): Promise<PublishOutcome> => {
  if (!config) return { status: 'cached-disabled', paperId };

  try {
    const result = await request(config, `/v1/admin/paper/${encodeURIComponent(paperId)}`, {
      method: 'DELETE',
    });
    if (!result.ok) {
      logger.warn('content-cache removal failed', { paperId, status: result.status });
      return { status: 'failed', paperId, reason: `http_${result.status}` };
    }
    return { status: 'removed', paperId };
  } catch (error) {
    logger.warn('content-cache removal threw', {
      paperId,
      message: error instanceof Error ? error.message : String(error),
    });
    return { status: 'failed', paperId, reason: 'network' };
  }
};

export const removePaperFromContentCache = (
  paperId: string,
  config: ContentPublishConfig | null = readContentPublishConfig()
): Promise<PublishOutcome> => withPublishLock(() => removePaperUnlocked(paperId, config));

/**
 * Publishes (or removes) one paper. Safe to call on every admin mutation: it
 * decides from the current database state what the public cache should hold.
 */
const publishPaperUnlocked = async (
  paperId: string,
  config: ContentPublishConfig | null
): Promise<PublishOutcome> => {
  if (!config) return { status: 'cached-disabled', paperId };

  let built: Awaited<ReturnType<typeof buildContentPaper>>;
  try {
    built = await buildContentPaper(paperId);
  } catch (error) {
    logger.warn('content-cache build failed', {
      paperId,
      message: error instanceof Error ? error.message : String(error),
    });
    return { status: 'failed', paperId, reason: 'build' };
  }

  if (!built) {
    // Not eligible any more (draft, premium, live window, or emptied): the
    // stale copy has to go, or it stays readable by URL forever.
    return removePaperUnlocked(paperId, config);
  }

  const revision = revisionOf({ ...built.payload, generatedAt: undefined });
  try {
    const result = await request(config, '/v1/admin/paper', {
      method: 'PUT',
      body: { paperId, revision, meta: built.meta, payload: { ...built.payload, revision } },
    });

    if (!result.ok) {
      logger.warn('content-cache publish failed', { paperId, status: result.status });
      return { status: 'failed', paperId, revision, reason: `http_${result.status}` };
    }

    return { status: 'published', paperId, revision };
  } catch (error) {
    logger.warn('content-cache publish threw', {
      paperId,
      message: error instanceof Error ? error.message : String(error),
    });
    return { status: 'failed', paperId, reason: 'network' };
  }
};

/**
 * Re-publishes every paper that contains one of these questions.
 *
 * Editing a question changes the payload of the papers it belongs to, and those
 * copies are versioned by content hash — without this the old revision would
 * stay the one the manifest points at.
 */
export const publishPaperToContentCache = (
  paperId: string,
  config: ContentPublishConfig | null = readContentPublishConfig()
): Promise<PublishOutcome> => withPublishLock(() => publishPaperUnlocked(paperId, config));

/**
 * Publishes a batch of papers, one after another, under a single lock.
 *
 * The queue drain owns the manifest for the whole batch: interleaving it with
 * another publish is exactly the lost-update this lock exists to prevent.
 */
export const publishPapersInBatch = async (
  paperIds: string[],
  config: ContentPublishConfig | null = readContentPublishConfig()
): Promise<Array<{ paperId: string; outcome: PublishOutcome }>> =>
  withPublishLock(async () => {
    const results: Array<{ paperId: string; outcome: PublishOutcome }> = [];
    for (const paperId of paperIds) {
      results.push({ paperId, outcome: await publishPaperUnlocked(paperId, config) });
    }
    return results;
  });

export const republishPapersForQuestions = async (
  questionIds: string[],
  config: ContentPublishConfig | null = readContentPublishConfig()
): Promise<number> => {
  if (!config || questionIds.length === 0) return 0;

  const paperIds = new Set<string>();

  for (const part of chunk(questionIds, QUESTION_CHUNK)) {
    const { data } = await supabase
      .from('exam_paper_questions')
      .select('exam_id, question_id')
      .in('question_id', part);

    for (const row of (data ?? []) as AnyRecord[]) {
      const examId = asString(row?.exam_id);
      if (examId) paperIds.add(examId);
    }
  }

  if (paperIds.size > 0) {
    await publishPapersInBatch(Array.from(paperIds), config);
  }

  return paperIds.size;
};

/**
 * Full reconciliation: publishes every eligible paper and prunes anything that
 * is no longer eligible. Returns a compact report for the admin response.
 */
export const syncContentCache = async (
  paperIds?: string[],
  config: ContentPublishConfig | null = readContentPublishConfig()
): Promise<{
  enabled: boolean;
  published: number;
  removed: number;
  failed: number;
  skipped: number;
}> => {
  if (!config) {
    return { enabled: false, published: 0, removed: 0, failed: 0, skipped: 0 };
  }

  let ids = paperIds;

  if (!ids) {
    const { data, error } = await supabase
      .from('exam_papers')
      .select('id')
      .eq('is_published', true)
      .limit(2000);

    if (error) throw new Error(error.message);
    ids = ((data ?? []) as AnyRecord[]).map((row) => String(row.id));
  }

  const report = { enabled: true, published: 0, removed: 0, failed: 0, skipped: 0 };

  // One lock for the whole resync: it writes the manifest for every paper, and
  // a queue drain landing in the middle of it would lose one of the two.
  const results = await publishPapersInBatch(ids, config);

  for (const { outcome } of results) {
    if (outcome.status === 'published') report.published += 1;
    else if (outcome.status === 'removed') report.removed += 1;
    else if (outcome.status === 'failed') report.failed += 1;
    else report.skipped += 1;
  }

  if (!paperIds) {
    try {
      await request(config, '/v1/admin/prune', { method: 'POST', body: { keep: ids } });
    } catch (error) {
      logger.warn('content-cache prune threw', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return report;
};
