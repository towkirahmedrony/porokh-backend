
import type { StudentIntelligenceOptions } from './studentIntelligence.types';

/**
 * Pure query parsing. Deliberately has NO userId field: ownership comes only
 * from the verified JWT (req.user.id). user_id/userId params are simply never
 * read (ignored by construction) - explicitly exempt from the allowed-set.
 * When allowedParams is provided (per-endpoint), any other present param is
 * rejected with an error instead of being silently ignored.
 * from/to and periodDays are mutually exclusive (rejected together).
 */
export type ParseResult =
  | { ok: true; value: StudentIntelligenceOptions }
  | { ok: false; message: string };

const MAX_ID_LEN = 128;
const MAX_PAGE = 10000;
const MAX_DATE_LEN = 40;

const ALIAS_GROUPS: Record<string, string[]> = {
  from: ['from'],
  to: ['to'],
  periodDays: ['periodDays', 'period_days'],
  subjectId: ['subjectId', 'subject_id'],
  topicId: ['topicId', 'topic_id'],
  examId: ['examId', 'exam_id'],
  historyId: ['historyId', 'history_id'],
  historyIds: ['historyIds', 'history_ids', 'ids'],
  page: ['page'],
  limit: ['limit'],
};

const parseId = (raw: unknown): string | null | 'invalid' => {
  if (raw === undefined || raw === null) return null;
  const v = String(Array.isArray(raw) ? raw[0] : raw).trim();
  if (!v) return null;
  if (v.length > MAX_ID_LEN) return 'invalid';
  return v;
};

export const parseStudentIntelligenceQuery = (
  query: Record<string, unknown>,
  allowedParams?: string[]
): ParseResult => {
  if (allowedParams) {
    const allowedKeys = new Set<string>(['user_id', 'userId']);
    for (const name of allowedParams) for (const alias of ALIAS_GROUPS[name] ?? [name]) allowedKeys.add(alias);
    for (const key of Object.keys(query)) {
      if (!allowedKeys.has(key)) return { ok: false, message: 'Unsupported parameter: ' + key };
    }
  }

  const opts: StudentIntelligenceOptions = {};

  const fromRaw = query.from !== undefined ? String(Array.isArray(query.from) ? query.from[0] : query.from).trim() : '';
  const toRaw = query.to !== undefined ? String(Array.isArray(query.to) ? query.to[0] : query.to).trim() : '';
  if (fromRaw) {
    if (fromRaw.length > MAX_DATE_LEN || Number.isNaN(Date.parse(fromRaw))) return { ok: false, message: 'Invalid from date' };
    opts.from = fromRaw;
  }
  if (toRaw) {
    if (toRaw.length > MAX_DATE_LEN || Number.isNaN(Date.parse(toRaw))) return { ok: false, message: 'Invalid to date' };
    opts.to = toRaw;
  }
  if (opts.from && opts.to && Date.parse(opts.from) > Date.parse(opts.to)) return { ok: false, message: 'from must be before or equal to to' };

  if (query.periodDays !== undefined || query.period_days !== undefined) {
    const n = Number(query.periodDays ?? query.period_days);
    if (![7, 30, 90].includes(n)) return { ok: false, message: 'periodDays must be one of 7, 30, 90' };
    opts.periodDays = n as 7 | 30 | 90;
  }
  if ((opts.from || opts.to) && opts.periodDays) {
    return { ok: false, message: 'from/to and periodDays cannot be used together' };
  }

  if (query.page !== undefined) {
    const n = Number(query.page);
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) return { ok: false, message: 'page must be an integer between 1 and ' + MAX_PAGE };
    opts.page = n;
  }
  if (query.limit !== undefined) {
    const n = Number(query.limit);
    if (!Number.isInteger(n) || n < 1 || n > 100) return { ok: false, message: 'limit must be an integer between 1 and 100' };
    opts.limit = n;
  }

  const subjectId = parseId(query.subjectId ?? query.subject_id);
  if (subjectId === 'invalid') return { ok: false, message: 'subjectId is too long' };
  if (subjectId) opts.subjectId = subjectId;

  const topicId = parseId(query.topicId ?? query.topic_id);
  if (topicId === 'invalid') return { ok: false, message: 'topicId is too long' };
  if (topicId) opts.topicId = topicId;

  const examId = parseId(query.examId ?? query.exam_id);
  if (examId === 'invalid') return { ok: false, message: 'examId is too long' };
  if (examId) opts.examId = examId;

  const historyId = parseId(query.historyId ?? query.history_id);
  if (historyId === 'invalid') return { ok: false, message: 'history_id is too long' };
  if (historyId) opts.historyId = historyId;

  const idsRaw = query.historyIds ?? query.history_ids ?? query.ids;
  if (idsRaw !== undefined) {
    const rawParts = String(Array.isArray(idsRaw) ? idsRaw[0] : idsRaw).split(',');
    const parts = rawParts.map((s) => s.trim());
    if (parts.some((p) => p.length === 0)) return { ok: false, message: 'history_ids contains an empty entry' };
    if (parts.some((p) => p.length > MAX_ID_LEN)) return { ok: false, message: 'history id is too long' };
    const deduped = [...new Set(parts)];
    if (deduped.length > 2) return { ok: false, message: 'history_ids accepts at most 2 ids' };
    if (deduped.length) opts.historyIds = deduped;
  }
  return { ok: true, value: opts };
};
