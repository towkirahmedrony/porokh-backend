import { Router, Request, Response } from 'express';
import * as contentController from './content.controller';
import { parseQuestionTextHandler } from './question.textparse.controller';
import { importQuestionTextHandler } from './question.textimport.controller';
import * as institutionController from './institution.controller';
import * as questionLevelController from './question.level.controller';
import * as institutionService from './institution.service';
import { requireAuth } from '../../middlewares/requireAuth';
import {
  getQuestionBankAnalytics,
  getAdmissionScopeCatalog,
  getQuestionPool,
} from '../exams/exam.generation.controller';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import {
  publishPaperToContentCache,
  syncContentCache,
} from './r2.publisher';
import { clearQueueCoveredBy } from './r2.queue';

const router = Router();

router.use(requireAuth);
router.get('/study-materials', contentController.getStudyMaterials);

// ==========================================
// 🚀 ADDED: Institutions Route
// ==========================================
router.get('/institutions', rbacGuard(['admin', 'moderator', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), catchAsync(async (req: Request, res: Response) => {
  const institutions = await institutionService.getInstitutions();
  sendResponse(res, { statusCode: 200, success: true, message: 'Institutions retrieved', data: institutions });
}));

router.get('/institutions/:id/admission-units', rbacGuard(['admin', 'moderator', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), institutionController.getInstitutionAdmissionUnits);

router.post('/institutions', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), institutionController.createInstitution);
router.put('/institutions/:id', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), institutionController.updateInstitution);
router.delete('/institutions/:id', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), institutionController.deleteInstitution);

router.get('/curriculum', contentController.getCurriculumTree);
router.get('/taxonomy/subjects', contentController.getTaxonomySubjects);
router.get('/taxonomy/chapters', contentController.getTaxonomyChapters);
router.get('/taxonomy/topics', contentController.getTaxonomyTopics);

router.post('/curriculum/manage', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.manageCurriculum);

router.post('/comprehensions', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.createComprehension);
router.get('/comprehensions/search', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'read'), contentController.searchComprehensions);

router.get('/questions/audit', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), contentController.getQuestionsForAudit);
router.patch('/questions/:id/status', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'write'), contentController.updateAuditQuestionStatus);
router.get('/questions/:id/verifications', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), contentController.getQuestionVerifications);
router.patch('/questions/:id/verifications/:stage', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'write'), contentController.updateQuestionVerification);

// ==========================================
// Question Bank Routes
// ==========================================
router.get('/questions', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), contentController.getQuestionsBank);

// Question bank analytics: the dashboard, the cascading admission scope and the
// per-subject eligible pool. Every number is counted in Postgres by an
// admin-only RPC; none of these routes read a whole table into Node.
router.get('/question-bank/analytics', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), getQuestionBankAnalytics);
router.get('/question-bank/scope-catalog', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), getAdmissionScopeCatalog);
router.get('/question-bank/pool', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), getQuestionPool);

// Level and track. The level is derived from the tracks, so these routes are the
// only place an admin can override it, and every write is audit-logged.
router.get('/questions/level-report', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), questionLevelController.getQuestionLevelReport);
router.get('/questions/:id/tracks', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), questionLevelController.getQuestionTracks);
router.put('/questions/:id/tracks', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), questionLevelController.updateQuestionTracks);
router.post('/questions/tracks/bulk', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), questionLevelController.bulkUpdateQuestionTracks);
router.delete('/questions/:id/hard', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.hardDeleteQuestion);

router.post('/questions', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.createQuestion);
router.post('/questions/bulk', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.bulkCreateQuestions);

// AI Question Importer: duplicate-aware batch import and its history.
// Same author roles and permission as the admin panel's bulk upload.
router.post('/questions/import', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.importQuestions);
router.get('/questions/import-history', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'read'), contentController.getQuestionImportHistory);

// Plain text -> question JSON preview for the importer (no database writes).
router.post('/questions/parse-text', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'read'), parseQuestionTextHandler);

// Final approved plain text -> database. The importer never sends question JSON.
router.post('/questions/import-text', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), importQuestionTextHandler);
router.put('/questions/:id', rbacGuard(['admin', 'editor', 'teacher']), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.updateQuestion);
router.delete('/questions/:id', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.MODERATION_ACTION, 'write'), contentController.deleteQuestion); // Soft Delete

router.get('/ai-review-queue', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'read'), contentController.getAiReviewQueue);
router.post('/ai-review-queue/:id/review', rbacGuard(['admin', 'moderator']), requireStaffAccess(PERMISSIONS.QUESTIONS_REVIEW, 'write'), contentController.reviewQuestion);

router.post('/search-index/sync', rbacGuard([...STAFF_ROLES]), requireStaffAccess(PERMISSIONS.QUESTIONS_MANAGE, 'write'), contentController.syncSearchIndex);

// Static content cache (R2 through the `porokh-content` Worker).
//
// Publishing is automatic on every publish/edit/delete, so this route exists for
// two cases only: the one-time backfill of the papers published before the
// cache existed, and a manual repair after the Worker was unreachable. It is
// idempotent — `syncContentCache` republishes what is eligible and prunes the
// rest, and a single `exam_id` limits it to one paper.
router.post(
  '/static-cache/sync',
  rbacGuard([...STAFF_ROLES]),
  requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'),
  catchAsync(async (req: Request, res: Response) => {
    const examId = typeof req.body?.exam_id === 'string' ? req.body.exam_id.trim() : '';

    if (examId) {
      const outcome = await publishPaperToContentCache(examId);
      sendResponse(res, {
        statusCode: 200,
        success: true,
        message: 'Static content publish attempted',
        data: outcome,
      });
      return;
    }

    // The full resync covers every queued paper it published, so those queue
    // rows can go — but only when nothing in it failed, or a paper that failed
    // would be dropped from the queue and never retried.
    const syncedAt = new Date().toISOString();
    const report = await syncContentCache();

    if (report.enabled && report.failed === 0) {
      await clearQueueCoveredBy(syncedAt);
    }

    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: report.enabled ? 'Static content cache synced' : 'Static content cache disabled',
      data: report,
    });
  })
);

export default router;
