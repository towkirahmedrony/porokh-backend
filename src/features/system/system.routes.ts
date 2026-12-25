import { Router } from 'express';
import * as SystemController from './system.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// ==========================================
// Publicly accessible configurations
// ==========================================
router.get('/home-grids', SystemController.getHomeGrids);
router.get('/theme-config', SystemController.getThemeConfig);
// Published website/OTA identities plus the active update policy.
router.get('/version-status', SystemController.getVersionStatus);

// Optional-cache telemetry: admin-only, snapshot-only, never on /health.
router.get(
  '/cache-stats',
  requireAuth,
  rbacGuard(['admin']),
  requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'),
  SystemController.getCacheStats
);

// সব কনফিগ বা নির্দিষ্ট কী দিয়ে কনফিগ আনা
router.get('/configs', SystemController.getAppConfigs);
router.get('/configs/:key', SystemController.getAppConfigs);

// ==========================================
// Admin guarded routes
// ==========================================
const adminGuard = [requireAuth, rbacGuard([...STAFF_ROLES])];
const settingsRead = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read');
const settingsWrite = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write');

router.post('/request-otp', adminGuard, settingsWrite, SystemController.requestAdminOTP);

router.post('/home-grids', adminGuard, settingsWrite, SystemController.upsertHomeGrid);
router.patch('/home-grids/reorder', adminGuard, settingsWrite, SystemController.reorderHomeGrids);
router.delete('/home-grids/:id', adminGuard, settingsWrite, SystemController.deleteHomeGrid);

// কনফিগ আপডেট (বডি বা URL থেকে কী নিবে)
router.put('/configs', adminGuard, settingsWrite, SystemController.updateAppConfig);
router.post('/configs/:key', adminGuard, settingsWrite, SystemController.updateAppConfig);

// XP Rules specific route
router.put('/xp-rules', adminGuard, settingsWrite, SystemController.updateXPRules);

router.get('/emergency-flags', adminGuard, settingsRead, SystemController.getEmergencyFlags);
router.post('/emergency-flags', adminGuard, settingsWrite, SystemController.createEmergencyFlag);
router.patch('/emergency-flags/:key', adminGuard, settingsWrite, SystemController.toggleEmergencyFlag);

router.get('/support-tickets', adminGuard, settingsRead, SystemController.getSupportTickets);
router.patch('/support-tickets/:id', adminGuard, settingsWrite, SystemController.updateSupportTicket);

router.get('/audit-logs', requireAuth, rbacGuard(['super_admin']), requireStaffAccess(PERMISSIONS.AUDIT_LOGS_READ, 'read'), SystemController.getAuditLogs);

router.get('/alerts', adminGuard, settingsRead, SystemController.getAdminAlerts);
router.patch('/alerts/:id/resolve', adminGuard, settingsWrite, SystemController.resolveAdminAlert);

// Global Notice
router.put('/global-notice', adminGuard, settingsWrite, SystemController.updateGlobalNotice);

export default router;
