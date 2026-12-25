import { Router } from 'express';
import * as SupportAdminController from './support.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

router.get('/', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), SupportAdminController.listTickets);
router.get('/stats', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), SupportAdminController.getStats);
router.get('/agents', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), SupportAdminController.listAgents);
router.get('/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), SupportAdminController.getTicket);
router.post('/:id/replies', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), SupportAdminController.replyToTicket);
router.patch('/:id/status', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), SupportAdminController.updateStatus);
router.patch('/:id/priority', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), SupportAdminController.updatePriority);
router.patch('/:id/assignment', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), SupportAdminController.updateAssignment);

export default router;
