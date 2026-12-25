import { Router } from 'express';
import * as communityAdminController from './community.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import rbacGuard from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();
router.use(requireAuth);

const reviewGuard = [rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.MODERATION_REVIEW, 'read')];
const actionGuard = [rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.MODERATION_ACTION, 'write')];
const settingsReadGuard = [rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read')];
const settingsWriteGuard = [rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write')];

router.get('/overview', ...reviewGuard, communityAdminController.getOverview);
router.get('/flagged-chats', ...reviewGuard, communityAdminController.getFlaggedChats);
router.post('/moderate', ...actionGuard, communityAdminController.moderateAction);
router.get('/auto-ban-dict', ...settingsReadGuard, communityAdminController.getAutoBanDict);
router.put('/auto-ban-dict', ...settingsWriteGuard, communityAdminController.updateAutoBanDict);
router.get('/live-chats', ...reviewGuard, communityAdminController.getLiveChats);
router.delete('/live-chats/:messageId', ...actionGuard, communityAdminController.deleteLiveChatMessage);

export default router;
