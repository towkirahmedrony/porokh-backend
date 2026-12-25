import { Router } from 'express';
import * as monetizationController from './monetization.controller';

import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

router.use(requireAuth);
router.use(rbacGuard([...STAFF_ROLES]));

const read = requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read');
const write = requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write');

// Plans
router.route('/plans')
  .get(read, monetizationController.getPlans)
  .post(write, monetizationController.createPlan);
router.delete('/plans/:id', write, monetizationController.deletePlan);

// Coupons
router.route('/coupons')
  .get(read, monetizationController.getCoupons)
  .post(write, monetizationController.createCoupon);
router.delete('/coupons/:code', write, monetizationController.deleteCoupon);

// Gamification - Achievements
router.route('/achievements')
  .get(read, monetizationController.getAchievements)
  .post(write, monetizationController.createAchievement);

// Gamification - Quests
router.route('/quests')
  .get(read, monetizationController.getQuests)
  .post(write, monetizationController.createQuest);

// Manual Override (writes entitlements, so read-only staff are blocked)
router.post('/manual-override', write, monetizationController.grantManualOverride);

// Marketplace Items
router.route('/marketplace-items')
  .get(read, monetizationController.getMarketplaceItems)
  .post(write, monetizationController.createMarketplaceItem);

router.route('/marketplace-items/:id')
  .put(write, monetizationController.updateMarketplaceItem)
  .delete(write, monetizationController.deleteMarketplaceItem);

export default router;
