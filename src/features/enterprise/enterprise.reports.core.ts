// Pure helpers for enterprise report exports: report-type validation, the
// optional date range encoded in `filters`, and CSV rendering. Kept free of
// Supabase imports so the behaviour is unit-testable (see the *.spec.ts next
// to this file) — the service layer owns fetching and Storage uploads.

export const REPORT_TYPES = ['financial', 'user_activity'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const normalizeReportType = (value: unknown): ReportType | null =>
  typeof value === 'string' && (REPORT_TYPES as readonly string[]).includes(value)
    ? (value as ReportType)
    : null;

export interface ReportRange {
  fromIso: string;
  toIso: string;
}

const firstValidDate = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

/**
 * Extracts an optional [from, to) window from the free-form `filters` JSON.
 * Accepts `from`/`to` (or `start_date`/`end_date`). A lone `date` filter —
 * what the admin UI sends today (the moment the export was requested) — is
 * deliberately ignored: filtering to that instant would always produce an
 * empty export. Returns null when no usable range was supplied.
 */
export const parseReportRange = (filters: unknown): ReportRange | null => {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return null;
  const record = filters as Record<string, unknown>;
  const fromIso = firstValidDate(record.from ?? record.start_date);
  const toIso = firstValidDate(record.to ?? record.end_date);
  if (!fromIso || !toIso || fromIso >= toIso) return null;
  return { fromIso, toIso };
};

const needsQuoting = (value: string): boolean => /[",\r\n]/.test(value);

/** Escapes one CSV cell per RFC 4180: quote when needed, double inner quotes. */
export const escapeCsvValue = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return needsQuoting(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const rowsToCsv = (
  columns: readonly string[],
  rows: readonly Record<string, unknown>[]
): string =>
  [
    columns.map(escapeCsvValue).join(','),
    ...rows.map((row) => columns.map((column) => escapeCsvValue(row[column])).join(',')),
  ].join('\r\n') + '\r\n';

export interface FinancialPaymentRow {
  id: unknown;
  user_id: unknown;
  plan_id: unknown;
  amount: unknown;
  currency: unknown;
  method: unknown;
  status: unknown;
  trx_id: unknown;
  sender_number: unknown;
  coupon_code: unknown;
  created_at: unknown;
  updated_at: unknown;
}

export const FINANCIAL_COLUMNS = [
  'id',
  'user_id',
  'plan_id',
  'amount',
  'currency',
  'method',
  'status',
  'trx_id',
  'sender_number',
  'coupon_code',
  'created_at',
  'updated_at',
] as const;

export const buildFinancialCsv = (rows: readonly FinancialPaymentRow[]): string =>
  rowsToCsv(FINANCIAL_COLUMNS, rows as unknown as Record<string, unknown>[]);

export interface UserActivityRow {
  user_id: unknown;
  full_name: unknown;
  email: unknown;
  account_status: unknown;
  subscription_status: unknown;
  total_xp: unknown;
  current_streak: unknown;
  created_at: unknown;
  last_active_at: unknown;
  active_days: unknown;
  exams_taken: unknown;
  study_time_minutes: unknown;
  xp_earned: unknown;
}

export const USER_ACTIVITY_COLUMNS = [
  'user_id',
  'full_name',
  'email',
  'account_status',
  'subscription_status',
  'total_xp',
  'current_streak',
  'created_at',
  'last_active_at',
  'active_days',
  'exams_taken',
  'study_time_minutes',
  'xp_earned',
] as const;

export const buildUserActivityCsv = (rows: readonly UserActivityRow[]): string =>
  rowsToCsv(USER_ACTIVITY_COLUMNS, rows as unknown as Record<string, unknown>[]);

/** Deterministic Storage object path for one export row. */
export const reportObjectPath = (reportType: ReportType, reportId: number): string =>
  `${reportType}-${reportId}.csv`;
