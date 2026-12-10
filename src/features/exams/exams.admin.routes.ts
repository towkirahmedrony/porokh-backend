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
import { requirePermission } from '../../middlewares/requirePermission';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// প্রোডাকশনে যাওয়ার সময় এই মিডলওয়্যারগুলো আনকমেন্ট করে দেবেন
router.use(requireAuth, rbacGuard([...STAFF_ROLES]), requirePermission(PERMISSIONS.EXAMS_MANAGE));

// জেনারেল রাউটস
router.get('/', getAllExams);
router.post('/', createExam);
router.post('/auto-fetch', autoFetchQuestions);
router.post('/punish', requirePermission(PERMISSIONS.USER_MANAGE), punishUser);
router.post('/recover-session', recoverSession);

// Static paths must be registered before `/:id`, otherwise Express would treat
// "eligible-questions" as an exam id.
router.get('/overview', getExamOverview);
router.get('/scope-summary', getExamScopeSummary);
router.get('/authoring-options', getAuthoringOptions);
router.get('/eligible-questions', getEligibleQuestions);

// Automatic generation. The selection itself is a SECURITY DEFINER database
// function reachable only through this service-role backend, so a student token
// cannot draw or write a question set.
router.post('/generation/preview', previewGeneratedExam);
router.post('/generation/regenerate', regenerateGeneratedQuestions);
router.post('/generation', createGeneratedExam);

// Exam generation templates: configurations only, never a frozen question set.
router.get('/templates', listExamTemplates);
router.post('/templates', createExamTemplate);
router.get('/templates/:id', getExamTemplate);
router.put('/templates/:id', updateExamTemplate);
router.post('/templates/:id/duplicate', duplicateExamTemplate);
router.delete('/templates/:id', deleteExamTemplate);

// ID নির্ভর রাউটস
router.get('/:id', getExamDetails);
router.patch('/:id', updateExam);
router.delete('/:id', deleteExam);
router.patch('/:id/publish', togglePublish);
router.post('/:id/regenerate-questions', regenerateExamQuestions);
router.get('/:id/generation-state', getExamGenerationState);
router.get('/:id/live-progress', getLiveProgress);
router.get('/:id/leaderboard', getLeaderboard);

export const ExamAdminRoutes = router;
