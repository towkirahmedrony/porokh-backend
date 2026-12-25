import { Router } from 'express';
import * as staffAccessController from './staffAccess.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';

/**
 * Staff access control is a super-admin-only surface. `rbacGuard(['super_admin'])`
 * runs before every handler, and the RPC itself re-checks the role with the
 * caller's own JWT.
 */
const router = Router();
router.use(requireAuth, rbacGuard(['super_admin']));

router.get('/', staffAccessController.listStaffAccess);
router.get('/history', staffAccessController.staffAccessHistory);
router.patch('/:userId', staffAccessController.updateStaffAccess);

export default router;
