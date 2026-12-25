import { Router } from 'express';
import {
  adjustBalance,
  assignRole,
  exportUsers,
  forceLogout,
  getRiskAccount,
  getRiskAccounts,
  getRoleAuditLog,
  getRoles,
  getUser360,
  getUsersList,
  updateAccountStatus,
} from './users.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

router.use(requireAuth);
router.use(rbacGuard([...STAFF_ROLES]));

/**
 * Order matters: the literal paths are declared before `/:userId/...` so a user
 * whose id happened to be "export" could never shadow them.
 */
router.get('/', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getUsersList);
router.get('/export', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), exportUsers);
router.get('/security/risk', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getRiskAccounts);
router.get('/security/risk/:userId', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getRiskAccount);
router.get('/roles', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getRoles);
router.get('/roles/audit', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getRoleAuditLog);

router.get('/:userId/360', requireStaffAccess(PERMISSIONS.USER_READ, 'read'), getUser360);

router.post('/:userId/status', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), updateAccountStatus);
router.post('/:userId/force-logout', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), forceLogout);
router.post('/:userId/adjust-balance', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), adjustBalance);
router.post('/:userId/role', requireStaffAccess(PERMISSIONS.ROLE_ASSIGN_STAFF, 'write'), assignRole);

export default router;
