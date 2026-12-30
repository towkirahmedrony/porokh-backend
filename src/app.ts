import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import { createCorsOptions } from './config/cors';
import { isCommercialEnabled } from './config/commercial';
import { requireSupportedNativeVersion } from './middlewares/requireSupportedNativeVersion';
import { requestTiming } from './middlewares/requestMetrics';
import { liveProbe, readyProbe } from './features/system/health.controller';

// রাউট ইম্পোর্ট
import authRoutes from './features/auth/auth.routes';
import profileRoutes from './features/profile/profile.routes'; 
import adminProfileRoutes from './features/profile/profile.admin.routes';
import usersAdminRoutes from './features/users/users.admin.routes';
import hscBatchesAdminRoutes from './features/hsc-batches/hscBatches.admin.routes';
import contentRoutes from './features/content/content.routes'; 
import { ContentPublishRoutes } from './features/content/content.publish.routes';
import communityAdminRoutes from './features/community/community.admin.routes';
import communityUserRoutes from './features/community/community.user.routes';
import dashboardAdminRoutes from './features/dashboard/dashboard.admin.routes';
import mediaRoutes from './features/media/media.routes';
import enterpriseRoutes from './features/enterprise/enterprise.routes';
import leaderboardRoutes from './features/leaderboard/leaderboard.routes';
import groupRoutes from './features/groups/groups.routes';
import groupAdminRoutes from './features/groups/groups.admin.routes';
import groupBattleRoutes from './features/groups/groupBattles.routes';
import groupInternalRoutes from './features/groups/groups.internal.routes';
import { GROUP_ERROR_CODES } from './features/groups/groups.errors';
import { ADMISSION_ERROR_CODES } from './features/admissions/admissions.errors';

// এক্সাম, সিস্টেম, ফাইন্যান্স, নোটিফিকেশন এবং হিস্ট্রি রাউট ইম্পোর্ট
import { ExamUserRoutes } from './features/exams/exams.user.routes';
import { ExamAdminRoutes } from './features/exams/exams.admin.routes';
import { AdmissionAdminRoutes } from './features/admissions/admissions.admin.routes';
import { AdmissionStudentRoutes } from './features/admissions/admissions.student.routes';
import examBookmarkRoutes from './features/exams/exam.bookmark.routes';
import systemRoutes from './features/system/system.routes'; 
import { financeRoutes } from './features/finance/finance.routes';
import notificationRoutes from './features/notifications/notifications.routes';
import notificationsAdminRoutes from './features/notifications/notifications.admin.routes';
import notificationsInternalRoutes from './features/notifications/notifications.internal.routes';
import noticeAdminRoutes from './features/notices/notices.admin.routes';
import noticeUserRoutes from './features/notices/notices.user.routes';
import supportRoutes from './features/support/support.routes';
import supportAdminRoutes from './features/support/support.admin.routes';
import { SUPPORT_ERROR_CODES } from './features/support/support.errors';
import historyRoutes from './features/history/history.routes'; 

// মনিটাইজেশন, প্রগ্রেস, এআই, গ্রোথ, কন্টাক্ট, রিপোর্ট এবং রেফারেল রাউট ইম্পোর্ট
import monetizationRoutes from './features/monetization/monetization.routes';
import marketplaceRoutes from './features/monetization/marketplace.routes';
import progressRoutes from './features/progress/progress.routes'; 
import studentIntelligenceRoutes from './features/student-intelligence/studentIntelligence.routes';
import aiRoutes from './features/ai/ai.routes'; 
import growthRoutes from './features/growth/streak.routes'; 
import referralRoutes from './features/referral/referral.routes';
import { contactRoutes } from './features/contact/contact.routes';
import reportRoutes from './features/reports/reports.routes'; 
import { accessRoutes } from './features/access/access.routes';
import staffAccessRoutes from './features/staff-access/staffAccess.routes';

// Android APK distribution (public download + admin publish/delete)
import {
  publicReleaseRoutes,
  adminReleaseRoutes,
} from './features/releases/releases.routes';
import { APK_MIME_TYPE } from './features/releases/releases.constants';

// অ্যাপ-বিল্ডার রাউট ইম্পোর্ট (system থেকে মুভ করা কনফিগারেশনের জন্য)
import appBuilderRoutes from './features/app-builder/app-builder.routes';

dotenv.config();

const app: Application = express();

// 🚀 [FIX]: প্রক্সি সার্ভার থেকে আসল ইউজারের আইপি রিসিভ করার জন্য এনাবল করা হলো
// Render terminates TLS in front of the app, so exactly one proxy hop is
// trusted. Trusting an arbitrary chain (`true`) would let a client spoof the
// left-most X-Forwarded-For entry and defeat IP rate limiting.
app.set('trust proxy', 1);

// Do not advertise the framework in a response header.
app.disable('x-powered-by');

// Baseline security headers for the API responses (F-08).
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// Emits one structured line per slow request; see requestMetrics.ts.
app.use(requestTiming);

app.use(
  cors(
    createCorsOptions({
      clientUrl: process.env.CLIENT_URL,
      nodeEnv: process.env.NODE_ENV,
    })
  )
);
// Question-paper images are sent inline, so this one route needs a larger body
// limit than the 100kb default. Base64 adds ~33%, so 33mb leaves room for the
// 24MB decoded total the route itself enforces (plus the per-image cap).
app.use('/api/v1/ai/extract-questions', express.json({ limit: '33mb' }));
app.use(
  [
    '/api/v1/content/questions/parse-text',
    '/api/v1/admin/content/questions/parse-text',
    '/api/v1/content/questions/import-text',
    '/api/v1/admin/content/questions/import-text',
  ],
  express.json({ limit: '1mb' })
);
// Support attachments and report screenshots arrive as base64 data URLs and
// are validated (per-file decoded cap) before anything is uploaded.
app.use(
  ['/api/v1/support', '/api/v1/admin/support', '/api/v1/reports'],
  express.json({ limit: '12mb' })
);
// Piku takes up to two question photos as base64 data URLs; the service
// re-validates type, magic bytes and size before Kado ever sees them.
app.use('/api/v1/ai/chat', express.json({ limit: '4mb' }));
// The APK is uploaded as the raw request body, not multipart: there is exactly
// one file and no fields, so a single buffer avoids a parser dependency. The
// ceiling mirrors the Storage bucket limit; the service validates the bytes.
app.use(
  '/api/v1/admin/releases/apk',
  express.raw({
    type: [APK_MIME_TYPE, 'application/octet-stream'],
    limit: '100mb',
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health Check Route (unchanged: existing uptime checks depend on this shape)
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: 'ParaPoth API is running perfectly!'
  });
});

// Liveness never touches a dependency, so a database outage cannot make Render
// restart an otherwise healthy process. Readiness fails closed (503) when the
// database cannot be reached within its short timeout.
app.get('/health/live', liveProbe);
app.get('/health/ready', readyProbe);

// Application Routes (Standard API v1)
// Phone/SMS OTP verification was removed from the product: authentication is
// e-mail only (verification code, password recovery, Google OAuth).
app.use('/api/v1/auth', authRoutes); 
app.use('/api/v1/profiles', profileRoutes);
// The student app was specified with the singular path, older clients use the
// plural one. Both reach the same router so neither name can rot.
app.use('/api/v1/profile', profileRoutes);

// An installed APK that declares itself below the enforced minimum may not use
// the student APIs. Auth, profiles and /system stay reachable so it can sign in
// and read the policy that tells it to update. A client that sends no
// `x-native-version` header (website, admin, older APKs) is unaffected.
app.use(
  [
    '/api/v1/content',
    '/api/v1/institutions',
    '/api/v1/exams',
    '/api/v1/history',
    '/api/v1/progress',
    '/api/v1/student-intelligence',
    '/api/v1/leaderboard',
    '/api/v1/groups',
    '/api/v1/battles',
    '/api/v1/notices',
    '/api/v1/notifications',
    '/api/v1/admissions',
    '/api/v1/ai',
    '/api/v1/growth',
    '/api/v1/referral',
    '/api/v1/support',
  ],
  requireSupportedNativeVersion
);

// 🛠️ Content & Institutions Fix
// The cron-driven publish queue has no session: its own router, mounted before
// the authenticated content routes so a Postgres tick reaches it.
app.use('/api/v1/content/cache', ContentPublishRoutes);
app.use('/api/v1/content', contentRoutes);
app.use('/api/v1/admin/content', contentRoutes);
app.use('/api/v1/institutions', contentRoutes); // Frontend compatibility

// 🛠️ Community Admin & User (flagged-chats, overview fix)
app.use('/api/v1/community/admin', communityAdminRoutes);
app.use('/api/v1/community/user', communityUserRoutes);
app.use('/api/v1/community', communityAdminRoutes); // Frontend compatibility for Admin panel calls

// 🛠️ Admin Dashboard (stats fix)
app.use('/api/v1/admin/dashboard', dashboardAdminRoutes);

app.use('/api/v1/media', mediaRoutes);
app.use('/api/v1/enterprise', enterpriseRoutes);

// 🛠️ Enterprise Reports (reports fix)
app.use('/api/v1/enterprise/reports', reportRoutes);
app.use('/api/v1/reports', reportRoutes); // Retain original route

app.use('/api/v1/leaderboard', leaderboardRoutes);

// 🏠 Groups: squads, communities, group battles and their leaderboards
app.use('/api/v1/groups', groupRoutes);
app.use('/api/v1/battles', groupBattleRoutes);
app.use('/api/v1/internal', groupInternalRoutes);
app.use('/internal', groupInternalRoutes);

// External scheduler entry point (cron-job.org). Authenticated by
// x-internal-secret, not by a user session.
app.use('/internal', notificationsInternalRoutes);
app.use('/api/v1/internal', notificationsInternalRoutes);

// এক্সাম মডিউট রাউট
app.use('/api/v1/exams/user', ExamUserRoutes);
app.use('/api/v1/exams/admin', ExamAdminRoutes);

// University/admission unit management under the exam administration area.
app.use('/api/v1/admin/admissions', AdmissionAdminRoutes);
app.use('/api/v1/admissions', AdmissionStudentRoutes);
// Existing clients call POST /api/v1/exams/bookmark; keep that path stable.
app.use('/api/v1/exams/bookmark', examBookmarkRoutes);

// সিস্টেম, ফাইন্যান্স এবং অন্যান্য রাউট
app.use('/api/v1/system', systemRoutes); 
// Commercial modules (Premium, Coins, Marketplace, Payments) are dormant on the
// free platform. The routers are not mounted at all, so no request — including
// an authenticated admin one — can start a transaction. The 410 handler keeps
// the failure explicit for any older client that still calls the old paths.
const commercialDisabled = (_req: Request, res: Response) => {
  res.status(410).json({
    success: false,
    code: 'COMMERCIAL_DISABLED',
    message: 'This feature is no longer available. Porokh is free for everyone.'
  });
};
const commercialPaths = [
  '/api/v1/finance',
  '/api/v1/monetization',
  '/api/v1/marketplace',
  '/api/v1/coins',
  '/api/v1/subscriptions',
  '/api/v1/payments',
];
if (isCommercialEnabled()) {
  app.use('/api/v1/finance', financeRoutes); 
  app.use('/api/v1/monetization', monetizationRoutes); 
  app.use('/api/v1/marketplace', marketplaceRoutes);
} else {
  for (const path of commercialPaths) app.use(path, commercialDisabled);
}

app.use('/api/v1/notifications/admin', notificationsAdminRoutes); 
app.use('/api/v1/notices/admin', noticeAdminRoutes);
app.use('/api/v1/notices', noticeUserRoutes);
app.use('/api/v1/admin/support', supportAdminRoutes);
app.use('/api/v1/support', supportRoutes);
app.use('/api/v1/notifications', notificationRoutes); 
app.use('/api/v1/history', historyRoutes); 
app.use('/api/v1/progress', progressRoutes); 
app.use('/api/v1/student-intelligence', studentIntelligenceRoutes); 
app.use('/api/v1/ai', aiRoutes); 
app.use('/api/v1/growth', growthRoutes); 
app.use('/api/v1/referral', referralRoutes); 
app.use('/api/v1/contact', contactRoutes);
app.use('/api/v1/me/access', accessRoutes.userAccess);

// 📦 Android APK: public "latest" metadata and the admin publish/delete API
app.use('/api/v1/releases', publicReleaseRoutes);
app.use('/api/v1/admin/releases', adminReleaseRoutes);

// 🛠️ App Builder (configs, home-grids, daily_quote fix)
app.use('/api/v1/app-builder', appBuilderRoutes);

// Admin & Management Routes
app.use('/api/v1/admin/profile', adminProfileRoutes);
app.use('/api/v1/admin/users', usersAdminRoutes);
app.use('/api/v1/admin/hsc-batches', hscBatchesAdminRoutes);
app.use('/api/v1/admin/groups', groupAdminRoutes);
app.use('/api/v1/admin/access', accessRoutes.adminAccess);
app.use('/api/v1/admin/staff-access', staffAccessRoutes);

// Frontend Compatibility Routes 
app.use('/content', contentRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/exams', ExamUserRoutes); 

// 404 Not Found Handler
app.use((req: Request, res: Response, next: NextFunction) => {
  res.status(404).json({
    success: false,
    message: 'API route not found'
  });
});

// Custom Error Interface for Type Safety (Removing 'any' type)
interface CustomError extends Error {
  status?: number;
  statusCode?: number;
  code?: string;
  errorCode?: string;
  details?: unknown;
  /** Set only on errors whose message is a hand-written, non-sensitive constant. */
  exposeMessage?: boolean;
}

/**
 * Machine-readable codes that clients are allowed to receive. Anything else
 * (for example a PostgREST code such as `23505` or `PGRST116`) stays internal.
 */
export const EXPOSED_ERROR_CODES = new Set([
  'FREE_LIMIT_REACHED',
  'PREMIUM_REQUIRED',
  'ALREADY_ATTEMPTED',
  'PAYMENT_NOT_PENDING',
  'VALIDATION_FAILED',
  ...Object.values(ADMISSION_ERROR_CODES),
  ...GROUP_ERROR_CODES,
  ...Object.values(SUPPORT_ERROR_CODES),
]);

/**
 * A PostgREST error caused by a column/relation the code expects but the
 * connected database does not have. That is an operational state, so it is
 * reported as 503 (dependency unavailable) rather than an opaque 500.
 */
const isSchemaDriftError = (err: CustomError): boolean =>
  err.code === '42703' ||
  err.code === 'PGRST204' ||
  /column .* does not exist/i.test(err.message ?? '') ||
  /could not find the '.*' column/i.test(err.message ?? '');

// Global Error Handler
app.use((err: CustomError, req: Request, res: Response, next: NextFunction) => {
  const schemaDrift = isSchemaDriftError(err);
  const statusCode = err.status || err.statusCode || (schemaDrift ? 503 : 500);

  // Server-side failures were previously silent, which made production
  // incidents undiagnosable. Log the route and error only: never headers,
  // bodies, tokens or answer payloads.
  if (statusCode >= 500) {
    console.error('[api:error]', {
      method: req.method,
      path: req.originalUrl,
      status: statusCode,
      message: err.message
    });
  }

  // 4xx messages are intentionally actionable for the client; 5xx details
  // (SQL text, stack traces, internal identifiers) must never reach students.
  const message =
    statusCode >= 500
      ? schemaDrift
        ? 'A required service dependency is not available'
        : err.exposeMessage && err.message
          ? err.message
          : 'Internal Server Error'
      : err.message || 'Request failed';

  // Clients gate the paywall and the "already attempted" result link on a
  // machine-readable code plus its details, so the documented codes are
  // forwarded at the top level. Every other error keeps the existing
  // `{success,message,data}` shape, and internal PostgREST codes are never
  // exposed. 5xx responses never carry application details.
  const candidateCode =
    typeof err.errorCode === 'string' ? err.errorCode : typeof err.code === 'string' ? err.code : undefined;
  const code =
    candidateCode && statusCode < 500 && EXPOSED_ERROR_CODES.has(candidateCode)
      ? candidateCode
      : undefined;
  const details =
    statusCode < 500 && err.details !== undefined ? err.details : undefined;

  res.status(statusCode).json({
    success: false,
    message,
    data: null,
    ...(code ? { code } : {}),
    ...(details !== undefined ? { details } : {})
  });
});

export default app;
