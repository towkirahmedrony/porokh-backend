import { Router } from 'express';
import * as enterpriseController from './enterprise.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import rbacGuard from '../../middlewares/rbacGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';
import { requireStaffAccess, requireStaffAccessRowOnly } from '../../middlewares/staffAccessGuard';
import { requireReportExporter } from '../../middlewares/requireReportExporter';

const router = Router();

// Report exports deliberately live OUTSIDE the admin-only router guard
// below: a moderator selected by a super admin must be able to use them,
// while everyone else is stopped by requireReportExporter (super admins
// always pass; selected admins/moderators pass; nobody else does). The
// route is registered before the router.use() below so the admin-only
// chain does not run for it.
const reportAccess = [requireAuth, rbacGuard(['admin', 'moderator', 'super_admin']), requireReportExporter];
const envRead = requireStaffAccess(PERMISSIONS.ENTERPRISE_MANAGE, 'read');
const envWrite = requireStaffAccess(PERMISSIONS.ENTERPRISE_MANAGE, 'write');
const settingsRead = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read');
const settingsWrite = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write');
const rowRead = requireStaffAccessRowOnly('read');
const rowWrite = requireStaffAccessRowOnly('write');
router.get('/reports', ...reportAccess, rowRead, enterpriseController.getReports);
router.post('/reports/request', ...reportAccess, rowWrite, enterpriseController.requestReport);

// Student-facing flag check: any signed-in student may ask which flags are
// on for them. Registered before the admin-only guard below, like reports;
// the payload is already evaluated per student, so it leaks no rules.
router.get('/feature-flags/me', requireAuth, enterpriseController.getMyFeatureFlags);

// Staff activity monitoring: any staff client may record its own page views /
// actions (identity is derived server-side). The summary is super-admin only
// and registered before the enterprise chain like the routes above.
router.post(
  '/staff-activity',
  requireAuth,
  rbacGuard([...STAFF_ROLES]),
  rowRead,
  enterpriseController.recordMyStaffActivity,
);
router.get(
  '/staff-activity/summary',
  requireAuth,
  rbacGuard(['super_admin']),
  envRead,
  enterpriseController.getStaffActivitySummary,
);

router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

router.get('/staff', envRead, enterpriseController.getStaffList);
router.post('/staff/assign', requireStaffAccess(PERMISSIONS.ROLE_ASSIGN_STAFF, 'write'), enterpriseController.assignStaffRole);
router.delete('/staff/:id', requireStaffAccess(PERMISSIONS.ROLE_ASSIGN_STAFF, 'write'), enterpriseController.removeStaffAccess);
router.get('/permissions', envRead, enterpriseController.getPermissions);
router.post('/permissions/toggle', rbacGuard(['super_admin']), envWrite, enterpriseController.togglePermission);
router.get('/sessions', rbacGuard(['super_admin']), envRead, enterpriseController.getActiveSessions);
router.delete('/sessions/:id', rbacGuard(['super_admin']), envWrite, enterpriseController.revokeSession);
router.get('/audit-logs', rbacGuard(['super_admin']), envRead, enterpriseController.getSecurityAuditLogs);
router.get('/feature-flags', settingsRead, enterpriseController.getFeatureFlags);
router.post('/feature-flags', settingsWrite, enterpriseController.createFeatureFlag);
router.put('/feature-flags/:key', settingsWrite, enterpriseController.toggleFeatureFlag);
// Allowlist management: super admin only, on top of the chain above.
router.get('/reports/grants', rbacGuard(['super_admin']), envRead, enterpriseController.getReportGrants);
router.put('/reports/grants', rbacGuard(['super_admin']), envWrite, enterpriseController.updateReportGrant);

export default router;
