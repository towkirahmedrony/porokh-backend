import { Router } from 'express';
import { getActivity, getAnalytics, getBundle, getHealth, getOverview } from './dashboard.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requirePermission } from '../../middlewares/requirePermission';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Staff roles may reach this router; the analytics permission (checked
// against role_permissions) decides who actually sees aggregates, and the
// audit feed additionally requires the audit-log permission so a limited
// staff account never sees another account's trail.
router.use(
  requireAuth,
  rbacGuard([...STAFF_ROLES]),
  requirePermission(PERMISSIONS.ANALYTICS_READ)
);

router.get('/bundle', getBundle);
router.get('/overview', getOverview);
// Kept for older admin builds that still call the original stats path.
router.get('/stats', getOverview);
router.get('/analytics', getAnalytics);
router.get('/health', getHealth);
router.get('/activity', requirePermission(PERMISSIONS.AUDIT_LOGS_READ), getActivity);

export default router;
