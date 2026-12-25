import { Router } from 'express';
import * as AdmissionAdminController from './admissions.admin.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

const router = Router();

// Admission catalog management belongs to the same admin surface as exam
// authoring. requireAuth -> canonical admin role -> exams.manage permission.
router.use(requireAuth, rbacGuard([...STAFF_ROLES]));

router.get('/universities', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), AdmissionAdminController.listUniversities);
router.get('/universities/:universityId/units', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'read'), AdmissionAdminController.listUnits);
router.post('/universities/:universityId/units', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), AdmissionAdminController.createUnit);

router.patch('/units/:unitId', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), AdmissionAdminController.updateUnit);
router.patch('/units/:unitId/status', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), AdmissionAdminController.setUnitStatus);
router.delete('/units/:unitId', requireStaffAccess(PERMISSIONS.EXAMS_MANAGE, 'write'), AdmissionAdminController.deleteUnit);

export const AdmissionAdminRoutes = router;
