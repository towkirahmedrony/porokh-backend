import { supabase } from '../../config/supabase';
import { createUserSupabaseClient } from '../../config/userSupabase';
import { STAFF_ROLES } from '../../middlewares/authorization';

const STAFF_TARGET_ROLES = ['admin', 'moderator', 'editor', 'teacher'] as const;

export interface StaffAccessRow {
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  access_mode: 'full' | 'read_only';
  denied_permissions: string[];
  write_until: string | null;
  reason: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

export class StaffAccessError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'StaffAccessError';
    this.statusCode = statusCode;
  }
}

/**
 * Lists every staff account (admin/moderator/editor/teacher) with its current
 * access state. A staff account without a row in `staff_access_controls` has
 * full access, which is what a missing row means everywhere else.
 */
export const listStaffAccess = async (): Promise<StaffAccessRow[]> => {
  const { data: roles, error: rolesError } = await supabase
    .from('user_roles')
    .select('user_id, role')
    .in('role', [...STAFF_TARGET_ROLES])
    .eq('is_active', true);
  if (rolesError) throw new StaffAccessError('Staff list unavailable', 503);

  const roleByUser = new Map<string, string>();
  for (const row of roles ?? []) {
    const userId = (row as { user_id: string }).user_id;
    const role = (row as { role: string }).role;
    if (!roleByUser.has(userId)) roleByUser.set(userId, role);
  }

  const userIds = [...roleByUser.keys()];
  if (userIds.length === 0) return [];

  const [profilesResult, controlsResult] = await Promise.all([
    supabase.from('profiles').select('id, email, full_name').in('id', userIds),
    supabase
      .from('staff_access_controls')
      .select('user_id, access_mode, denied_permissions, write_until, reason, updated_by, updated_at')
      .in('user_id', userIds),
  ]);
  if (profilesResult.error || controlsResult.error) {
    throw new StaffAccessError('Staff access state unavailable', 503);
  }

  const profileById = new Map<string, { email: string | null; full_name: string | null }>();
  for (const p of profilesResult.data ?? []) {
    const row = p as { id: string; email: string | null; full_name: string | null };
    profileById.set(row.id, { email: row.email, full_name: row.full_name });
  }

  const controlByUser = new Map<string, any>();
  for (const c of controlsResult.data ?? []) {
    controlByUser.set((c as { user_id: string }).user_id, c);
  }

  return userIds.map((userId) => {
    const profile = profileById.get(userId);
    const control = controlByUser.get(userId);
    return {
      user_id: userId,
      email: profile?.email ?? null,
      full_name: profile?.full_name ?? null,
      role: roleByUser.get(userId) ?? 'unknown',
      access_mode: (control?.access_mode as 'full' | 'read_only') ?? 'full',
      denied_permissions: (control?.denied_permissions as string[]) ?? [],
      write_until: (control?.write_until as string | null) ?? null,
      reason: (control?.reason as string | null) ?? null,
      updated_by: (control?.updated_by as string | null) ?? null,
      updated_at: (control?.updated_at as string | null) ?? null,
    };
  });
};

/**
 * Changes a staff member's access through the `set_staff_access` RPC using the
 * super admin's own JWT, never the service key: the function re-checks the
 * caller's super_admin role and writes the audit log itself.
 */
export const updateStaffAccess = async (
  callerToken: string,
  targetUserId: string,
  input: {
    access_mode?: 'full' | 'read_only';
    denied_permissions?: string[];
    write_until?: string | null;
    reason?: string;
  },
) => {
  const accessMode = input.access_mode;
  if (accessMode !== 'full' && accessMode !== 'read_only') {
    throw new StaffAccessError('access_mode must be "full" or "read_only"', 400);
  }
  const reason = (input.reason ?? '').trim();
  if (reason.length < 3) {
    throw new StaffAccessError('A reason of at least 3 characters is required', 400);
  }
  const writeUntil = input.write_until ?? null;
  if (accessMode === 'full' && writeUntil) {
    throw new StaffAccessError('write_until is only allowed with read_only', 400);
  }
  const denied = Array.isArray(input.denied_permissions) ? input.denied_permissions : [];

  const client = createUserSupabaseClient(callerToken);
  const { data, error } = await client.rpc('set_staff_access', {
    p_target_user_id: targetUserId,
    p_access_mode: accessMode,
    p_denied_permissions: denied,
    p_write_until: writeUntil,
    p_reason: reason,
  });

  if (error) {
    const message = error.message ?? '';
    if (/reason/i.test(message) || /access mode/i.test(message) || /write_until/i.test(message)) {
      throw new StaffAccessError(message, 400);
    }
    if (/forbidden|super_admin|policy|permission/i.test(message)) {
      throw new StaffAccessError('Forbidden', 403);
    }
    if (/not a staff/i.test(message)) {
      throw new StaffAccessError(message, 400);
    }
    console.error('[staff-access] update RPC failed');
    throw new StaffAccessError('Staff access update unavailable', 503);
  }

  return data;
};

/** Recent staff-access changes (from security_audit_logs). */
export const staffAccessHistory = async (limit = 100) => {
  const { data, error } = await supabase
    .from('security_audit_logs')
    .select('id, actor_user_id, target_user_id, action, new_values, created_at')
    .eq('action', 'staff_access.updated')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200));
  if (error) throw new StaffAccessError('Staff access history unavailable', 503);
  return data ?? [];
};

export const isStaffTargetRole = (role: string): boolean =>
  (STAFF_TARGET_ROLES as readonly string[]).includes(role);

export { STAFF_ROLES };
