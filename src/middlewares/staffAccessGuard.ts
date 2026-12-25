import { NextFunction, Request, Response } from 'express';
import { supabase } from '../config/supabase';
import type { Permission } from './authorization';

export type StaffAccessMode = 'read' | 'write';

interface StaffAuthRequest extends Request {
  user?: { id: string };
  userRole?: string;
  accessToken?: string;
}

/**
 * Writes a blocked write attempt to the security audit trail. The service role
 * cannot insert into `security_audit_logs` directly (inserts are revoked and
 * only the SECURITY DEFINER helpers write there), so we fall back to
 * `audit_logs`, whose insert trigger mirrors the event into
 * `security_audit_logs`. Never throws: a logging failure must not turn a 403
 * into a 500.
 */
const recordBlockedWrite = async (
  req: StaffAuthRequest,
  permission: Permission,
  code: 'READ_ONLY_ACCESS' | 'PERMISSION_DENIED',
): Promise<void> => {
  const actorId = req.user?.id;
  if (!actorId) return;
  const payload = {
    actor_user_id: actorId,
    target_user_id: actorId,
    action: 'staff_access.write_blocked',
    resource_type: 'staff_route',
    resource_id: permission,
    outcome: 'denied' as const,
    new_values: {
      permission,
      method: req.method,
      path: req.originalUrl,
      code,
      role: req.userRole ?? null,
    },
  };

  try {
    const direct = await supabase.from('security_audit_logs').insert([payload]);
    if (!direct.error) return;
  } catch {
    // fall through to the audit_logs mirror
  }

  try {
    await supabase.from('audit_logs').insert([{
      user_id: actorId,
      action: 'staff_access.write_blocked',
      target_table: 'staff_route',
      target_id: permission,
      details: { method: req.method, path: req.originalUrl, code, role: req.userRole ?? null },
    }]);
  } catch {
    console.error('[staff-access] blocked write could not be audited');
  }
};

/**
 * The single server-side access check for every staff route.
 *
 * The service-role client bypasses RLS, so each staff route must declare the
 * permission it needs and whether the route reads or writes. A route with no
 * declaration never reaches its handler. Decisions are never cached and the
 * guard fails closed (503) when the check itself cannot be completed.
 */
export const requireStaffAccess = (permission: Permission, mode: StaffAccessMode) =>
  async function staffAccessGuard(req: StaffAuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized', data: null });
      }

      const check = async (write: boolean) => {
        const { data, error } = await supabase.rpc('staff_access_allows', {
          p_user_id: userId,
          p_action: permission,
          p_write: write,
        });
        if (error) throw error;
        return data === true;
      };

      if (await check(mode === 'write')) return next();

      let code: 'READ_ONLY_ACCESS' | 'PERMISSION_DENIED' = 'PERMISSION_DENIED';
      if (mode === 'write') {
        // The write was blocked. If the caller can still read this permission,
        // the block came from read-only mode (or its temporary override
        // expiring); otherwise they never had the permission at all.
        if (await check(false)) code = 'READ_ONLY_ACCESS';
        await recordBlockedWrite(req, permission, code);
      }

      const message =
        code === 'READ_ONLY_ACCESS'
          ? 'Read-only mode: this action is blocked'
          : 'Forbidden: permission denied';

      return res.status(403).json({ success: false, message, data: null, code });
    } catch {
      console.error('[staff-access] access check unavailable');
      return res.status(503).json({ success: false, message: 'Authorization unavailable', data: null });
    }
  };

/**
 * Read-only enforcement for staff routes whose authority is already decided by
 * another guard (an allowlist or a role check) rather than a single canonical
 * permission. It still fails closed and never caches. Denied-permission
 * toggles do not apply here because the route has no single permission action;
 * full read-only mode does.
 */
export const requireStaffAccessRowOnly = (mode: StaffAccessMode) =>
  async function staffAccessRowGuard(req: StaffAuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Unauthorized', data: null });
      }
      if (mode !== 'write') return next();

      const { data, error } = await supabase
        .from('staff_access_controls')
        .select('access_mode, write_until')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        console.error('[staff-access] access row lookup unavailable');
        return res.status(503).json({ success: false, message: 'Authorization unavailable', data: null });
      }

      if (data && data.access_mode === 'read_only') {
        const until = data.write_until ? Date.parse(data.write_until) : null;
        if (!until || until <= Date.now()) {
          await recordBlockedWrite(req, 'settings.manage' as Permission, 'READ_ONLY_ACCESS');
          return res.status(403).json({
            success: false,
            message: 'Read-only mode: this action is blocked',
            data: null,
            code: 'READ_ONLY_ACCESS',
          });
        }
      }
      return next();
    } catch {
      console.error('[staff-access] access row lookup failed');
      return res.status(503).json({ success: false, message: 'Authorization unavailable', data: null });
    }
  };

export default requireStaffAccess;
