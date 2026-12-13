import { SupportValidationError } from '../support/support.errors';
import { SupportAttachmentInput } from '../support/support.validation';
import { isUuid } from '../../lib/utils/search';

const REPORT_TYPES = ['question', 'bug_report', 'user', 'message'] as const;

/**
 * Validates a create-report payload before any screenshot upload happens, so
 * a deterministic validation failure can never orphan an uploaded image.
 * A client-supplied `screenshot_url` is ignored entirely: screenshots only
 * ever come from a server-side upload.
 */
export const validateCreateReport = (data: {
  type?: unknown;
  target_question_id?: unknown;
  target_exam_id?: unknown;
  target_message_id?: unknown;
  target_user_id?: unknown;
}): void => {
  if (!(REPORT_TYPES as readonly string[]).includes(data.type as string)) {
    throw new SupportValidationError('Invalid report type');
  }

  const targetIds = [
    data.target_question_id,
    data.target_exam_id,
    data.target_message_id,
    data.target_user_id,
  ];
  for (const targetId of targetIds) {
    if (targetId === null || targetId === undefined) continue;
    if (typeof targetId === 'string' && !targetId.trim()) continue;
    if (typeof targetId !== 'string' || !isUuid(targetId)) {
      throw new SupportValidationError('Invalid target id');
    }
  }
};

/**
 * Shape-checks the optional screenshot a student attaches to a report. The
 * image bytes themselves are validated by `parseSupportAttachment`; this only
 * guarantees the three string fields exist before anything is uploaded.
 */
export const parseReportScreenshot = (input: unknown): SupportAttachmentInput | null => {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new SupportValidationError('Invalid screenshot');
  }

  const { data_url, mime_type, file_name } = input as Record<string, unknown>;
  // Mirror the support ticket cap (support.validation.ts): reject oversized
  // payloads before any other handling of the string.
  if (typeof data_url === 'string' && data_url.length > 2_900_000) {
    throw new SupportValidationError('Invalid screenshot');
  }
  if (
    typeof data_url !== 'string' ||
    typeof mime_type !== 'string' ||
    typeof file_name !== 'string' ||
    !data_url ||
    !mime_type ||
    !file_name.trim()
  ) {
    throw new SupportValidationError('Invalid screenshot');
  }

  const mimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
  if (!(mimeTypes as readonly string[]).includes(mime_type)) {
    throw new SupportValidationError('Invalid screenshot');
  }

  return {
    data_url,
    mime_type: mime_type as SupportAttachmentInput['mime_type'],
    file_name: file_name.trim().slice(0, 120),
  };
};

export interface ReportUpdate {
  status?: 'pending' | 'resolved';
  admin_reply?: string;
}

/**
 * Whitelist for admin updates to a `user_reports` row: only `status` and
 * `admin_reply` may change through the support-tickets endpoint. Every other
 * key in the body is dropped, and `resolved_by` stays server-side.
 */
export const buildReportUpdate = (body: unknown): ReportUpdate => {
  const source = (body ?? {}) as Record<string, unknown>;
  const updates: ReportUpdate = {};

  if (source.status !== undefined) {
    if (source.status !== 'pending' && source.status !== 'resolved') {
      throw new SupportValidationError('Invalid report status');
    }
    updates.status = source.status;
  }

  if (source.admin_reply !== undefined) {
    if (typeof source.admin_reply !== 'string') {
      throw new SupportValidationError('Invalid admin reply');
    }
    const reply = source.admin_reply.trim();
    if (reply.length > 2000) {
      throw new SupportValidationError('Admin reply must be 2000 characters or fewer');
    }
    updates.admin_reply = reply;
  }

  return updates;
};
