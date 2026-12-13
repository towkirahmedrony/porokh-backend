import { Router } from 'express';
import { requireAuth } from '../../middlewares/requireAuth';
import { rateLimit } from '../../middlewares/rateLimit';
import * as reportsController from './reports.controller';

const router = Router();

const createLimiter = rateLimit({ windowMs: 60_000, max: 5, keyPrefix: 'reports:create' });

// Route: POST /api/v1/reports
router.post('/', requireAuth, createLimiter, reportsController.submitReport);

export default router;
