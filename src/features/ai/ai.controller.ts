import { Request, Response } from 'express';
import catchAsync from '../../lib/utils/catchAsync';
import sendResponse from '../../lib/utils/response';
import {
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
  const { message, sessionId, subjectId, lang, images, stream } = req.body;
  const userId = (req as any).user.id;

  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  // A photo with no caption is a valid question; the service validates the images.
  const hasImages = Array.isArray(images) && images.length > 0;
  if (!trimmedMessage && !hasImages) {
    return sendResponse(res, 400, false, 'Message is required');
  }

  const acceptHeader = req.headers?.accept;
  const wantsStream =
    stream === true || (typeof acceptHeader === 'string' && acceptHeader.includes('text/event-stream'));

  if (!wantsStream) {
    const result = await chatWithAiService(userId, sessionId, message, subjectId, lang, images);
    sendResponse(res, 200, true, 'AI response generated', result);
    return;
  }

  // SSE: meta -> delta* -> done, or an error event after the stream opened.
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof (res as any).flushHeaders === 'function') (res as any).flushHeaders();

  const controller = new AbortController();
  // Node emits 'close' on the response once the socket is gone, and Express 5
  // (and Node >= 16) also emits it on the request as soon as the body has been
  // read. A request 'close' therefore says nothing about the student leaving,
  // so only the response close is used, and only when it never finished.
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClose);
  // An explicit stop is a best-effort extra signal (fetch abort / Capacitor
  // bridge); the dropped connection above is what normally reaches us.
  const onStop = () => controller.abort();
  req.on?.('aborted', onStop);

  const writeEvent = (event: string, data: Record<string, unknown>) => {
    if (res.writableEnded || res.destroyed || controller.signal.aborted) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const language = /[\u0980-\u09FF]/.test(trimmedMessage) ? 'bn' : lang === 'en' ? 'en' : 'bn';
  const interruptedMessage =
    language === 'en'
      ? 'The reply was cut off. Please try again.'
      : 'উত্তরটি মাঝপথে থেমে গেছে। আবার চেষ্টা করো।';

  try {
    const result = await chatWithAiService(userId, sessionId, message, subjectId, lang, images, {
      signal: controller.signal,
      onSession: (nextSessionId) => writeEvent('meta', { sessionId: nextSessionId }),
      onDelta: (text) => writeEvent('delta', { text }),
      onInterrupted: () => writeEvent('error', { message: interruptedMessage, status: 502, partial: true }),
    });
    writeEvent('done', {
      reply: result.reply,
      sessionId: result.sessionId,
      images: result.images,
      stopped: Boolean(result.stopped),
    });
  } catch (error: any) {
    const status = typeof error?.status === 'number' ? error.status : 500;
    const fallback =
      lang === 'en'
        ? 'Sorry, the AI is unable to answer right now. Please try again.'
        : 'দুঃখিত, এই মুহূর্তে উত্তর দেওয়া যাচ্ছে না। আবার চেষ্টা করো।';
    const messageText =
      typeof error?.status === 'number' && typeof error.message === 'string' && error.message
        ? error.message
        : fallback;
    writeEvent('error', { message: messageText, status });
  } finally {
    res.off('close', onClose);
    req.off?.('aborted', onStop);
    if (!res.writableEnded) res.end();
  }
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
