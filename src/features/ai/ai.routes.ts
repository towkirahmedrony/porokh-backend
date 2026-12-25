import { Router } from 'express';
import { syncVectorIndex, chatWithAI, explainQuestion, getAiConfig, updateAiConfig, extractQuestions } from './ai.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS } from '../../middlewares/authorization';
import { rateLimit } from '../../middlewares/rateLimit';

const router = Router();

// Config routes (Admin only)
router.get('/config', requireAuth, rbacGuard(['admin']), requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read'), getAiConfig);
router.post('/config', requireAuth, rbacGuard(['admin']), requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), updateAiConfig);

// Vector Sync (Admin only)
router.post('/sync-embeddings', requireAuth, rbacGuard(['admin']), requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), syncVectorIndex);

// Chat (Any logged in user). Both routes call a paid Gemini API, so they are
// capped per user and counted in Redis when it is available.
const chatLimit = rateLimit({ windowMs: 60_000, max: 15, keyPrefix: 'ai:chat', distributed: true });
const explanationLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  keyPrefix: 'ai:explanation',
  distributed: true,
});

router.post('/chat', requireAuth, chatLimit, chatWithAI);
router.post('/explanation', requireAuth, explanationLimit, explainQuestion);

// AI Question Importer: the same author roles and permission as the import
// endpoint, plus a per-user cap so one account cannot drain the free extraction
// provider's quota (a separate credential from the student Assistant Gemini).
// The importer batches up to 8 pages per request, so this covers a long PDF
// while still bounding the number of provider calls.
router.post(
  '/extract-questions',
  requireAuth,
  rbacGuard(['admin', 'editor', 'teacher']),
  requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'),
  rateLimit({ windowMs: 10 * 60 * 1000, max: 20, keyPrefix: 'ai:extract', distributed: true }),
  extractQuestions
);

export default router;
