import { Router } from 'express';
import * as accessController from './access.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const userAccessRouter = Router();
userAccessRouter.get('/', requireAuth, accessController.getMyAccess);

const adminAccessRouter = Router();
adminAccessRouter.use(requireAuth);
adminAccessRouter.use(rbacGuard([...STAFF_ROLES]));

adminAccessRouter.get('/quotas', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read'), accessController.getQuotas);
adminAccessRouter.patch('/quotas/:feature', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write'), accessController.updateQuota);
adminAccessRouter.get('/grants', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read'), accessController.getGrants);
adminAccessRouter.post('/grants', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write'), accessController.createGrant);
adminAccessRouter.patch('/grants/:id/revoke', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write'), accessController.revokeGrant);
adminAccessRouter.get('/users/search', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read'), accessController.searchUsers);
adminAccessRouter.get('/users/:id/access', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read'), accessController.getUserAccess);
adminAccessRouter.post('/users/:id/usage/reset', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write'), accessController.resetUserUsage);
adminAccessRouter.get('/overview', requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read'), accessController.getOverview);

export const accessRoutes = {
  userAccess: userAccessRouter,
  adminAccess: adminAccessRouter
};
