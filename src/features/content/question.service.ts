import { supabase } from '../../config/supabase';
import { ComprehensionPayload, QuestionPayload } from './content.types';
import type { TablesInsert, TablesUpdate } from '../../types/database.type';
import { autoCreateMissingInstitutions } from './institution.service';
import { buildQuestionContentHash, decideQuestionWrite } from './question.policy';
import { resolveExamReferenceLists, withResolvedExamReferences } from './exam-references';
import { buildIdMatchClause, joinOrClauses, normalizeSearchTerm } from '../../lib/utils/search';
import { assertPreparationCategory } from './question.preparation';
import {
  attachPreparationCategories,
  resolvePreparationQuestionIds,
  setPreparationCategories,
  type PreparationCategoryAssignment,
} from './question.preparation.service';
import { summarizeQuestionTracks } from './question.level';
import { republishPapersForQuestions } from './r2.publisher';

export interface QuestionBankFilters {
  subject_id?: string;
  chapter_id?: string;
  topic_id?: string;
  difficulty?: string;
  type?: string;
  status?: string;
  search?: string;
  institution_type?: string;
  institution_id?: string;
  year?: string;
  preparation_category?: string;
  /** Internal id scope resolved from the preparation junction table. */
  question_ids?: string[];
  /** Tracks a question must carry at least one of. Empty or absent means no constraint. */
  track_ids?: string[];
  /** institutions.id. The admission scope lives on question_institution_references. */
  university_id?: string;
  /** admission_units.id. */
  admission_unit_id?: string;
  /** One of shift-1..shift-4, as stored on the reference row. */
  shift?: string;
  /** exam_year_label, e.g. "2024-25". */
  exam_year_label?: string;
  /** A data-quality issue from the allowlist (see _admin_question_issue_predicate). */
  issue?: string;
  /** newest | oldest | subject | difficulty | university */
  sort?: string;
  direction?: 'asc' | 'desc';
}

export interface QuestionBankStats {
  total: number;
  published: number;
  approved: number;
  pending: number;
  review: number;
  draft: number;
  archived: number;
  deleted: number;
  rejected: number;
  flagged: number;
  withExplanation: number;
  withoutExplanation: number;
  withMedia: number;
  withoutCorrectAnswer: number;
}

export interface QuestionBankResult {
  data: unknown[];
  pagination: any;
  stats: QuestionBankStats;
}

const hasExplanation = (q: any) => !!q.explanation;
const hasCorrectAnswer = (q: any) => !!q.options?.some((o: any) => o.is_correct);
const hasMedia = (q: any) => !!q.media_id || !!q.explanation_media_id;

// The track embed on the base list is a LEFT join (no `!inner`), so a question
// with no preparation track still reaches the list with a null embed instead of
// disappearing. Only the track *filter* needs the inner join below, because a
// filter on a left-joined embed does not constrain the parent rows.
const QUESTION_BANK_SELECT = `
  id, body, options, explanation, difficulty_level, type, status, created_at, updated_at, subject_id, chapter_id, topic_id, tags, media_id, explanation_media_id, source_type, exam_references, is_active, confidence_score, question_preparation_tracks(track_id)
`;

/**
 * Same columns plus the track join used by the level filter.
 *
 * Written out rather than concatenated: the generated Database types parse this
 * string at compile time, and a template literal narrows to `string`, which the
 * parser rejects.
 */
const QUESTION_BANK_SELECT_WITH_TRACKS = `
  id, body, options, explanation, difficulty_level, type, status, created_at, updated_at, subject_id, chapter_id, topic_id, tags, media_id, explanation_media_id, source_type, exam_references, is_active, confidence_score, question_preparation_tracks!inner(track_id)
`;

const STATUS_KEYS: Array<keyof Pick<QuestionBankStats, 'published' | 'approved' | 'pending' | 'review' | 'draft' | 'archived' | 'deleted' | 'rejected' | 'flagged'>> = [
  'published', 'approved', 'pending', 'review', 'draft', 'archived', 'deleted', 'rejected', 'flagged',
];

/**
 * Filter keys the SQL filter path understands.
 *
 * These are the same criteria the PostgREST path applies, so a scoped view and
 * an unscoped view of the same criteria return the same questions.
 */
const SCOPED_FILTER_KEYS = [
  'subject_id',
  'chapter_id',
  'topic_id',
  'difficulty',
  'type',
  'status',
  'search',
  'university_id',
  'admission_unit_id',
  'shift',
  'exam_year_label',
  'issue',
] as const;

/**
 * True when the request reads the normalised reference table.
 *
 * University, unit, shift, year and the data-quality issues all live on
 * question_institution_references, where one question can hold several rows.
 * Those filters are resolved by a SQL semi-join so a question is counted once;
 * an embedded `!inner` join would inflate both the total and the page.
 */
const usesReferenceFilters = (filters: QuestionBankFilters): boolean =>
  Boolean(
    normalizeScopedValue(filters.university_id) ||
      normalizeScopedValue(filters.admission_unit_id) ||
      normalizeScopedValue(filters.shift) ||
      normalizeScopedValue(filters.exam_year_label) ||
      normalizeScopedValue(filters.issue)
  );

const normalizeScopedValue = (value?: string): string | undefined => {
  if (typeof value !== 'string') return undefined;

  const trimmed = value.trim();

  return trimmed && trimmed !== 'all' ? trimmed : undefined;
};

const buildScopeJson = (filters: QuestionBankFilters): Record<string, string> => {
  const payload: Record<string, string> = {};

  for (const key of SCOPED_FILTER_KEYS) {
    const value = normalizeScopedValue(filters[key]);
    if (value) payload[key] = value;
  }

  return payload;
};

const toStats = (raw: unknown, total: number): QuestionBankStats => {
  const source = (raw ?? {}) as Record<string, unknown>;
  const number = (key: keyof QuestionBankStats): number => Number(source[key] ?? 0) || 0;

  return {
    total,
    published: number('published'),
    approved: number('approved'),
    pending: number('pending'),
    review: number('review'),
    draft: number('draft'),
    archived: number('archived'),
    deleted: number('deleted'),
    rejected: number('rejected'),
    flagged: number('flagged'),
    withExplanation: number('withExplanation'),
    withoutExplanation: number('withoutExplanation'),
    withMedia: number('withMedia'),
    withoutCorrectAnswer: number('withoutCorrectAnswer'),
  };
};

const applyQuestionBankFilters = <T extends any>(
  query: T,
  filters: QuestionBankFilters,
  options: { includeStatus?: boolean } = { includeStatus: true }
): T => {
  let nextQuery = query as any;

  if (filters.subject_id) nextQuery = nextQuery.eq('subject_id', filters.subject_id);
  if (filters.chapter_id) nextQuery = nextQuery.eq('chapter_id', filters.chapter_id);
  if (filters.topic_id) nextQuery = nextQuery.eq('topic_id', filters.topic_id);
  if (filters.difficulty) nextQuery = nextQuery.eq('difficulty_level', filters.difficulty);
  if (filters.type) nextQuery = nextQuery.eq('type', filters.type);

  if (filters.question_ids !== undefined) {
    nextQuery = filters.question_ids.length > 0
      ? nextQuery.in('id', filters.question_ids)
      : nextQuery.eq('id', '00000000-0000-0000-0000-000000000000');
  }

  if (options.includeStatus !== false && filters.status) {
    if (filters.status === 'active') {
      nextQuery = nextQuery.not('status', 'in', '("deleted","archived")');
    } else {
      nextQuery = nextQuery.eq('status', filters.status);
    }
  }

  if (filters.search) {
    // Escaped, length-capped input only. `questions.id` is a UUID column, so an
    // identifier search is an exact match and never an `ilike` pattern.
    const search = normalizeSearchTerm(filters.search);

    if (search) {
      nextQuery = nextQuery.or(
        joinOrClauses([
          buildIdMatchClause('id', filters.search.trim()),
          `type.ilike.%${search}%`,
          `difficulty_level.ilike.%${search}%`,
          `source_type.ilike.%${search}%`,
          `body->>text_bn.ilike.%${search}%`,
          `body->>text_en.ilike.%${search}%`,
          `body->>bn.ilike.%${search}%`,
          `body->>en.ilike.%${search}%`,
        ])
      );
    }
  }

  return nextQuery as T;
};

const getExactCount = async (filters: QuestionBankFilters, options: { includeStatus?: boolean; statusOverride?: string } = {}): Promise<number> => {
  let query = supabase.from('questions').select('id', { count: 'exact', head: true });
  query = applyQuestionBankFilters(query, { ...filters, status: options.statusOverride ?? filters.status }, { includeStatus: options.includeStatus });
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  return count || 0;
};

const buildQuestionBankStats = async (filters: QuestionBankFilters, pageData: Record<string, unknown>[], total: number): Promise<QuestionBankStats> => {
  const scopeFiltersWithoutStatus: QuestionBankFilters = { ...filters, status: undefined };

  const statusCounts = await Promise.all(
    STATUS_KEYS.map(async (status) => {
      const count = await getExactCount(scopeFiltersWithoutStatus, { includeStatus: true, statusOverride: status });
      return [status, count] as const;
    })
  );

  const statusStats = statusCounts.reduce((acc, [status, count]) => {
    acc[status] = count;
    return acc;
  }, {} as Record<(typeof STATUS_KEYS)[number], number>);

  let qualityScopeQuery = supabase.from('questions').select('id, explanation, media_id, explanation_media_id, options, type').limit(5000);
  qualityScopeQuery = applyQuestionBankFilters(qualityScopeQuery, filters);
  const { data: qualityRows, error: qualityError } = await qualityScopeQuery;

  if (qualityError) throw new Error(qualityError.message);

  const qualityData = ((qualityRows?.length ? qualityRows : pageData) || []) as Record<string, unknown>[];
  const withExplanation = qualityData.filter(hasExplanation).length;
  const withMedia = qualityData.filter(hasMedia).length;
  const withoutCorrectAnswer = qualityData.filter((question) => !hasCorrectAnswer(question)).length;

  return {
    total,
    published: statusStats.published || 0,
    approved: statusStats.approved || 0,
    pending: statusStats.pending || 0,
    review: statusStats.review || 0,
    draft: statusStats.draft || 0,
    archived: statusStats.archived || 0,
    deleted: statusStats.deleted || 0,
    rejected: statusStats.rejected || 0,
    flagged: statusStats.flagged || 0,
    withExplanation,
    withoutExplanation: Math.max(total - withExplanation, 0),
    withMedia,
    withoutCorrectAnswer,
  };
};

export const createComprehension = async (data: ComprehensionPayload) => {
  const { data: result, error } = await supabase.from('comprehensions').insert(data as TablesInsert<'comprehensions'>).select().single();
  if (error) throw new Error(error.message);
  return result;
};

export const saveSmartQuestion = async (
  questionData: QuestionPayload,
  options: { role?: string | null; userId?: string | null } = {}
) => {
  const bodyWithReferences = await withResolvedExamReferences(
    questionData as unknown as Record<string, unknown>
  );
  const preparation = assertPreparationCategory(
    (questionData as unknown as Record<string, unknown>).preparation_category
  );

  const { payload } = decideQuestionWrite({
    role: options.role,
    body: bodyWithReferences,
    mode: 'create',
  });

  const payloadToInsert: TablesInsert<'questions'> = {
    ...(payload as unknown as TablesInsert<'questions'>),
    explanation: payload.explanation as unknown as any,
    content_hash: buildQuestionContentHash(payload),
    created_by: options.userId ?? null,
  } as TablesInsert<'questions'>;

  const { data, error } = await supabase.from('questions').insert(payloadToInsert).select().single();
  if (error) {
    if (error.code === '23505') throw new Error('Duplicate question found.');
    throw new Error(error.message);
  }

  if (preparation.present) {
    await setPreparationCategories([
      { questionId: String(data.id), category: preparation.category },
    ]);
  }

  const [created] = await attachPreparationCategories([data as { id: unknown }]);
  return created;
};

export const updateQuestion = async (
  id: string,
  questionData: Partial<QuestionPayload>,
  options: { role?: string | null } = {}
) => {
  const bodyWithReferences = await withResolvedExamReferences(
    questionData as unknown as Record<string, unknown>
  );
  const preparation = assertPreparationCategory(
    (questionData as unknown as Record<string, unknown>).preparation_category
  );

  const { payload } = decideQuestionWrite({
    role: options.role,
    body: bodyWithReferences,
    mode: 'update',
  });

  const safeData: TablesUpdate<'questions'> = { ...(payload as unknown as TablesUpdate<'questions'>) };

  if (safeData.body || safeData.options || safeData.answer || safeData.type || safeData.difficulty_level) {
    const { data: existingData } = await supabase
      .from('questions')
      .select('subject_id, chapter_id, topic_id, comprehension_id, type, body, options, answer, explanation, difficulty_level, source_type, tags, exam_references, media_id, explanation_media_id')
      .eq('id', id)
      .single();

    safeData.content_hash = buildQuestionContentHash({
      ...((existingData as Record<string, unknown>) ?? {}),
      ...payload,
    });
  }

  let data: Record<string, unknown> | null = null;

  if (Object.keys(safeData).length > 0) {
    const result = await supabase.from('questions').update(safeData).eq('id', id).select().single();
    if (result.error) throw new Error(result.error.message);
    data = result.data as Record<string, unknown>;
  } else if (preparation.present) {
    const result = await supabase.from('questions').select().eq('id', id).single();
    if (result.error) throw new Error(result.error.message);
    data = result.data as Record<string, unknown>;
  } else {
    throw new Error('No editable fields provided for update');
  }

  if (preparation.present) {
    await setPreparationCategories([{ questionId: id, category: preparation.category }]);
  }

  const [updated] = await attachPreparationCategories([data as { id: unknown }]);
  // Any paper containing this question must be re-published, or the static
  // cache keeps serving the old wording. Best-effort by design.
  await republishPapersForQuestions([id]);
  return updated;
};

export const deleteQuestion = async (id: string) => {
  const { error } = await supabase.from('questions').update({ is_active: false, status: 'deleted' }).eq('id', id);
  if (error) throw new Error(error.message);
  await republishPapersForQuestions([id]);
  return true;
};

export const saveBulkQuestions = async (
  questionsData: Record<string, unknown>[],
  userId?: string,
  options: { role?: string | null } = {}
) => {
  try {
    await autoCreateMissingInstitutions(questionsData);
  } catch (error) {
    console.error('Error auto-creating institutions:', error);
  }

  const BATCH_SIZE = 500;
  const allInsertedData: unknown[] = [];
  const flatQuestionsToInsert: TablesInsert<'questions'>[] = [];
  const preparationByHash: Array<{
    contentHash: string;
    present: boolean;
    category: 'hsc' | 'admission' | 'both' | null;
  }> = [];

  // Resolve every reference list in one pass so a bulk import does not run a
  // pair of lookup queries per question. Validation happens before any
  // question insert, and unknown reference keys are carried through untouched.
  const referenceTargets: Record<string, unknown>[] = [];
  for (const item of questionsData) {
    if (item.type === 'Comprehension' && Array.isArray(item.questions)) {
      for (const question of item.questions as Record<string, unknown>[]) {
        if (Object.prototype.hasOwnProperty.call(question, 'exam_references')) {
          referenceTargets.push(question);
        }
      }
    } else if (Object.prototype.hasOwnProperty.call(item, 'exam_references')) {
      referenceTargets.push(item as Record<string, unknown>);
    }
  }

  if (referenceTargets.length > 0) {
    const resolvedLists = await resolveExamReferenceLists(
      referenceTargets.map((target) => target.exam_references)
    );
    referenceTargets.forEach((target, index) => {
      target.exam_references = resolvedLists[index];
    });
  }

  for (const item of questionsData) {
    if (item.type === 'Comprehension') {
      const passageBody = typeof item.passage === 'object' ? JSON.stringify(item.passage) : (item.passage as string);
      const comprehensionPayload: TablesInsert<'comprehensions'> = { body: passageBody };
      const { data: compResult, error: compError } = await supabase.from('comprehensions').insert(comprehensionPayload).select('id').single();

      if (compError) throw new Error(compError.message);

      if (Array.isArray(item.questions)) {
        for (const question of item.questions as Record<string, unknown>[]) {
          const preparation = assertPreparationCategory(question.preparation_category);
          const { payload } = decideQuestionWrite({
            role: options.role,
            body: question,
            mode: 'create',
          });

          const scoped: Record<string, unknown> = {
            ...payload,
            subject_id: (question.subject_id as string) || (item.subject_id as string),
            chapter_id: (question.chapter_id as string) || (item.chapter_id as string),
            topic_id: (question.topic_id as string) || (item.topic_id as string),
            comprehension_id: compResult.id,
          };
          const contentHash = buildQuestionContentHash(scoped);
          preparationByHash.push({
            contentHash,
            present: preparation.present,
            category: preparation.category,
          });

          flatQuestionsToInsert.push({
            ...(scoped as unknown as TablesInsert<'questions'>),
            explanation: scoped.explanation as unknown as any,
            is_embedding_stale: true,
            created_by: userId,
            // Same canonicalisation as the single-question path, computed after
            // the comprehension/scope fields are resolved.
            content_hash: contentHash,
          });
        }
      }
    } else {
      const preparation = assertPreparationCategory(item.preparation_category);
      const { payload } = decideQuestionWrite({
        role: options.role,
        body: item,
        mode: 'create',
      });

      const contentHash = buildQuestionContentHash(payload);
      preparationByHash.push({
        contentHash,
        present: preparation.present,
        category: preparation.category,
      });

      flatQuestionsToInsert.push({
        ...(payload as unknown as TablesInsert<'questions'>),
        explanation: payload.explanation as unknown as any,
        is_embedding_stale: true,
        created_by: userId,
        content_hash: contentHash,
      });
    }
  }

  for (let index = 0; index < flatQuestionsToInsert.length; index += BATCH_SIZE) {
    const chunk = flatQuestionsToInsert.slice(index, index + BATCH_SIZE);
    const { data, error } = await supabase.from('questions').upsert(chunk, { onConflict: 'subject_id, content_hash', ignoreDuplicates: true }).select();
    if (error) throw new Error(error.message);
    if (data) allInsertedData.push(...data);
  }

  const idByHash = new Map<string, string>();
  for (const row of allInsertedData as Array<Record<string, unknown>>) {
    if (typeof row.id === 'string' && typeof row.content_hash === 'string') {
      idByHash.set(row.content_hash, row.id);
    }
  }

  const assignments: PreparationCategoryAssignment[] = [];
  for (const entry of preparationByHash) {
    if (!entry.present) continue;
    const questionId = idByHash.get(entry.contentHash);
    if (questionId) assignments.push({ questionId, category: entry.category });
  }
  await setPreparationCategories(assignments);

  return attachPreparationCategories(
    allInsertedData as Array<Record<string, unknown> & { id: unknown }>
  );
};

/**
 * Question bank page for a request that filters on the reference table.
 *
 * One RPC call returns the page of ids and the exact total, a second returns the
 * status/quality counters for the same scope, and the rows are then read through
 * the normal select so the response contract is unchanged. Nothing is fetched by
 * the browser beyond the page it is looking at.
 */
const getReferenceFilteredQuestions = async (
  filters: QuestionBankFilters,
  page: number,
  limit: number
): Promise<QuestionBankResult> => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
  const filterJson = buildScopeJson(filters);
  const sort = (filters.sort ?? 'newest').trim().toLowerCase();
  const direction = filters.direction === 'asc' ? 'asc' : 'desc';

  const [pageResult, statsResult] = await Promise.all([
    supabase.rpc('admin_question_bank_filter_page', {
      p_filter: filterJson,
      p_page: safePage,
      p_limit: safeLimit,
      p_sort: sort,
      p_direction: direction,
    }),
    supabase.rpc('admin_question_bank_filter_stats', { p_filter: filterJson }),
  ]);

  if (pageResult.error) throw new Error(pageResult.error.message);
  if (statsResult.error) throw new Error(statsResult.error.message);

  const pageRows = (pageResult.data ?? []) as Array<{ question_id: string; total_count: number }>;
  const ids = pageRows.map((row) => String(row.question_id));
  const total = Number(pageRows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  const pagination = {
    page: safePage,
    limit: safeLimit,
    total,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPreviousPage: safePage > 1,
  };

  if (ids.length === 0) {
    return { data: [], pagination, stats: toStats(statsResult.data, total) };
  }

  const { data, error } = await supabase.from('questions').select(QUESTION_BANK_SELECT).in('id', ids);

  if (error) throw new Error(error.message);

  // The RPC decides the order; `in()` does not preserve it, so the rows are put
  // back into the page order the SQL produced.
  const order = new Map(ids.map((id, index) => [id, index]));
  const rows = ((data ?? []) as Array<Record<string, unknown> & { id: unknown }>)
    .slice()
    .sort((left, right) => (order.get(String(left.id)) ?? 0) - (order.get(String(right.id)) ?? 0));

  const withLevels = rows.map((row) => {
    const { question_preparation_tracks, ...question } = row as typeof row & {
      question_preparation_tracks?: unknown;
    };

    return { ...question, ...summarizeQuestionTracks(question_preparation_tracks) };
  });

  const withPreparation = await attachPreparationCategories(withLevels);

  return {
    data: withPreparation,
    pagination,
    stats: toStats(statsResult.data, total),
  };
};

export const getFilteredQuestions = async (filters: QuestionBankFilters, page: number = 1, limit: number = 20): Promise<QuestionBankResult> => {
  if (usesReferenceFilters(filters)) {
    return getReferenceFilteredQuestions(filters, page, limit);
  }

  const requestedPreparation = filters.preparation_category;
  const preparation =
    requestedPreparation && requestedPreparation !== 'all'
      ? assertPreparationCategory(requestedPreparation)
      : { present: false, category: null };

  const preparationIds = preparation.present
    ? await resolvePreparationQuestionIds(preparation.category)
    : null;

  if (preparationIds !== null) {
    filters = { ...filters, question_ids: preparationIds };
  }

  // A track filter has to be an embedded join: resolving 3400+ question ids and
  // sending them as an `in` list would overflow the request URL.
  const trackIds = (filters.track_ids ?? []).filter(Boolean);
  const needsTrackJoin = trackIds.length > 0;

  // `query` is untyped on purpose. The generated Database type has no
  // questions -> question_preparation_tracks relationship, so the type parser
  // rejects the joined column list even though PostgREST accepts it. Typing the
  // builder as any here keeps the filter server-side; the rows it returns are
  // still validated by the mapper further down.
  let query: any = supabase
    .from('questions')
    .select(needsTrackJoin ? QUESTION_BANK_SELECT_WITH_TRACKS : QUESTION_BANK_SELECT, {
      count: 'exact',
    });

  if (needsTrackJoin) {
    query =
      trackIds.length === 1
        ? query.eq('question_preparation_tracks.track_id', trackIds[0])
        : query.in('question_preparation_tracks.track_id', trackIds);
  }

  // 🚀 1. Institution Dynamic Resolving & JSONB Filtering
  if (filters.institution_id && filters.institution_id !== 'all') {
    const { data: inst } = await supabase.from('institutions').select('name_bn, name_en, aliases, code, eiin').eq('code', filters.institution_id).single();
    
    if (inst) {
      const orClauses: string[] = [];
      
      // Helper function to correctly format JSONB contains queries
      const addClause = (key: string, val: string | number) => {
        const valStr = String(val);
        // কমা থাকলে skip করছি কারণ কমা PostgREST এর .or() break করে দেয়
        if (!valStr || valStr.includes(',')) return; 
        const jsonStr = JSON.stringify([{ [key]: val }]);
        orClauses.push(`exam_references.cs.${jsonStr}`);
      };

      addClause('code', inst.code);
      addClause('eiin', inst.code); // Fallback: If code is mistakenly saved as EIIN in questions
      if (inst.eiin) addClause('eiin', inst.eiin);
      
      const terms = [...new Set([inst.name_bn, inst.name_en, ...(inst.aliases || [])])].filter(Boolean);
      for (const term of terms) {
        addClause('board', term);
        addClause('institution_name', term);
        addClause('name', term);
      }

      if (orClauses.length > 0) {
        query = query.or(orClauses.join(','));
      } else {
        query = query.contains('exam_references', JSON.stringify([{ code: filters.institution_id }]));
      }
    } else {
      query = query.contains('exam_references', JSON.stringify([{ code: filters.institution_id }]));
    }
  } else if (filters.institution_type && filters.institution_type !== 'all') {
    query = query.contains('exam_references', JSON.stringify([{ source_kind: filters.institution_type }]));
  }

  // 🚀 2. Year Filtering (Handling both String and Number types in JSONB)
  if (filters.year && filters.year !== 'all') {
    const yearStr = filters.year.trim();
    const yearNum = Number(yearStr);
    const yearOrClauses: string[] = [];
    
    const addYearClause = (key: string, val: string | number) => {
      const jsonStr = JSON.stringify([{ [key]: val }]);
      yearOrClauses.push(`exam_references.cs.${jsonStr}`);
    };

    addYearClause('year', yearStr);
    addYearClause('exam_year', yearStr);
    if (!isNaN(yearNum)) {
      addYearClause('year', yearNum);
      addYearClause('exam_year', yearNum);
    }
    
    query = query.or(yearOrClauses.join(','));
  }

  // Apply basic filters
  query = applyQuestionBankFilters(query, filters);

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
  if (error) throw new Error(error.message);

  const rows = (data || []) as Array<Record<string, unknown> & { id: unknown }>;
  const total = count || 0;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const stats = await buildQuestionBankStats(filters, rows, total);

  // The level chip is derived from the join the query already returned. The
  // raw join is dropped so the row contract stays the question, not PostgREST
  // plumbing.
  const withLevels = rows.map((row) => {
    const { question_preparation_tracks, ...question } = row as typeof row & {
      question_preparation_tracks?: unknown;
    };
    return { ...question, ...summarizeQuestionTracks(question_preparation_tracks) };
  });

  const withPreparation = await attachPreparationCategories(withLevels);

  return {
    data: withPreparation,
    pagination: { page: safePage, limit: safeLimit, total, totalPages, hasNextPage: safePage < totalPages, hasPreviousPage: safePage > 1 },
    stats,
  };
};

export const hardDeleteQuestion = async (id: string) => {
  const { error } = await supabase.from('questions').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await republishPapersForQuestions([id]);
  return true;
};

export const refreshSearchIndex = async (type: 'vector' | 'global'): Promise<boolean> => {
  const rpcFunction = type === 'vector' ? 'refresh_vector_index' : 'refresh_global_index';
  const { error } = await supabase.rpc(rpcFunction);
  if (error) throw new Error(error.message);
  return true;
};
