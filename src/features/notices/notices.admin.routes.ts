import { Router } from 'express';
import * as NoticeAdminController from './notices.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Same admin surface as the existing notifications admin routes.
router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

router.get('/', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NoticeAdminController.listNotices);
router.post('/', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.createNotice);
router.get('/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'read'), NoticeAdminController.getNotice);
router.put('/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.updateNotice);
router.post('/:id/publish', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.publishNotice);
router.post('/:id/expire', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.expireNotice);
router.patch('/:id/status', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.setNoticeStatus);
router.delete('/:id', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), NoticeAdminController.deleteNotice);

export default router;
