import { supabase } from '../../config/supabase';
import { supabaseAdmin } from '../../config/supabaseAdmin';
import { createUserSupabaseClient } from '../../config/userSupabase';
import {
  buildFinancialCsv,
  buildUserActivityCsv,
  isReportExporter,
  normalizeReportType,
  parseReportGrants,
  parseReportRange,
  removeReportGrant,
  REPORT_GRANTS_CONFIG_KEY,
  reportObjectPath,
  upsertReportGrant,
  type ReportGrant,
  type ReportType,
} from './enterprise.reports.core';
import { evaluateFeatureFlags, type StudentFlagProfile } from './featureFlags.core';

// ==========================================
// 1. Staff & RBAC Management
// ==========================================
export const fetchStaffList = async () => {
  const { data: rolesData, error: rolesErr } = await supabase
    .from('user_roles')
    .select('*')
    .order('created_at', { ascending: false });
  if (rolesErr) throw new Error('Failed to fetch staff roles');
  if (!rolesData?.length) return [];

  const userIds = rolesData.map((r: any) => r.user_id).filter(Boolean);
  const { data: profilesData } = await supabase
    .from('profiles').select('id, full_name, email').in('id', userIds);

  return rolesData.map((role: any) => {
    const profile = profilesData?.find((p: any) => p.id === role.user_id);
    return {
      id: role.id, user_id: role.user_id,
      name: profile?.full_name || 'Unknown', email: profile?.email || 'N/A',
      role: role.role, assigned_at: role.created_at, is_active: role.is_active,
    };
  });
};

export const assignRoleToUser = async (email: string, role: string, accessToken: string) => {
  if (typeof email !== 'string' || !email.trim() || typeof role !== 'string') {
    throw new Error('Invalid role assignment');
  }
  const { data: user, error: userError } = await supabase
    .from('profiles').select('id').eq('email', email.trim()).maybeSingle();
  if (userError || !user) throw new Error('User not found');

  const { data, error } = await createUserSupabaseClient(accessToken).rpc('assign_user_role', {
    p_target_user_id: user.id,
    p_role: role,
    p_is_active: true,
  });
  if (error) {
    if (error.code === '42501') throw new Error('Role assignment not authorized');
    if (error.code === '22023') throw new Error('Invalid role assignment');
    if (error.code === '23514') throw new Error('Role assignment conflicts with a security safeguard');
    throw new Error('Role assignment failed');
  }
  return data;
};

export const revokeStaffAccess = async (id: string, accessToken: string) => {
  const { data: assignment, error: lookupError } = await supabase
    .from('user_roles').select('user_id,role').eq('id', id).maybeSingle();
  if (lookupError || !assignment) throw new Error('Role assignment not found');
  const { error } = await createUserSupabaseClient(accessToken).rpc('assign_user_role', {
    p_target_user_id: assignment.user_id,
    p_role: assignment.role,
    p_is_active: false,
  });
  if (error) {
    if (error.code === '42501') throw new Error('Role revocation not authorized');
    if (error.code === '23514') throw new Error('Cannot remove the last active Super Admin');
    throw new Error('Role revocation failed');
  }
};

export const fetchPermissions = async () => {
  const { data, error } = await supabase
    .from('permissions')
    .select('id,action,description,role_permissions(role)');
  if (error) throw new Error('Failed to fetch permissions');
  return (data || []).map((p: any) => ({
    id: p.id, action: p.action, description: p.description,
    roles: p.role_permissions?.map((rp: any) => rp.role) || [],
  }));
};

export const toggleRolePermission = async (permId: number, role: string, accessToken: string) => {
  const { data: permission, error: lookupError } = await supabase
    .from('permissions').select('action').eq('id', permId).maybeSingle();
  if (lookupError || !permission?.action) throw new Error('Permission not found');
  const { data: existing, error: existingError } = await supabase
    .from('role_permissions').select('permission_id').match({ permission_id: permId, role }).maybeSingle();
  if (existingError) throw new Error('Permission mapping lookup failed');
  const enabled = !existing;
  const { error } = await createUserSupabaseClient(accessToken).rpc('set_role_permission', {
    p_role: role, p_action: permission.action, p_enabled: enabled,
  });
  if (error) {
    if (error.code === '42501') throw new Error('Permission mapping changes require Super Admin');
    throw new Error('Permission mapping update failed');
  }
  return { status: enabled ? 'added' : 'removed' };
};

// ==========================================
// 2. Active Sessions & Security Audit
// ==========================================
type ProfileLite = { id: string; full_name: string | null; email: string | null };

/** Best-effort profile lookup so log/session rows can show a person's name
 *  and email instead of a bare UUID. A failed lookup degrades to an empty
 *  map (callers fall back to email/id), never to an error. */
const fetchProfilesByIds = async (ids: Array<string | null | undefined>): Promise<Map<string, ProfileLite>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map();
  const { data } = await supabase.from('profiles').select('id,full_name,email').in('id', unique);
  return new Map(((data ?? []) as ProfileLite[]).map((profile) => [profile.id, profile]));
};

export const fetchActiveSessions = async (accessToken: string) => {
  const { data, error } = await createUserSupabaseClient(accessToken).from('admin_auth_sessions')
    .select('id,user_id,created_at,last_seen_at,revoked_at,revoked_by')
    .is('revoked_at', null).order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error('Failed to fetch sessions');
  const profiles = await fetchProfilesByIds((data ?? []).map((row: any) => row.user_id));
  return (data ?? []).map((row: any) => ({
    ...row,
    user_name: profiles.get(row.user_id)?.full_name ?? null,
    user_email: profiles.get(row.user_id)?.email ?? null,
  }));
};

export const revokeAdminSession = async (id: string, accessToken: string) => {
  const { error } = await createUserSupabaseClient(accessToken).rpc('revoke_admin_auth_session', {
    p_session_record_id: id,
  });
  if (error) {
    if (error.code === '42501') throw new Error('Session revocation not authorized');
    if (error.code === 'P0002') throw new Error('Session not found or already revoked');
    throw new Error('Failed to revoke application session');
  }
};

// Access Logs tab shows admin *login* attempts (Admin ID, IP/device,
// timestamp, login status), so this must read admin_login_history — the
// table recordLoginActivity dual-writes to — not security_audit_logs
// (actor/action/outcome rows), whose shape has no login_status and crashed
// the panel. The route is already super-admin-guarded, so the service-role
// client is used (same as fetchStaffActivitySummary).
export const fetchSecurityLogs = async (_accessToken: string) => {
  const { data, error } = await supabase.from('admin_login_history')
    .select('id,admin_id,ip_address,device_details,login_at,login_status,failure_reason')
    .order('login_at', { ascending: false }).limit(100);
  if (error) throw new Error('Failed to fetch security audit logs');
  const profiles = await fetchProfilesByIds((data ?? []).map((row: any) => row.admin_id));
  return (data ?? []).map((row: any) => ({
    ...row,
    admin_name: profiles.get(row.admin_id)?.full_name ?? null,
    admin_email: profiles.get(row.admin_id)?.email ?? null,
  }));
};

// ==========================================
// 3. Feature Flags
// ==========================================
export const fetchFeatureFlags = async () => {
  const { data, error } = await supabase.from('feature_flags').select('*');
  if (error) throw new Error(error.message);
  return data;
};

/**
 * Student-facing view: every flag evaluated against this student's own
 * profile (batch/goal/group) and rollout bucket. Identity comes from the
 * bearer token via requireAuth — the client never sends a user id.
 * A profile read failure degrades to "no profile fields": untargeted flags
 * still work, targeted ones fail closed.
 */
export const fetchMyFeatureFlags = async (userId: string) => {
  const flags = await fetchFeatureFlags();
  const { data: profile } = await supabase
    .from('profiles')
    .select('hsc_batch, study_goal, hsc_group')
    .eq('id', userId)
    .maybeSingle();
  const studentProfile: StudentFlagProfile = {
    hsc_batch: (profile as { hsc_batch?: string | null } | null)?.hsc_batch ?? null,
    study_goal: (profile as { study_goal?: string | null } | null)?.study_goal ?? null,
    hsc_group: (profile as { hsc_group?: string | null } | null)?.hsc_group ?? null,
  };
  return evaluateFeatureFlags(flags ?? [], studentProfile, userId);
};

export const createFeatureFlag = async (
  key: string,
  rules: Record<string, unknown> | null,
  is_enabled = false,
) => {
  const { data, error } = await supabase.from('feature_flags')
    .insert({ key, rules, is_enabled, updated_at: new Date().toISOString() }).select().single();
  if (error) {
    // 23505 = same flag key already in the table.
    if ((error as { code?: string }).code === '23505') {
      throw new Error(`A feature flag named "${key}" already exists`);
    }
    throw new Error(error.message);
  }
  return data;
};

export const updateFeatureFlag = async (key: string, is_enabled: boolean) => {
  const { data, error } = await supabase.from('feature_flags')
    .update({ is_enabled, updated_at: new Date().toISOString() }).eq('key', key).select().single();
  if (error) throw new Error(error.message);
  return data;
};

// ==========================================
// 4. Async Reports
// ==========================================
// Lifecycle: pending -> processing -> completed | failed. The export file is
// a CSV uploaded to the private `report-exports` Storage bucket (see the
// 20261210120000 migration); `file_url` stores the object path and reads swap
// it for a short-lived signed URL, since the bucket is not public.
const REPORT_BUCKET = 'report-exports';
const REPORT_SIGNED_URL_TTL_SECONDS = 3600;
const REPORT_MAX_ROWS = 10000;
// Rows currently being generated in this process, so a list poll cannot
// queue the same export twice.
const reportsInFlight = new Set<number>();
// Failed rows auto-retried once per process lifetime (i.e. once per deploy),
// keyed by row id, so a persistent failure cannot loop on every list poll.
const failedReportRetriesAttempted = new Set<number>();

/**
 * Makes sure the private export bucket exists, creating it with the service
 * role when the migration has not been applied yet. Without this, every
 * upload fails with "Bucket not found" and every export lands in `failed`.
 * The promise is cached (and cleared on failure) so concurrent exports
 * create/check the bucket only once per process.
 */
let reportBucketReady: Promise<void> | null = null;
const ensureReportBucket = (): Promise<void> => {
  reportBucketReady ??= (async () => {
    const { data: buckets, error: listError } = await supabaseAdmin.storage.listBuckets();
    if (listError) throw new Error(listError.message);
    if (buckets.some((bucket) => bucket.name === REPORT_BUCKET)) return;

    const { error: createError } = await supabaseAdmin.storage.createBucket(REPORT_BUCKET, {
      public: false,
      fileSizeLimit: '10MB',
      allowedMimeTypes: ['text/csv', 'application/csv', 'text/plain'],
    });
    // A concurrent creator (another instance) winning the race is fine.
    if (createError && !/already exists/i.test(createError.message)) {
      throw new Error(createError.message);
    }
  })().catch((err) => {
    reportBucketReady = null;
    throw err;
  });
  return reportBucketReady;
};

type ReportExportRow = {
  id: number;
  report_type: string;
  filters: unknown;
  status: string | null;
  file_url: string | null;
  generated_at: string | null;
};

const fetchFinancialRows = async (filters: unknown) => {
  let query = supabase
    .from('payment_requests')
    .select('id,user_id,plan_id,amount,currency,method,status,trx_id,sender_number,coupon_code,created_at,updated_at')
    .order('created_at', { ascending: false })
    .limit(REPORT_MAX_ROWS);
  const range = parseReportRange(filters);
  if (range) query = query.gte('created_at', range.fromIso).lt('created_at', range.toIso);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
};

const fetchUserActivityRows = async (filters: unknown) => {
  let profileQuery = supabase
    .from('profiles')
    .select('id,full_name,email,account_status,subscription_status,total_xp,current_streak,created_at,last_active_at')
    .order('created_at', { ascending: false })
    .limit(REPORT_MAX_ROWS);
  const range = parseReportRange(filters);
  if (range) profileQuery = profileQuery.gte('created_at', range.fromIso).lt('created_at', range.toIso);
  const { data: profiles, error } = await profileQuery;
  if (error) throw new Error(error.message);
  if (!profiles?.length) return [];

  // Aggregate daily activity per user. Chunked `.in()` lookups keep the
  // request URL bounded, and a failed chunk degrades to zero-filled totals
  // rather than failing the whole export.
  const totals = new Map<string, { active_days: number; exams_taken: number; study_time_minutes: number; xp_earned: number }>();
  const userIds = profiles.map((profile) => profile.id).filter(Boolean) as string[];
  for (let i = 0; i < userIds.length; i += 500) {
    const chunk = userIds.slice(i, i + 500);
    const { data: activity } = await supabase
      .from('user_daily_activities')
      .select('user_id,exams_taken,study_time_minutes,xp_earned')
      .in('user_id', chunk);
    for (const row of activity ?? []) {
      const agg = totals.get(row.user_id) ?? { active_days: 0, exams_taken: 0, study_time_minutes: 0, xp_earned: 0 };
      agg.active_days += 1;
      agg.exams_taken += row.exams_taken ?? 0;
      agg.study_time_minutes += row.study_time_minutes ?? 0;
      agg.xp_earned += row.xp_earned ?? 0;
      totals.set(row.user_id, agg);
    }
  }

  return profiles.map((profile) => ({
    user_id: profile.id,
    full_name: profile.full_name,
    email: profile.email,
    account_status: profile.account_status,
    subscription_status: profile.subscription_status,
    total_xp: profile.total_xp,
    current_streak: profile.current_streak,
    created_at: profile.created_at,
    last_active_at: profile.last_active_at,
    ...(totals.get(profile.id) ?? { active_days: 0, exams_taken: 0, study_time_minutes: 0, xp_earned: 0 }),
  }));
};

/**
 * Generates the CSV for one export row and moves it to a terminal status.
 * Failures are recorded on the row (`failed`) and rethrown so the caller can
 * log; fire-and-forget callers attach their own catch.
 */
export const processReportExport = async (
  reportId: number,
  reportType: ReportType,
  filters: unknown
): Promise<void> => {
  if (reportsInFlight.has(reportId)) return;
  reportsInFlight.add(reportId);
  try {
    await ensureReportBucket();

    await supabaseAdmin
      .from('report_exports')
      .update({ status: 'processing' })
      .eq('id', reportId);

    const csv =
      reportType === 'financial'
        ? buildFinancialCsv(await fetchFinancialRows(filters))
        : buildUserActivityCsv(await fetchUserActivityRows(filters));

    const objectPath = reportObjectPath(reportType, reportId);
    const { error: uploadError } = await supabaseAdmin.storage
      .from(REPORT_BUCKET)
      .upload(objectPath, Buffer.from(csv, 'utf8'), {
        contentType: 'text/csv',
        upsert: true,
        cacheControl: '0',
      });
    if (uploadError) throw new Error(uploadError.message);

    const { error: updateError } = await supabaseAdmin
      .from('report_exports')
      .update({ status: 'completed', file_url: objectPath, generated_at: new Date().toISOString() })
      .eq('id', reportId);
    if (updateError) throw new Error(updateError.message);
  } catch (err) {
    console.error(`[enterprise] report export ${reportId} failed:`, err);
    try {
      await supabaseAdmin
        .from('report_exports')
        .update({ status: 'failed' })
        .eq('id', reportId);
    } catch {
      // Best effort: recording the failure must not mask the original error.
    }
    throw err;
  } finally {
    reportsInFlight.delete(reportId);
  }
};

const queueReportGeneration = (row: ReportExportRow): void => {
  const reportType = normalizeReportType(row.report_type);
  if (!reportType) return;
  void processReportExport(row.id, reportType, row.filters).catch(() => undefined);
};

export const fetchReports = async () => {
  const { data, error } = await supabase.from('report_exports').select('*').order('generated_at', { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ReportExportRow[];

  // Self-heal rows left `pending`/`processing` before generation existed (or
  // by a crashed run): listing the exports re-queues them instead of
  // stranding them. The in-flight guard in processReportExport makes this
  // safe to call on every poll. Rows already marked `failed` (e.g. by the
  // missing-bucket bug) get exactly one retry per process/deploy, so a fix
  // landing in a deploy revives them without looping forever if they fail
  // again.
  for (const row of rows) {
    if (row.status === 'pending' || row.status === 'processing') {
      queueReportGeneration(row);
    } else if (row.status === 'failed' && !failedReportRetriesAttempted.has(row.id)) {
      failedReportRetriesAttempted.add(row.id);
      queueReportGeneration(row);
    }
  }

  // `file_url` holds a Storage path; hand the client a signed URL per row.
  return Promise.all(
    rows.map(async (row) => {
      if (!row.file_url || row.file_url.startsWith('http')) return row;
      const { data: signed } = await supabaseAdmin.storage
        .from(REPORT_BUCKET)
        .createSignedUrl(row.file_url, REPORT_SIGNED_URL_TTL_SECONDS);
      return { ...row, file_url: signed?.signedUrl ?? null };
    })
  );
};

export const createNewReportRequest = async (report_type: string, filters: any, requestedBy: string) => {
  const reportType = normalizeReportType(report_type);
  if (!reportType) throw new Error(`Unsupported report type: ${String(report_type)}`);

  const { data, error } = await supabase.from('report_exports').insert([{
    report_type: reportType, filters: filters ?? {}, requested_by: requestedBy, status: 'pending',
  }]).select().single();
  if (error) throw new Error(error.message);

  queueReportGeneration(data as ReportExportRow);
  return data;
};

// ==========================================
// 5. Report-export allowlist (super-admin managed)
// ==========================================
// Financial/user-activity exports are sensitive, so besides the super admin
// only individually selected admin/moderator accounts may generate or
// download them. The grant list lives in app_configs and is re-read on every
// check, so revoking a grant takes effect immediately.

export const fetchReportGrants = async (): Promise<ReportGrant[]> => {
  const { data, error } = await supabaseAdmin
    .from('app_configs')
    .select('value')
    .eq('key', REPORT_GRANTS_CONFIG_KEY)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return parseReportGrants(data?.value);
};

export const hasReportGrant = async (userId: string): Promise<boolean> =>
  isReportExporter(await fetchReportGrants(), userId);

/** Staff rows eligible for a grant, annotated with their current grant state. */
export const fetchReportGrantStaff = async () => {
  const [staff, grants] = await Promise.all([fetchStaffList(), fetchReportGrants()]);
  const grantedIds = new Set(grants.map((grant) => grant.user_id));
  return staff
    .filter((member: any) => member.role === 'admin' || member.role === 'moderator')
    .map((member: any) => ({
      ...member,
      can_export_report: grantedIds.has(member.user_id),
    }));
};

export const setReportGrant = async (
  targetUserId: string,
  granted: boolean,
  grantedBy: string
): Promise<ReportGrant[]> => {
  // Only accounts that currently hold an active admin/moderator role can be
  // selected; anything else (students, editors, unknown ids) is rejected so
  // a stale or mistyped id can never silently widen access.
  const { data: roleRow, error: roleError } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', targetUserId)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (roleError) throw new Error(roleError.message);
  if (roleRow?.role !== 'admin' && roleRow?.role !== 'moderator') {
    throw new Error('Only admin or moderator accounts can be granted report export rights');
  }

  const grants = await fetchReportGrants();
  const next = granted
    ? upsertReportGrant(grants, {
        user_id: targetUserId,
        granted_by: grantedBy,
        granted_at: new Date().toISOString(),
      })
    : removeReportGrant(grants, targetUserId);

  const { error } = await supabaseAdmin
    .from('app_configs')
    .upsert({ key: REPORT_GRANTS_CONFIG_KEY, value: next });
  if (error) throw new Error(error.message);
  return next;
};
