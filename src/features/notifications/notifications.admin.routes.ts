import { Router } from 'express';
import * as NotificationAdminController from './notifications.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Every notification admin surface uses the existing Porokh RBAC: an admin
// (or super admin) role plus the staff-management permission. No parallel
// authorization system is introduced.
router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

// Dashboard
router.get('/stats', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NotificationAdminController.getStats);
router.post('/audience/preview', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NotificationAdminController.previewAudience);

// Notifications (called campaigns by the existing admin panel)
router.get('/campaigns', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NotificationAdminController.listCampaigns);
router.post('/campaigns', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.createCampaign);
router.get('/campaigns/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NotificationAdminController.getCampaign);
router.put('/campaigns/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.updateCampaign);
router.patch('/campaigns/:id/cancel', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.cancelCampaign);
router.post('/campaigns/:id/send', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.sendCampaign);
router.post('/campaigns/:id/retry', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.retryCampaign);
router.delete('/campaigns/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NotificationAdminController.deleteCampaign);

export default router;
