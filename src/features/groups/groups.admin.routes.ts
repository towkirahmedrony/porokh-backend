import { Router } from 'express';
import * as controller from './groups.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

router.use(requireAuth);

// All group administration is Admin/Super Admin only. Moderators keep their
// community moderation surface but cannot create, archive or mutate groups.
router.use(rbacGuard([...STAFF_ROLES]));

router.get('/', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroups);
router.get('/stats', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroupStats);
router.get('/users/search', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.searchUsers);

// Static moderation/settings paths must be declared before `/:id`.
router.get('/moderation', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getModerationQueue);
router.post('/moderation/:flagId/ignore', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.ignoreModerationFlag);
router.post('/moderation/:flagId/warn', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.warnModerationFlag);
router.post('/moderation/:flagId/delete', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.deleteModerationFlag);
router.post('/moderation/:flagId/ban', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.banModerationFlag);

router.get('/dictionary', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getDictionary);
router.post('/dictionary', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.createDictionary);
router.patch('/dictionary/:entryId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.updateDictionary);
router.delete('/dictionary/:entryId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.deleteDictionary);

router.get('/settings', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getSettings);
router.patch('/settings', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.updateSettings);

router.get('/leaderboard', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getLeaderboard);
router.post('/leaderboard/refresh', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.refreshLeaderboard);

router.post('/', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.createGroup);

router.get('/:id', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroup);
router.patch('/:id', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.updateGroup);
router.post('/:id/status', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.setGroupStatus);

router.get('/:id/members', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroupMembers);
router.post('/:id/members', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.addGroupMember);
router.patch('/:id/members/:userId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.updateGroupMemberRole);
router.delete('/:id/members/:userId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.removeGroupMember);
router.post('/:id/members/:userId/kick', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.kickGroupMember);

router.post('/:id/owner', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.transferGroupOwnership);

router.get('/:id/messages', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroupMessages);
router.delete('/:id/messages/:messageId', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.deleteGroupMessage);
router.get('/:id/flags', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), controller.getGroupFlags);
router.post('/:id/battles/:battleId/cancel', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), controller.cancelGroupBattle);

export default router;
