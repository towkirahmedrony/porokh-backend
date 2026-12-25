import { Router } from 'express';
import * as MediaController from './media.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Apply auth middleware to all media routes
router.use(requireAuth);

// Uploads
router.get('/signature', MediaController.getUploadSignature);
router.post('/', MediaController.saveMedia);

// Asset Management
router.get('/', MediaController.getMediaAssets);
router.get('/trash', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'read'), MediaController.getTrashAssets);
router.get('/unused', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'read'), MediaController.scanUnusedMedia);

// Updates
router.put('/:id', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), MediaController.updateMedia); // নতুন রাউট

// Actions (Soft Delete, Restore, Force Delete)
router.post('/soft-delete', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), MediaController.softDeleteMediaAssets);
router.post('/restore', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), MediaController.restoreMediaAssets);
router.post('/delete', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), MediaController.forceDeleteMediaAssets);

export default router;
