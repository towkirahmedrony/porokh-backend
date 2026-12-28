import { Request, Response, NextFunction } from 'express';
import { supabase } from '../config/supabase';
import sendResponse from '../lib/utils/response';
import { isCanonicalRole, roleCanAccessRoute } from './authorization';
import { createUserSupabaseClient } from '../config/userSupabase';
import { getCachedRole, setCachedRole } from './roleCache';

interface AuthReq extends Request {
  user?: {
    id: string;
  };
}

export const rbacGuard = (allowedRoles: string[]) => {
  return async (req: AuthReq, res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.user.id) {
        return sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized: User not found in request' });
      }

      const userId = req.user.id;

      // The active role is cached for a few seconds (see roleCache.ts). A miss
      // performs the same read as before, and only a recognised role is cached,
      // so a failed or empty lookup never becomes an authorization decision.
      const cachedRole = getCachedRole(userId);
      let role: string;

      if (cachedRole) {
        role = cachedRole;
      } else {
        // 🚀 আপডেট: .single() এর বদলে limit(1).maybeSingle() দেওয়া হলো যাতে একাধিক রো থাকলেও ক্র্যাশ না করে
        const { data: userRole, error } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', userId)
          .eq('is_active', true)
          .order('created_at', { ascending: false }) // একাধিক রোল থাকলে লেটেস্ট রোলটি নেবে
          .limit(1)
          .maybeSingle();

        // Database error handling with specific log
        if (error) {
          console.error('[RBAC Guard] Supabase DB Error:', error.message || error);
          return sendResponse(res, { statusCode: 500, success: false, message: 'Internal Server Error: Database query failed' });
        }

        // Role not found checking
        if (!userRole || !userRole.role) {
          console.warn('[RBAC Guard] No active role found');
          return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden: Insufficient permissions or role not found' });
        }

        role = userRole.role;

        if (isCanonicalRole(role)) setCachedRole(userId, role);
      }

      if (!isCanonicalRole(role)) {
        console.error('[RBAC Guard] Unsupported role value; denying access');
        return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden: Unsupported role' });
      }

      // Check if the user's role is in the list of allowed roles
      if (!roleCanAccessRoute(role, allowedRoles)) {
        console.warn('[RBAC Guard] Role not authorized for this route');
        return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden: Insufficient permissions' });
      }

      // Attach the verified role so downstream handlers can make
      // role-dependent decisions (for example the question review workflow)
      // without trusting a role supplied by the client.
      req.userRole = role;

      if (role !== 'student') {
        // `requireAuth` verified the account status for this same request, so
        // reuse it instead of paying for a second `profiles` read. When the
        // guard runs without that context the read still happens: the check is
        // never skipped, only its duplicate is removed.
        let accountStatus: string | null | undefined = req.authAccount?.accountStatus;

        if (accountStatus === undefined) {
          const { data: profile, error: profileError } = await supabase
            .from('profiles').select('account_status').eq('id', userId).maybeSingle();
          if (profileError) {
            console.error('[RBAC Guard] Account status verification unavailable');
            return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
          }
          if (!profile) {
            return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden: Account unavailable' });
          }
          accountStatus = profile.account_status;
        }

        if (accountStatus !== 'active') {
          return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden: Account unavailable' });
        }
      }

      if (role === 'admin' || role === 'super_admin') {
        if (!req.authSessionId || !req.accessToken) {
          return sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized: Session unavailable' });
        }

        // The second factor is a server-side decision. An account with 2FA
        // enabled may only use a staff session the backend proved with a TOTP
        // (or a trusted-device login); a password-granted Supabase session on
        // its own is not enough.
        const { data: securityProfile, error: securityError } = await supabase
          .from('profiles').select('is_2fa_enabled').eq('id', userId).maybeSingle();
        if (securityError) {
          console.error('[RBAC Guard] 2FA state unavailable');
          return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
        }
        const twoFactorRequired = securityProfile?.is_2fa_enabled === true;

        const sessions = (supabase as any).from('admin_auth_sessions');
        // two_factor_verified_at arrives with the 2FA enforcement migration.
        // Until it is applied the session is still read (so non-2FA accounts
        // keep working) but a 2FA-enabled account is denied: fail closed.
        const readSessionRow = async (): Promise<{ row: any; verifiedAt: string | null; error: any }> => {
          const withColumn = await sessions
            .select('id,user_id,revoked_at,two_factor_verified_at')
            .eq('auth_session_id', req.authSessionId)
            .maybeSingle();
          if (withColumn.error && (withColumn.error.code === '42703' || withColumn.error.code === 'PGRST204')) {
            const legacy = await sessions
              .select('id,user_id,revoked_at')
              .eq('auth_session_id', req.authSessionId)
              .maybeSingle();
            return { row: legacy.data, verifiedAt: null, error: legacy.error };
          }
          return {
            row: withColumn.data,
            verifiedAt: (withColumn.data as any)?.two_factor_verified_at ?? null,
            error: withColumn.error,
          };
        };

        let current = await readSessionRow();
        if (current.error) {
          console.error('[RBAC Guard] Session verification unavailable');
          return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
        }

        if (!current.row) {
          if (twoFactorRequired) {
            return sendResponse(res, { statusCode: 401, success: false, message: 'Two-factor verification required' });
          }
          // Staff without 2FA keep the password-only policy. The RPC records
          // the session and itself refuses when the account requires 2FA.
          const { error: registerError } = await createUserSupabaseClient(req.accessToken).rpc('register_admin_auth_session');
          if (registerError) {
            console.error('[RBAC Guard] Session registration failed');
            return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
          }
          current = await readSessionRow();
        }

        const appSession = current.row;
        if (current.error || !appSession || appSession.user_id !== userId || appSession.revoked_at) {
          return sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized: Session revoked or invalid' });
        }

        if (twoFactorRequired && !current.verifiedAt) {
          return sendResponse(res, { statusCode: 401, success: false, message: 'Two-factor verification required' });
        }
      }

      // If authorized, proceed to the next middleware/controller
      next();
    } catch {
      console.error('[RBAC Guard] Authorization verification failed');
      return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
    }
  };
};

export default rbacGuard;
