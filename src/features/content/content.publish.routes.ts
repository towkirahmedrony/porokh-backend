import { timingSafeEqual } from 'crypto';
import { Router, Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import { publishPapersInBatch } from './r2.publisher';
import { drainPublishQueue, supabasePublishQueueStore } from './r2.queue';

/**
 * The database-driven publish queue, drained by a cron tick.
 *
 * `cache_publish_tick()` in Postgres calls this route every minute, but only
 * when a queued paper has been waiting longer than 60 seconds. It is not a
 * user route: there is no session, only the shared secret that Postgres reads
 * from Vault — the same value lives on Render as CONTENT_SYNC_SECRET.
 */
const secretMatches = (supplied: string | undefined, expected: string): boolean => {
  const left = Buffer.from(String(supplied ?? ''));
  const right = Buffer.from(expected);
  // timingSafeEqual throws on different lengths, which would itself leak the
  // length through an exception path.
  return left.length === right.length && timingSafeEqual(left, right);
};

export const ContentPublishRoutes = Router();

ContentPublishRoutes.post(
  '/publish-pending',
  catchAsync(async (req: Request, res: Response) => {
    const expected = String(process.env.CONTENT_SYNC_SECRET ?? '').trim();

    if (!expected) {
      sendResponse(res, {
        statusCode: 503,
        success: false,
        message: 'Content sync is not configured',
      });
      return;
    }

    const supplied = req.header('x-content-sync-secret') ?? '';
    if (!secretMatches(supplied, expected)) {
      sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized' });
      return;
    }

    const report = await drainPublishQueue(
      supabasePublishQueueStore,
      (paperIds) => publishPapersInBatch(paperIds)
    );

    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: 'Publish queue drained',
      data: report,
    });
  })
);

export default ContentPublishRoutes;
