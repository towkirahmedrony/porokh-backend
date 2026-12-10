import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import * as enterpriseService from './enterprise.service';

export const getStaffList = catchAsync(async (req: Request, res: Response) => {
  const staff = await enterpriseService.fetchStaffList();
  sendResponse(res, { statusCode: 200, success: true, message: 'Staff list retrieved successfully', data: staff });
});

export const assignStaffRole = catchAsync(async (req: Request, res: Response) => {
  const { email, role } = req.body;
  const result = await enterpriseService.assignRoleToUser(email, role, (req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Staff role assigned successfully', data: result });
});

export const removeStaffAccess = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  await enterpriseService.revokeStaffAccess(id, (req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Staff access revoked successfully' });
});

export const getPermissions = catchAsync(async (req: Request, res: Response) => {
  const permissions = await enterpriseService.fetchPermissions();
  sendResponse(res, { statusCode: 200, success: true, message: 'Permissions retrieved successfully', data: permissions });
});

export const togglePermission = catchAsync(async (req: Request, res: Response) => {
  const { permId, role } = req.body;
  const updated = await enterpriseService.toggleRolePermission(permId, role, (req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Permission toggled successfully', data: updated });
});

export const getActiveSessions = catchAsync(async (req: Request, res: Response) => {
  const sessions = await enterpriseService.fetchActiveSessions((req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Active sessions retrieved', data: sessions });
});

export const revokeSession = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  await enterpriseService.revokeAdminSession(id, (req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Session revoked successfully' });
});

export const getSecurityAuditLogs = catchAsync(async (req: Request, res: Response) => {
  const logs = await enterpriseService.fetchSecurityLogs((req as any).accessToken);
  sendResponse(res, { statusCode: 200, success: true, message: 'Security audit logs retrieved', data: logs });
});

export const getFeatureFlags = catchAsync(async (req: Request, res: Response) => {
  const flags = await enterpriseService.fetchFeatureFlags();
  sendResponse(res, { statusCode: 200, success: true, message: 'Feature flags retrieved', data: flags });
});

export const getMyFeatureFlags = catchAsync(async (req: Request, res: Response) => {
  const flags = await enterpriseService.fetchMyFeatureFlags((req as any).user.id);
  sendResponse(res, { statusCode: 200, success: true, message: 'Feature flags evaluated', data: flags });
});

export const createFeatureFlag = catchAsync(async (req: Request, res: Response) => {
  const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim().toLowerCase() : '';
  const { rules, is_enabled } = req.body ?? {};
  if (!/^[a-z][a-z0-9_]*$/.test(rawKey)) {
    return sendResponse(res, {
      statusCode: 400, success: false,
      message: 'Flag key must use lowercase letters, numbers and underscores only, starting with a letter',
    });
  }
  if (rules != null && (typeof rules !== 'object' || Array.isArray(rules))) {
    return sendResponse(res, { statusCode: 400, success: false, message: 'Targeting rules must be a JSON object' });
  }
  if (is_enabled != null && typeof is_enabled !== 'boolean') {
    return sendResponse(res, { statusCode: 400, success: false, message: 'is_enabled must be true or false' });
  }
  try {
    const flag = await enterpriseService.createFeatureFlag(rawKey, rules ?? {}, is_enabled ?? false);
    return sendResponse(res, { statusCode: 201, success: true, message: 'Feature flag created', data: flag });
  } catch (err) {
    if (err instanceof Error && /already exists/.test(err.message)) {
      return sendResponse(res, { statusCode: 409, success: false, message: err.message });
    }
    throw err;
  }
});

export const toggleFeatureFlag = catchAsync(async (req: Request, res: Response) => {
  const { key } = req.params;
  const { is_enabled } = req.body;
  const flag = await enterpriseService.updateFeatureFlag(key, is_enabled);
  sendResponse(res, { statusCode: 200, success: true, message: 'Feature flag updated', data: flag });
});

export const getReports = catchAsync(async (req: Request, res: Response) => {
  const reports = await enterpriseService.fetchReports();
  sendResponse(res, { statusCode: 200, success: true, message: 'Reports retrieved successfully', data: reports });
});

export const getReportGrants = catchAsync(async (req: Request, res: Response) => {
  const staff = await enterpriseService.fetchReportGrantStaff();
  sendResponse(res, { statusCode: 200, success: true, message: 'Report export grants retrieved successfully', data: staff });
});

export const updateReportGrant = catchAsync(async (req: Request, res: Response) => {
  const { user_id: userId, granted } = req.body ?? {};
  if (typeof userId !== 'string' || !userId.trim() || typeof granted !== 'boolean') {
    return sendResponse(res, { statusCode: 400, success: false, message: 'user_id (string) and granted (boolean) are required' });
  }
  const grantedBy = (req as any).user?.id;
  try {
    await enterpriseService.setReportGrant(userId.trim(), granted, grantedBy);
  } catch (err) {
    return sendResponse(res, {
      statusCode: 400,
      success: false,
      message: err instanceof Error ? err.message : 'Failed to update report export grant',
    });
  }
  const staff = await enterpriseService.fetchReportGrantStaff();
  sendResponse(res, { statusCode: 200, success: true, message: 'Report export grant updated successfully', data: staff });
});

export const requestReport = catchAsync(async (req: Request, res: Response) => {
  const { report_type, filters } = req.body;
  // user object is expected to be attached by requireAuth middleware
  const requestedBy = (req as any).user?.id; 
  const report = await enterpriseService.createNewReportRequest(report_type, filters, requestedBy);
  sendResponse(res, { statusCode: 201, success: true, message: 'Report generation requested', data: report });
});
