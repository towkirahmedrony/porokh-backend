import { Router } from 'express';
import * as ReleaseController from './releases.controller';
import { requireAuth } from '../../middlewares/requireAuth';
import { rbacGuard } from '../../middlewares/rbacGuard';
import { requireStaffAccess } from '../../middlewares/staffAccessGuard';
import { PERMISSIONS, STAFF_ROLES } from '../../middlewares/authorization';

/**
 * Public release surface. Read-only and unauthenticated on purpose: the APK is
 * a public download, and this endpoint is the only place that knows whether one
 * exists.
 */
const publicReleaseRoutes = Router();
publicReleaseRoutes.get('/latest', ReleaseController.getLatestRelease);
// Release history: metadata for every publish, newest first. Public and
// unauthenticated like `/latest`, and equally free of file URLs for superseded
// builds.
publicReleaseRoutes.get('/', ReleaseController.getReleaseHistory);

/**
 * Administrative surface. Same guards as the existing version/update-policy
 * routes: an Admin or Super Admin session plus the settings permission. The
 * backend enforces this; hiding the admin page is not the control.
 */
const adminReleaseRoutes = Router();
adminReleaseRoutes.use(
  requireAuth,
  rbacGuard([...STAFF_ROLES]),
  requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'read')
);

adminReleaseRoutes.get('/apk', ReleaseController.getAdminRelease);
adminReleaseRoutes.post('/apk', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), ReleaseController.uploadRelease);
adminReleaseRoutes.delete('/apk', requireStaffAccess(PERMISSIONS.SETTINGS_MANAGE, 'write'), ReleaseController.deleteRelease);

export { publicReleaseRoutes, adminReleaseRoutes };
