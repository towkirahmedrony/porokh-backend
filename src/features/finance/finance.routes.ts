import { Router } from 'express';
import * as financeController from './finance.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// ==========================================
// 📱 USER APP ROUTES (Public & Authenticated)
// ==========================================
router.get('/plans', financeController.getActivePlans);
router.get('/methods', financeController.getPaymentMethods);
router.post('/payments/claim', requireAuth, financeController.submitPaymentClaim);

// ==========================================
// 💻 ADMIN PANEL ROUTES (Protected)
// ==========================================
// Apply admin guards for the routes below
const adminMiddleware = [requireAuth, rbacGuard([...STAFF_ROLES])];
const financeRead = requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'read');
const financeWrite = requireStaffAccess(PERMISSIONS.QUOTAS_MANAGE, 'write');

// Coin Economy Dashboard
router.get('/coins/stats', adminMiddleware, financeRead, financeController.getCoinEconomyStats);

// SMS Parser Engine
router.get('/parsers', adminMiddleware, financeRead, financeController.getParsers);
router.put('/parsers/:id', adminMiddleware, financeWrite, financeController.updateParser);

// Payment Approvals
router.get('/payments/pending', adminMiddleware, financeRead, financeController.getPendingPayments);
router.get('/payments/sms-logs', adminMiddleware, financeRead, financeController.getUnclaimedSmsLogs);
router.post('/payments/:id/approve', adminMiddleware, financeWrite, financeController.approvePayment);
router.post('/payments/:id/reject', adminMiddleware, financeWrite, financeController.rejectPayment);

// Revenue Analytics
router.get('/revenue/analytics', adminMiddleware, financeRead, financeController.getRevenueAnalytics);

export const financeRoutes = router;
