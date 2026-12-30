import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';import {
  syncVectorEmbeddingsService, 
  chatWithAiService, 
  explainQuestionWithAiService,
  getAiConfigService, 
  updateAiConfigService 
} from './ai.service';
import { extractQuestionsFromSources, ExtractionServiceError } from './ai.extract.service';
import { ExtractionValidationError } from './ai.extract';

export const getAiConfig = catchAsync(async (req: Request, res: Response) => {
  const result = await getAiConfigService();
  sendResponse(res, 200, true, 'AI config fetched', result);
});

export const updateAiConfig = catchAsync(async (req: Request, res: Response) => {
  const result = await updateAiConfigService(req.body);
  sendResponse(res, 200, true, 'AI config updated', result);
});

export const syncVectorIndex = catchAsync(async (req: Request, res: Response) => {
  const result = await syncVectorEmbeddingsService();
  sendResponse(res, 200, true, 'Vector sync completed', result);
});

export const chatWithAI = catchAsync(async (req: Request, res: Response) => {
  const { message, sessionId, subjectId, lang, images } = req.body;
  const userId = (req as any).user.id;

  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  // A photo with no caption is a valid question; the service validates the images.
  const hasImages = Array.isArray(images) && images.length > 0;
  if (!trimmedMessage && !hasImages) {
    return sendResponse(res, 400, false, 'Message is required');
  }

  const result = await chatWithAiService(userId, sessionId, message, subjectId, lang, images);
  sendResponse(res, 200, true, 'AI response generated', result);
});

export const explainQuestion = catchAsync(async (req: Request, res: Response) => {
  const { question, lang } = req.body;
  const result = await explainQuestionWithAiService((req as any).user.id, question, lang);
  sendResponse(res, 200, true, 'AI explanation generated', result);
});

/**
 * Question extraction for the AI Question Importer.
 *
 * Request/response validation lives in `ai.extract`; the service maps provider
 * failures to safe statuses so no upstream detail (or key) reaches the client.
 */
export const extractQuestions = catchAsync(async (req: Request, res: Response) => {
  try {
    const result = await extractQuestionsFromSources(req.body);

    return sendResponse(res, {
      statusCode: 200,
      success: true,
      message: `${result.question_count} question(s) extracted`,
      data: result,
    });
  } catch (error) {
    if (error instanceof ExtractionValidationError || error instanceof ExtractionServiceError) {
      // Overload and upstream rate limits tell the importer when to come back.
      const retryAfter = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0) {
        res.setHeader('Retry-After', String(Math.ceil(retryAfter)));
      }

      return sendResponse(res, {
        statusCode: error.status,
        success: false,
        message: error.message,
      });
    }

    throw error;
  }
});
