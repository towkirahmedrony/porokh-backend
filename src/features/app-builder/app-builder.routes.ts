import { Router } from 'express';
import { 
  getAllConfigs,
  getHomeGrids, saveHomeGrid, reorderHomeGrids, deleteHomeGrid,
  getDailyQuote, saveDailyQuote,
  getThemeConfig, saveThemeConfig,
  getBanners, createBanner, updateBanner, deleteBanner,
  getLevels, saveLevels,
  getXpRules, saveXpRules
} from './app-builder.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS } from '../../middlewares/authorization';

const router = Router();

const adminGuard = [requireAuth, rbacGuard(['admin', 'super_admin'])];
const settingsRead = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read');
const settingsWrite = requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write');

// --- Private Configurations (admin only) ---
// Full app_configs dump is never public.
router.get('/configs', adminGuard, settingsRead, getAllConfigs);

// --- Public, allowlisted read models ---
router.get('/home-grids', getHomeGrids);
router.get('/configs/daily_quote', getDailyQuote);
router.get('/theme-config', getThemeConfig);
router.get('/banners', getBanners);
router.get('/levels', getLevels);
router.get('/configs/xp_rules', getXpRules);

// --- Home Grids (admin only) ---
router.post('/home-grids', adminGuard, settingsWrite, saveHomeGrid);
router.patch('/home-grids/reorder', adminGuard, settingsWrite, reorderHomeGrids);
router.delete('/home-grids/:id', adminGuard, settingsWrite, deleteHomeGrid);

// --- Daily Quote (admin only writes) ---
router.post('/configs/daily_quote', adminGuard, settingsWrite, saveDailyQuote);

// --- Theme Config (admin only writes) ---
router.post('/configs/theme_config', adminGuard, settingsWrite, saveThemeConfig);

// --- Banners (admin only writes) ---
router.post('/banners', adminGuard, settingsWrite, createBanner);
router.put('/banners/:id', adminGuard, settingsWrite, updateBanner);
router.delete('/banners/:id', adminGuard, settingsWrite, deleteBanner);

// --- Leagues & Levels (admin only writes) ---
router.put('/levels', adminGuard, settingsWrite, saveLevels);

// --- XP Rules (admin only writes) ---
router.put('/xp-rules', adminGuard, settingsWrite, saveXpRules);

export default router;
