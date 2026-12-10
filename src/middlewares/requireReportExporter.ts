import { NextFunction, Request, Response } from 'express';
import sendResponse from '../lib/utils/response';
import { hasReportGrant } from '../features/enterprise/enterprise.service';

/**
 * Report-export gate. Run AFTER rbacGuard (which resolves `req.userRole`).
 *
 * Super admins always pass. Admins/moderators pass only when a super admin
 * has individually selected them in the report-export allowlist. The list is
 * re-read from the database on every request, so revocation is immediate,
 * and any lookup failure fails closed (503/403) rather than letting the
 * export through.
 */
export const requireReportExporter = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user?.id as string | undefined;
    const role = (req as any).userRole as string | undefined;
    if (!userId || !role) {
      return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden' });
    }
    if (role === 'super_admin') return next();
    if (role !== 'admin' && role !== 'moderator') {
      return sendResponse(res, { statusCode: 403, success: false, message: 'Forbidden' });
    }

    let granted: boolean;
    try {
      granted = await hasReportGrant(userId);
    } catch {
      console.error('[ReportExporter Guard] Allowlist lookup unavailable');
      return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
    }
    if (!granted) {
      return sendResponse(res, {
        statusCode: 403,
        success: false,
        message: 'Report access is restricted to admins/moderators selected by a super admin',
      });
    }
    return next();
  } catch {
    return sendResponse(res, { statusCode: 503, success: false, message: 'Authorization unavailable' });
  }
};
