import { Router } from 'express';
import * as AdminProfileController from './profile.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

router.use(requireAuth);
router.use(rbacGuard([...STAFF_ROLES]));

// Identity & Theme
router.get('/identity', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), AdminProfileController.getIdentity);
router.patch('/identity', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), AdminProfileController.updateIdentity);
router.patch('/identity/theme', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), AdminProfileController.updateTheme); // নতুন রাউট

// Performance
router.get('/performance', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), AdminProfileController.getPerformance);

// Security
router.get('/security', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), AdminProfileController.getSecurityDetails);
router.patch('/security/2fa', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), AdminProfileController.toggle2FA);
router.delete('/security/trusted-devices/:sessionId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), AdminProfileController.removeTrustedDevice);

// Permissions & Audits
router.get('/permissions', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), AdminProfileController.getPermissions);
router.get('/audits', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), AdminProfileController.getAuditTrail);

export default router;
