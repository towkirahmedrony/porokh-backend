import { createHash } from 'crypto';
import { deriveExamStatus } from '../exams/exams.admin.query';

/**
 * Pure payload shaping for the public static-content cache.
 *
 * Kept free of any Supabase/Render import so the rules that decide what becomes
 * public can be unit tested without a database connection: an import of the
 * service-role client would terminate the test process on a missing env file.
 */

export type AnyRecord = Record<string, any>;

export interface ContentPaperMeta {
  title: string | null;
  titleEn: string | null;
  subjectId: string | null;
  admissionUnitId: string | null;
  examYearLabel: string | null;
  examSession: string | null;
  questionCount: number;
  durationMin: number | null;
  totalMarks: number | null;
  negativeMarks: number | null;
  updatedAt: string | null;
}

/** A paper payload in the same row shape the student bank RPC returns. */
export interface ContentPaperPayload {
  schemaVersion: 1;
  generatedAt: string;
  paper: {
    id: string;
    title: string | null;
    titleEn: string | null;
    examYearLabel: string | null;
    examSession: string | null;
    shift: string | null;
    paperSet: string | null;
    durationMin: number | null;
    totalMarks: number | null;
    passMark: number | null;
    negativeMarks: number | null;
    subjectId: string | null;
    track: string | null;
    category: string | null;
    admissionUnitId: string | null;
    instructions: string | null;
    instructionsEn: string | null;
    questionCount: number;
  };
  questions: AnyRecord[];
  answers: Array<{ id: string; correct_option_ids: string[] }>;
}

/** Pure eligibility rule — the single place it lives. */
export const isPubliclyCacheable = (
  paper: {
    is_published?: boolean | null;
    is_premium?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  },
  nowMs: number = Date.now()
): boolean => {
  if (paper?.is_published !== true) return false;
  if (paper?.is_premium === true) return false;

  const status = deriveExamStatus(
    {
      is_published: paper.is_published,
      start_time: paper.start_time,
      end_time: paper.end_time,
    },
    nowMs
  );

  // `open` (no window) and `completed` (window closed) are the practice cases.
  // A scheduled or live paper may not be pre-downloaded.
  return status === 'open' || status === 'completed';
};

export const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

export const asNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * Keeps only the fields a student screen renders, and moves the correct option
 * out of the options array into a separate answer key. The list payload must
 * never carry `isCorrect`, or the answer would be readable from the network
 * response of any free paper.
 */
export const sanitizeQuestionOptions = (
  options: unknown
): { options: AnyRecord[]; correctOptionIds: string[] } => {
  const safe: AnyRecord[] = [];
  const correct: string[] = [];

  for (const raw of asArray(options)) {
    const option = raw && typeof raw === 'object' ? (raw as AnyRecord) : null;
    if (!option) continue;

    const id = option.id;
    if (typeof id !== 'string' && typeof id !== 'number') continue;

    const isCorrect = option.isCorrect === true || option.is_correct === true;
    if (isCorrect) correct.push(String(id));

    const entry: AnyRecord = { id };
    const textBn = asString(option.text_bn);
    const textEn = asString(option.text_en);
    const imageUrl = asString(option.image_url);
    if (textBn) entry.text_bn = textBn;
    if (textEn) entry.text_en = textEn;
    if (imageUrl) entry.image_url = imageUrl;
    safe.push(entry);
  }

  return { options: safe, correctOptionIds: correct };
};

/**
 * A shared passage, in the same `{ id, body, image_url }` shape the student
 * reader RPC returns. `media_library.file_url` is the only media field that is
 * published: the library row itself never leaves the database.
 */
export const sanitizeComprehension = (comprehension: unknown): AnyRecord | null => {
  const record = comprehension && typeof comprehension === 'object' ? (comprehension as AnyRecord) : null;
  if (!record) return null;

  const id = asString(record.id);
  const body = typeof record.body === 'string' && record.body.trim() ? record.body : null;
  const media = record.media_library && typeof record.media_library === 'object'
    ? (record.media_library as AnyRecord)
    : null;
  const imageUrl = asString(media?.file_url);

  if (!id || (!body && !imageUrl)) return null;

  const entry: AnyRecord = { id };
  if (body) entry.body = body;
  if (imageUrl) entry.image_url = imageUrl;
  return entry;
};

export const sanitizeBody = (body: unknown): AnyRecord => {
  const record = body && typeof body === 'object' ? (body as AnyRecord) : {};
  const entry: AnyRecord = {};
  const textBn = asString(record.text_bn);
  const textEn = asString(record.text_en);
  const imageUrl = asString(record.image_url);
  if (textBn) entry.text_bn = textBn;
  if (textEn) entry.text_en = textEn;
  if (imageUrl) entry.image_url = imageUrl;
  return entry;
};

/** Stable content hash: any real edit changes the revision and the URL. */
export const revisionOf = (payload: unknown): string =>
  createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);

export const chunk = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};
