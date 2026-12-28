import { supabase } from '../../config/supabase';

/**
 * Submissions from the offline download feature.
 *
 * The device grades locally so it can show a result without a connection, but
 * the server re-grades from its own copy of the questions — the client score is
 * never trusted. The attempt id is generated on the device, so a retry after a
 * lost response is idempotent: the same id returns the same saved result.
 *
 * What an offline attempt is allowed to affect: history, progress counters and
 * mistake practice. It awards no XP and never touches the leaderboard.
 */

export interface OfflineAttemptPayload {
  attempt_id?: unknown;
  exam_id?: unknown;
  answers?: unknown;
  time_taken?: unknown;
  is_timeout?: unknown;
  ip_address?: unknown;
  user_agent?: unknown;
  device_type?: unknown;
}

export interface OfflineAttemptResult {
  id: string;
  examId: string;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  duplicate: boolean;
}

export class OfflineAttemptError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'VALIDATION_FAILED') {
    super(message);
    this.name = 'OfflineAttemptError';
    this.status = status;
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asNumber = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

type AnyRecord = Record<string, any>;

/**
 * A paper may be answered offline only when it is free, published and outside
 * any live window — the same rule the static content cache uses.
 */
export const isOfflineAttemptAllowed = (paper: AnyRecord | null, nowMs = Date.now()): boolean => {
  if (!paper) return false;
  if (paper.is_published !== true) return false;
  if (paper.is_premium === true) return false;

  const start = paper.start_time ? Date.parse(String(paper.start_time)) : Number.NaN;
  const end = paper.end_time ? Date.parse(String(paper.end_time)) : Number.NaN;

  if (Number.isFinite(end) && nowMs < end) return false;
  if (Number.isFinite(start) && nowMs < start) return false;
  return true;
};

const correctOptionIds = (options: unknown): string[] => {
  if (!Array.isArray(options)) return [];
  const ids: string[] = [];
  for (const option of options) {
    const record = option as AnyRecord | null;
    if (!record) continue;
    if (record.isCorrect === true || record.is_correct === true) {
      const id = record.id;
      if (typeof id === 'string' || typeof id === 'number') ids.push(String(id));
    }
  }
  return ids;
};

export const gradeOfflineAttempt = (
  questions: Array<{ id: string; options: unknown; marks?: number | null }>,
  answers: Record<string, string>,
  options: { defaultNegative?: number | null } = {}
): {
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  wrongQuestionIds: string[];
  details: AnyRecord[];
} => {
  const negativeFactor = Math.max(0, asNumber(options.defaultNegative, 0));
  let score = 0;
  let totalMarks = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  const wrongQuestionIds: string[] = [];
  const details: AnyRecord[] = [];

  for (const question of questions) {
    const marks = asNumber(question.marks, 1) || 1;
    totalMarks += marks;

    const selected = asString(answers?.[question.id]);
    const correct = correctOptionIds(question.options);

    if (!selected) {
      skippedCount += 1;
      details.push({ question_id: question.id, selected_option: null, is_correct: false, marks: 0 });
      continue;
    }

    const isCorrect = correct.includes(selected);
    if (isCorrect) {
      correctCount += 1;
      score += marks;
      details.push({ question_id: question.id, selected_option: selected, is_correct: true, marks });
    } else {
      wrongCount += 1;
      const penalty = negativeFactor > 0 ? negativeFactor : 0;
      score -= penalty;
      wrongQuestionIds.push(question.id);
      details.push({
        question_id: question.id,
        selected_option: selected,
        is_correct: false,
        marks: -penalty,
      });
    }
  }

  return { score, totalMarks, correctCount, wrongCount, skippedCount, wrongQuestionIds, details };
};

export const submitOfflineAttempt = async (
  userId: string,
  payload: OfflineAttemptPayload
): Promise<OfflineAttemptResult> => {
  if (!userId) throw new OfflineAttemptError('Unauthorized', 401);

  const attemptId = asString(payload.attempt_id);
  const examId = asString(payload.exam_id);

  if (!UUID.test(attemptId)) {
    throw new OfflineAttemptError('attempt_id must be a client-generated UUID', 400);
  }
  if (!examId) throw new OfflineAttemptError('exam_id is required', 400);

  const answers =
    payload.answers && typeof payload.answers === 'object' && !Array.isArray(payload.answers)
      ? (payload.answers as Record<string, string>)
      : {};

  // Idempotent: a retry of the same client attempt returns the saved result.
  const { data: existing } = await supabase
    .from('exam_history')
    .select('id, exam_id, score, total_marks, correct_count, wrong_count, skipped_count')
    .eq('attempt_id', attemptId)
    .eq('user_id', userId)
    .maybeSingle();

  if (existing) {
    return {
      id: String((existing as AnyRecord).id),
      examId: String((existing as AnyRecord).exam_id ?? examId),
      score: asNumber((existing as AnyRecord).score),
      totalMarks: asNumber((existing as AnyRecord).total_marks),
      correctCount: asNumber((existing as AnyRecord).correct_count),
      wrongCount: asNumber((existing as AnyRecord).wrong_count),
      skippedCount: asNumber((existing as AnyRecord).skipped_count),
      duplicate: true,
    };
  }

  const { data: paperRow } = await supabase
    .from('exam_papers')
    .select('id, is_published, is_premium, start_time, end_time, default_negative_marks, pass_mark')
    .eq('id', examId)
    .maybeSingle();

  if (!isOfflineAttemptAllowed(paperRow as AnyRecord | null)) {
    throw new OfflineAttemptError(
      'This paper is not available for offline attempts',
      403,
      'OFFLINE_ATTEMPT_BLOCKED'
    );
  }

  const { data: linkRows } = await supabase
    .from('exam_paper_questions')
    .select('question_id, marks')
    .eq('exam_id', examId);

  const links = ((linkRows ?? []) as AnyRecord[]).filter((row) => asString(row.question_id));

  if (links.length === 0) {
    throw new OfflineAttemptError('This paper has no questions', 400);
  }

  const questionIds = links.map((row) => String(row.question_id));
  const { data: questionRows } = await supabase
    .from('questions')
    .select('id, options')
    .in('id', questionIds)
    .eq('status', 'published')
    .eq('is_active', true)
    .is('deleted_at', null);

  const byId = new Map<string, AnyRecord>();
  for (const row of (questionRows ?? []) as AnyRecord[]) byId.set(String(row.id), row);

  const questions = links
    .filter((link) => byId.has(String(link.question_id)))
    .map((link) => ({
      id: String(link.question_id),
      options: byId.get(String(link.question_id))?.options,
      marks: asNumber(link.marks, 1),
    }));

  const graded = gradeOfflineAttempt(questions, answers, {
    defaultNegative: asNumber((paperRow as AnyRecord)?.default_negative_marks, 0),
  });

  const submittedAt = new Date().toISOString();
  const passMark = asNumber((paperRow as AnyRecord)?.pass_mark, 0);
  const historyPayload: AnyRecord = {
    user_id: userId,
    exam_id: examId,
    score: graded.score,
    total_marks: graded.totalMarks,
    correct_count: graded.correctCount,
    wrong_count: graded.wrongCount,
    skipped_count: graded.skippedCount,
    time_taken: Math.max(0, asNumber(payload.time_taken, 0)),
    is_timeout: payload.is_timeout === true,
    submitted_at: submittedAt,
    attempt_id: attemptId,
    ip_address: asString(payload.ip_address) || null,
    user_agent: asString(payload.user_agent) || null,
    device_type: asString(payload.device_type) || null,
    details_json: {
      source: 'offline',
      questions: graded.details,
    },
  };
  if (passMark > 0) {
    historyPayload.status = graded.score >= passMark ? 'passed' : 'failed';
  }

  const { data: saved, error } = await supabase
    .from('exam_history')
    .insert([historyPayload])
    .select('id')
    .single();

  if (error) {
    // A concurrent retry of the same attempt: return the row that won.
    if ((error as AnyRecord).code === '23505') {
      const { data: raced } = await supabase
        .from('exam_history')
        .select('id, exam_id, score, total_marks, correct_count, wrong_count, skipped_count')
        .eq('attempt_id', attemptId)
        .eq('user_id', userId)
        .maybeSingle();

      if (raced) {
        return {
          id: String((raced as AnyRecord).id),
          examId: String((raced as AnyRecord).exam_id ?? examId),
          score: asNumber((raced as AnyRecord).score),
          totalMarks: asNumber((raced as AnyRecord).total_marks),
          correctCount: asNumber((raced as AnyRecord).correct_count),
          wrongCount: asNumber((raced as AnyRecord).wrong_count),
          skippedCount: asNumber((raced as AnyRecord).skipped_count),
          duplicate: true,
        };
      }
    }
    throw new Error(error.message);
  }

  const savedId = String((saved as AnyRecord)?.id ?? '');
  const detailRows = graded.details.map((item) => ({
    exam_history_id: savedId,
    question_id: item.question_id,
    selected_option: item.selected_option,
    is_correct: item.is_correct,
    marks_awarded: item.marks,
    created_at: submittedAt,
  }));
  if (detailRows.length > 0) {
    const { error: detailError } = await supabase
      .from('exam_history_details')
      .insert(detailRows);
    if (detailError) {
      console.error('Offline exam history details insert error:', detailError);
    }
  }

  return {
    id: String((saved as AnyRecord)?.id ?? ''),
    examId,
    score: graded.score,
    totalMarks: graded.totalMarks,
    correctCount: graded.correctCount,
    wrongCount: graded.wrongCount,
    skippedCount: graded.skippedCount,
    duplicate: false,
  };
};
