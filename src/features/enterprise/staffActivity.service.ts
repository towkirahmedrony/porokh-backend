import type { Request } from 'express';
import { supabase } from '../../config/supabase';
import {
  summarizeStaffActivity,
  type StaffActivityLog,
} from './staffActivity.core';

// ---------------------------------------------------------------------------
// Writers/readers for staff_activity_logs (+ admin_login_history dual-write
// for login events, reviving the legacy table dashboard health already
// counts failed logins from). Every write here is best-effort by contract:
// monitoring must never break the login or page it is observing. Callers
// wrap or ignore errors; functions below swallow their own failures after
// logging, except fetchStaffActivitySummary which throws on read failure.
// ---------------------------------------------------------------------------

export const clientIpFromRequest = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (req.ips && req.ips.length > 0) ip = req.ips[0];
  else if (typeof forwarded === 'string') ip = forwarded.split(',')[0].trim();
  else if (Array.isArray(forwarded)) ip = forwarded[0] ?? '';
  if (!ip) {
    const realIp = req.headers['x-real-ip'];
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof realIp === 'string') ip = realIp;
    else if (typeof cfIp === 'string') ip = cfIp;
    else ip = req.ip || req.socket?.remoteAddress || '';
  }
  return ip.replace(/^::ffff:/, '').slice(0, 64);
};

export const userAgentFromRequest = (req: Request): string =>
  (req.headers['user-agent'] ?? '').slice(0, 500);

export interface StaffActivityEntry {
  userId: string | null;
  staffEmail: string | null;
  staffRole: string | null;
  eventType: string;
  pagePath?: string | null;
  action?: string | null;
  outcome?: string;
  failureReason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export const recordStaffActivity = async (entry: StaffActivityEntry): Promise<void> => {
  try {
    await supabase.from('staff_activity_logs').insert({
      user_id: entry.userId,
      staff_email: entry.staffEmail,
      staff_role: entry.staffRole,
      event_type: entry.eventType,
      page_path: entry.pagePath ?? null,
      action: entry.action ?? null,
      outcome: entry.outcome ?? 'success',
      failure_reason: entry.failureReason ?? null,
      ip_address: entry.ipAddress ?? null,
      user_agent: entry.userAgent ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch (err) {
    console.warn('[staff-activity] insert failed:', err instanceof Error ? err.message : err);
  }
};

const lookupUserIdByEmail = async (email: string): Promise<string | null> => {
  try {
    const { data } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle();
    return (data as { id?: string } | null)?.id ?? null;
  } catch {
    return null;
  }
};

/**
 * Records a login outcome in both logs. `userId` may be null (unknown
 * email); then the profile lookup by email fills it when the account
 * exists, and the typed email is still kept in staff_activity_logs.
 */
export const recordLoginActivity = async (args: {
  userId?: string | null;
  email?: string | null;
  role?: string | null;
  success: boolean;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<void> => {
  const email = args.email?.trim().toLowerCase() || null;
  let userId = args.userId ?? null;
  if (!userId && email) userId = await lookupUserIdByEmail(email);

  await recordStaffActivity({
    userId,
    staffEmail: email,
    staffRole: args.role ?? null,
    eventType: args.success ? 'login_success' : 'login_failed',
    outcome: args.success ? 'success' : 'failed',
    failureReason: args.success ? null : (args.reason ?? 'invalid_credentials'),
    ipAddress: args.ipAddress ?? null,
    userAgent: args.userAgent ?? null,
  });

  try {
    await supabase.from('admin_login_history').insert({
      admin_id: userId,
      login_status: args.success ? 'success' : 'failed',
      failure_reason: args.success ? null : (args.reason ?? 'invalid_credentials'),
      ip_address: args.ipAddress ?? null,
      device_details: args.userAgent ?? null,
    });
  } catch (err) {
    console.warn('[staff-activity] login history insert failed:', err instanceof Error ? err.message : err);
  }
};

export const fetchStaffActivitySummary = async (days: number) => {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data: logs, error } = await supabase
    .from('staff_activity_logs')
    .select('*')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(10000);
  if (error) throw new Error(error.message);

  const rows = (logs ?? []) as StaffActivityLog[];
  const summary = summarizeStaffActivity(rows, new Date());

  return {
    range_days: days,
    generated_at: new Date().toISOString(),
    ...summary,
    recent_events: rows.slice(0, 50),
    history_available_from: rows.length > 0 ? rows[rows.length - 1].created_at : null,
  };
};
