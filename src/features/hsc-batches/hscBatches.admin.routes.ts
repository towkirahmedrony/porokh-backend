import { Router } from 'express';
import { createBatch, getBatches, updateBatch } from './hscBatches.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';
import { rateLimit } from '../../middlewares/rateLimit';

const router = Router();

router.use(requireAuth);
router.use(rbacGuard([...STAFF_ROLES]));

const readLimit = rateLimit({ windowMs: 60_000, max: 60, keyPrefix: 'hsc-batches-read' });
const writeLimit = rateLimit({ windowMs: 60_000, max: 20, keyPrefix: 'hsc-batches-write' });

router.get('/', readLimit, requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), getBatches);
router.post('/', writeLimit, requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), createBatch);
router.patch('/:year', writeLimit, requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), updateBatch);

export default router;
