
import { Router } from 'express';
import { requireAuth } from '../../middlewares/requireAuth';
import { rateLimit } from '../../middlewares/rateLimit';
import * as c from './studentIntelligence.controller';

const router = Router();
const readLimit = rateLimit({ windowMs: 60_000, max: 60, keyPrefix: 'student-intelligence-read', distributed: true });
router.use(requireAuth, readLimit);

router.get('/profile', c.getProfile);
router.get('/overview', c.getOverview);
router.get('/exam-history', c.getExamHistory);
router.get('/progress', c.getProgress);
router.get('/subjects', c.getSubjects);
router.get('/topics', c.getTopics);
router.get('/weaknesses', c.getWeaknesses);
router.get('/strengths', c.getStrengths);
router.get('/exam-comparison', c.getExamComparison);

export default router;
