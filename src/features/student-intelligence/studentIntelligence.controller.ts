
import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import * as svc from './studentIntelligence.service';
import { parseStudentIntelligenceQuery } from './studentIntelligence.validation';

/**
 * Per-endpoint allowed query params. Anything else present (except
 * user_id/userId, never read - ownership is JWT-only) is rejected 400.
 * Aliases (subject_id etc.) are accepted via the validation alias groups.
 */
const ALLOWED: Record<string, string[]> = {
  profile: [],
  overview: ['from', 'to'],
  examHistory: ['from', 'to', 'examId', 'page', 'limit'],
  progress: ['periodDays'],
  subjects: ['periodDays', 'from', 'to', 'subjectId'],
  topics: ['from', 'to', 'subjectId', 'topicId', 'page', 'limit'],
  weaknesses: ['from', 'to', 'subjectId', 'page', 'limit'],
  strengths: ['from', 'to', 'subjectId', 'page', 'limit'],
  examComparison: ['historyIds', 'historyId', 'examId'],
};

const run = (routeKey: string, fn: (userId: string, opts: any) => Promise<unknown>, msg: string) =>
  catchAsync(async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string | undefined; // ONLY from verified JWT
    if (!userId) return sendResponse(res, { statusCode: 401, success: false, message: 'Unauthorized access' });
    const parsed = parseStudentIntelligenceQuery(req.query as Record<string, unknown>, ALLOWED[routeKey]);
    if (!parsed.ok) return sendResponse(res, { statusCode: 400, success: false, message: parsed.message });
    const data = await fn(userId, parsed.value);
    return sendResponse(res, { statusCode: 200, success: true, message: msg, data });
  });

export const getProfile = run('profile', (u) => svc.getStudentProfile(u), 'Student profile retrieved successfully');
export const getOverview = run('overview', (u, o) => svc.getPerformanceSummary(u, o), 'Performance summary retrieved successfully');
export const getExamHistory = run('examHistory', (u, o) => svc.getExamHistory(u, o), 'Exam history retrieved successfully');
export const getProgress = run('progress', (u, o) => svc.getProgressTrend(u, o), 'Progress trend retrieved successfully');
export const getSubjects = run('subjects', (u, o) => svc.getSubjectPerformance(u, o), 'Subject performance retrieved successfully');
export const getTopics = run('topics', (u, o) => svc.getTopicPerformance(u, o), 'Topic performance retrieved successfully');
export const getWeaknesses = run('weaknesses', (u, o) => svc.getTopicWeakness(u, o), 'Topic weaknesses retrieved successfully');
export const getStrengths = run('strengths', (u, o) => svc.getTopicStrength(u, o), 'Topic strengths retrieved successfully');
export const getExamComparison = run('examComparison', (u, o) => svc.getExamComparison(u, o), 'Exam comparison retrieved successfully');
