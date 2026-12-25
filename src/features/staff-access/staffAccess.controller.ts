import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import * as staffAccessService from './staffAccess.service';

export const listStaffAccess = catchAsync(async (_req: Request, res: Response) => {
  const rows = await staffAccessService.listStaffAccess();
  sendResponse(res, { statusCode: 200, success: true, message: 'Staff access list fetched', data: rows });
});

export const updateStaffAccess = catchAsync(async (req: Request, res: Response) => {
  const callerToken = (req as any).accessToken as string | undefined;
  if (!callerToken) {
    return sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized' });
  }
  const result = await staffAccessService.updateStaffAccess(
    callerToken,
    req.params.userId,
    req.body ?? {},
  );
  return sendResponse(res, { statusCode: 200, success: true, message: 'Staff access updated', data: result });
});

export const staffAccessHistory = catchAsync(async (req: Request, res: Response) => {
  const limit = Number(req.query.limit ?? 100);
  const rows = await staffAccessService.staffAccessHistory(Number.isFinite(limit) ? limit : 100);
  sendResponse(res, { statusCode: 200, success: true, message: 'Staff access history fetched', data: rows });
});
