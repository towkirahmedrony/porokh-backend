import { Router } from 'express';
import { getActivity, getAnalytics, getBundle, getHealth, getOverview } from './dashboard.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Staff roles may reach this router; the analytics permission (checked
// against role_permissions) decides who actually sees aggregates, and the
// audit feed additionally requires the audit-log permission so a limited
// staff account never sees another account's trail.
router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

router.get('/bundle', requireStaffAccess(PERMISSIONS.ANALYTICS_READ, 'read'), getBundle);
router.get('/overview', requireStaffAccess(PERMISSIONS.ANALYTICS_READ, 'read'), getOverview);
// Kept for older admin builds that still call the original stats path.
router.get('/stats', requireStaffAccess(PERMISSIONS.ANALYTICS_READ, 'read'), getOverview);
router.get('/analytics', requireStaffAccess(PERMISSIONS.ANALYTICS_READ, 'read'), getAnalytics);
router.get('/health', requireStaffAccess(PERMISSIONS.ANALYTICS_READ, 'read'), getHealth);
router.get('/activity', requireStaffAccess(PERMISSIONS.AUDIT_LOGS_READ, 'read'), getActivity);

export default router;
