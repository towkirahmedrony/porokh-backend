import { Router } from 'express';
import {
  getAllExams, getExamDetails, deleteExam, togglePublish, 
  autoFetchQuestions, punishUser, getLiveProgress, 
  getLeaderboard, recoverSession, createExam, updateExam,
  getEligibleQuestions, getAuthoringOptions, getExamOverview, getExamScopeSummary
} from './exams.admin.controller';
import {
  previewGeneratedExam,
  regenerateGeneratedQuestions,
  createGeneratedExam,
  regenerateExamQuestions,
  getExamGenerationState,
  listExamTemplates,
  getExamTemplate,
  createExamTemplate,
  updateExamTemplate,
  duplicateExamTemplate,
  deleteExamTemplate,
} from './exam.generation.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// প্রোডাকশনে যাওয়ার সময় এই মিডলওয়্যারগুলো আনকমেন্ট করে দেবেন
router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

// জেনারেল রাউটস
router.get('/', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getAllExams);
router.post('/', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), createExam);
router.post('/auto-fetch', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), autoFetchQuestions);
router.post('/punish', requireStaffAccess(PERMISSIONS.USER_MANAGE, 'write'), punishUser);
router.post('/recover-session', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), recoverSession);

// Static paths must be registered before `/:id`, otherwise Express would treat
// "eligible-questions" as an exam id.
router.get('/overview', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getExamOverview);
router.get('/scope-summary', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getExamScopeSummary);
router.get('/authoring-options', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getAuthoringOptions);
router.get('/eligible-questions', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getEligibleQuestions);

// Automatic generation. The selection itself is a SECURITY DEFINER database
// function reachable only through this service-role backend, so a student token
// cannot draw or write a question set.
router.post('/generation/preview', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), previewGeneratedExam);
router.post('/generation/regenerate', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), regenerateGeneratedQuestions);
router.post('/generation', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), createGeneratedExam);

// Exam generation templates: configurations only, never a frozen question set.
router.get('/templates', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), listExamTemplates);
router.post('/templates', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), createExamTemplate);
router.get('/templates/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getExamTemplate);
router.put('/templates/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), updateExamTemplate);
router.post('/templates/:id/duplicate', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), duplicateExamTemplate);
router.delete('/templates/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), deleteExamTemplate);

// ID নির্ভর রাউটস
router.get('/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getExamDetails);
router.patch('/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), updateExam);
router.delete('/:id', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), deleteExam);
router.patch('/:id/publish', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), togglePublish);
router.post('/:id/regenerate-questions', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), regenerateExamQuestions);
router.get('/:id/generation-state', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getExamGenerationState);
router.get('/:id/live-progress', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getLiveProgress);
router.get('/:id/leaderboard', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), getLeaderboard);

export const ExamAdminRoutes = router;
