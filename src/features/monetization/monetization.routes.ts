import { Router } from 'express';
import * as monetizationController from './monetization.controller';

// Named import ব্যবহার করা হলো। 
// (যদি আপনার ফাইলে default export থাকে, তবে ব্র্যাকেট {} সরিয়ে দেবেন)
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requirePermission } from '../../middlewares/requirePermission';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// এই রাউটগুলো মূলত এডমিনদের জন্য
router.use(requireAuth);
router.use(rbacGuard([...STAFF_ROLES]), requirePermission(PERMISSIONS.QUOTAS_MANAGE));

// Plans
router.route('/plans')
  .get(monetizationController.getPlans)
  .post(monetizationController.createPlan);
router.delete('/plans/:id', monetizationController.deletePlan);

// Coupons
router.route('/coupons')
  .get(monetizationController.getCoupons)
  .post(monetizationController.createCoupon);
router.delete('/coupons/:code', monetizationController.deleteCoupon);

// Gamification - Achievements
router.route('/achievements')
  .get(monetizationController.getAchievements)
  .post(monetizationController.createAchievement);

// Gamification - Quests
router.route('/quests')
  .get(monetizationController.getQuests)
  .post(monetizationController.createQuest);

// Manual Override
router.post('/manual-override', monetizationController.grantManualOverride);

// Marketplace Items
router.route('/marketplace-items')
  .get(monetizationController.getMarketplaceItems)
  .post(monetizationController.createMarketplaceItem);

router.route('/marketplace-items/:id')
  .put(monetizationController.updateMarketplaceItem)
  .delete(monetizationController.deleteMarketplaceItem);

export default router;
