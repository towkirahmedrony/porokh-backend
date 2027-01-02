import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase } from '../../config/supabase';
import logger from '../../lib/utils/logger';
import { parseLanguage } from '../../lib/utils/language';
import { AgentAbortedError, AgentTimeoutError, runAgentTurn } from './ai.agent';
import { defaultToolRegistry } from './ai.agent.tools';
import { KadoApiError, createKadoAgentModel, deriveSafetyIdentifier, runKadoChatCompletion } from './ai.kado';
import { MAX_CHAT_IMAGES, parseChatImages, type ChatImageRejection } from './ai.images';
import { destroyChatImages, uploadChatImages, type StoredChatImage } from './ai.chat.images';
import type { Json } from '../../types/database.type';

// Missing Utils implemented locally
const isNonEmptyString = (text: any): text is string => typeof text === 'string' && text.trim().length > 0;
const createHttpError = (message: string, statusCode: number) => {
  // The global error handler reads err.status/err.statusCode; a bare message string becomes a 500.
  const error = new Error(message) as Error & { status: number };
  error.status = statusCode;
  return error;
};
const getEnvOrThrow = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable: ${key}`);
  return value;
};

// Kado serves the Exam Assistant (model id "kado"); embeddings stay on Gemini.
const MODEL = {
  embedding: 'gemini-embedding-001',
} as const;

const MAX_MESSAGE_LENGTH = 1200;
// Mirrors the tool-layer MAX_ID cap. Ids are uuid or short text, so a longer
// value is not authoritative and degrades to "none" instead of erroring.
const MAX_CHAT_ID_LENGTH = 128;
const DEFAULT_SYSTEM_PROMPT =
  'You are Piku (পিকু), a friendly and reliable AI study companion for Porokh students, primarily from Bangladesh. Explain clearly, avoid hallucinations, and tell students to verify important information.';

let embeddingGenAiClient: GoogleGenerativeAI | null = null;

/**
 * Gemini embeddings only. The Exam Assistant (chat and explanations) runs on
 * Kado, and question extraction uses its own provider credential.
 */
const getEmbeddingGeminiClient = (): GoogleGenerativeAI => {
  if (!embeddingGenAiClient) {
    const apiKey = process.env.GEMINI_EMBEDDING_API_KEY || getEnvOrThrow('GEMINI_API_KEY');
    embeddingGenAiClient = new GoogleGenerativeAI(apiKey);
  }
  return embeddingGenAiClient;
};

export interface AiConfig {
  system_prompt: string;
  temperature: number;
}

export const getAiConfigService = async (): Promise<AiConfig> => {
  const { data, error } = await supabase
    .from('ai_prompts_config')
    .select('*')
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    logger.error('Error fetching AI config:', error);
  }

  return data || {
    system_prompt: DEFAULT_SYSTEM_PROMPT,
    temperature: 0.7
  };
};

/**
 * A subject only counts when the row exists: attaching an unknown subject id
 * would fail the ai_chat_sessions.subject_id foreign key and lose the session.
 */
export const resolveChatSubject = (
  subjectId: string | null,
  row: { name_en?: string | null; name_bn?: string | null } | null,
  language: 'en' | 'bn',
): { subjectId: string | null; subjectName: string | null } => {
  if (!subjectId || !row) return { subjectId: null, subjectName: null };
  const subjectName =
    language === 'en'
      ? row.name_en || row.name_bn || 'Unknown Subject'
      : row.name_bn || row.name_en || 'অজানা বিষয়';
  return { subjectId, subjectName };
};

/**
 * Subject used for the UI context on this turn: the student's own selection,
 * or the subject the open chat was started with when the app sends none, so a
 * follow-up inside that chat keeps its subject.
 */
export const resolveFollowUpSubjectId = (
  selectedSubjectId: string | null,
  sessionSubjectId?: string | null,
): string | null => selectedSubjectId ?? (sessionSubjectId || null);

/**
 * Kado failure -> the status and Bangla (or English) text a student sees.
 *
 * A provider 401/403 is a server-side key or workspace problem, so it is
 * reported as 503: returning 401 to the app would sign the student out. Kado is
 * the only provider, so nothing here falls back to another model.
 */
export const describeExamAssistantFailure = (
  err: unknown,
  language: 'en' | 'bn',
): { status: number; message: string } => {
  const en = language === 'en';

  if (err instanceof AgentTimeoutError) {
    return {
      status: 504,
      message: en
        ? 'The AI took too long to answer. Please try again.'
        : 'AI উত্তর দিতে বেশি সময় নিচ্ছে। আবার চেষ্টা করো।',
    };
  }

  const failure = err instanceof KadoApiError ? err : null;
  const status = failure?.status ?? 0;
  const code = failure?.code ?? '';

  if (status === 429) {
    if (code === 'workspace_daily_user_limit') {
      return {
        status: 429,
        message: en
          ? 'The daily AI allowance for new students is used up. Try again after 00:00 UTC.'
          : 'আজকের জন্য নতুন শিক্ষার্থীদের AI সীমা পূর্ণ হয়েছে। রাত ১২টা (UTC) এর পর আবার চেষ্টা করো।',
      };
    }
    if (code === 'workspace_managed_allowance_reached') {
      return {
        status: 429,
        message: en
          ? 'The AI service is paused for today. Please try again later.'
          : 'আজকের AI সেবা সাময়িকভাবে বন্ধ আছে। পরে আবার চেষ্টা করো।',
      };
    }
    if (/daily|quota/i.test(code)) {
      return {
        status: 429,
        message: en
          ? 'You have reached today\'s AI question limit. Try again tomorrow.'
          : 'তোমার আজকের AI প্রশ্নের সীমা শেষ হয়ে গেছে। কাল আবার চেষ্টা করো।',
      };
    }
    return {
      status: 429,
      message: en
        ? 'Too many questions at once. Please try again in a moment.'
        : 'একসাথে অনেক বেশি প্রশ্ন এসেছে। একটু পরে আবার চেষ্টা করো।',
    };
  }

  if (status === 400) {
    return {
      status: 400,
      message: en
        ? 'That question could not be sent. Please shorten it and try again.'
        : 'প্রশ্নটি পাঠানো যায়নি। প্রশ্নটি ছোট করে আবার চেষ্টা করো।',
    };
  }

  if (status === 413) {
    return {
      status: 413,
      message: en
        ? 'That request is too large. Please shorten it and try again.'
        : 'অনুরোধটি অনেক বড় হয়ে গেছে। ছোট করে আবার পাঠাও।',
    };
  }

  return {
    status: 503,
    message: en
      ? 'Sorry, the AI is unable to answer right now. Please try again later.'
      : 'দুঃখিত, এই মুহূর্তে AI উত্তর দিতে পারছে না। পরে আবার চেষ্টা করুন।',
  };
};

/** Image rejections, in the student's language. */
const describeImageRejection = (reason: ChatImageRejection, language: 'en' | 'bn'): string => {
  const en = language === 'en';
  if (reason === 'too_many') {
    return en ? `Send at most ${MAX_CHAT_IMAGES} images at a time.` : `একবারে সর্বোচ্চ ${MAX_CHAT_IMAGES}টি ছবি পাঠানো যায়।`;
  }
  if (reason === 'too_large') {
    return en ? 'That image is too large (1 MB max). Please send a smaller one.' : 'ছবিটি অনেক বড় (সর্বোচ্চ ১ MB)। ছোট করে আবার পাঠাও।';
  }
  if (reason === 'unsupported_format') {
    return en ? 'Only JPEG, PNG or WebP images can be sent.' : 'শুধু JPEG, PNG বা WebP ছবি পাঠানো যায়।';
  }
  return en ? 'That image could not be sent. Please try again.' : 'ছবিটি পাঠানো যায়নি। আবার চেষ্টা করো।';
};

/**
 * Web search is the slowest part of a turn, so it is switched off for the
 * questions that never need it: definitions, formulas, derivations and other
 * stable textbook material. Anything that could depend on current information
 * (results, dates, prices, news, admissions) keeps search available exactly as
 * before, and so does every message these patterns do not recognise.
 */
const NEEDS_CURRENT_INFO = /\b(latest|current|currently|today|tonight|yesterday|tomorrow|this\s+(year|month|week)|recent|recently|news|new\s+\w+|updated?|price|rate|cost|salary|admission|deadline|results?|routine|schedule|winner|won|election|budget|20[2-3]\d)\b/i;
const NEEDS_CURRENT_INFO_BN = /(আজ|এই\s*বছর|এ\s*বছর|সাম্প্রতিক|খবর|দাম|ভর্তি|রেজাল্ট|ফলাফল|তারিখ|সময়সূচি|সূচি|বাজেট|নির্বাচন|হালনাগাদ|সর্বশেষ)/;
const STABLE_KNOWLEDGE = /\b(definition|define|what\s+is|what\s+are|what\s+does|difference\s+between|explain|derivation|derive|prove|formula|solve|calculate|meaning\s+of|why\s+does|how\s+does|example\s+of|chapter)\b/i;
const STABLE_KNOWLEDGE_BN = /(সংজ্ঞা|কাকে\s*বলে|ব্যাখ্যা|পার্থক্য|সূত্র|প্রমাণ|সমাধান|উদাহরণ|অধ্যায়|অধ্যায়)/;

/** The student asks for a lookup outright, so search stays available. */
const ASKS_TO_SEARCH = /\b(search|look\s+up|google|find\s+online)\b/i;
const ASKS_TO_SEARCH_BN = /(খুঁজে|খুজে|সার্চ|অনুসন্ধান|ঘেঁটে)/;

export const chooseWebSearch = (
  message: string,
  history: { role: string; content: string }[] = [],
): 'auto' | 'off' => {
  const text = message.trim();
  if (text.length === 0) return 'auto';
  // An outright request to look something up overrides every other rule.
  if (ASKS_TO_SEARCH.test(text) || ASKS_TO_SEARCH_BN.test(text)) return 'auto';
  if (NEEDS_CURRENT_INFO.test(text) || NEEDS_CURRENT_INFO_BN.test(text)) return 'auto';
  if (STABLE_KNOWLEDGE.test(text) || STABLE_KNOWLEDGE_BN.test(text)) return 'off';
  // A short follow-up ("এটা আরও বুঝিয়ে বলো") names no topic of its own, so it
  // inherits the search decision of the last user question that did.
  const previousUser = [...history]
    .reverse()
    .find((m) => m.role === 'user' && typeof m.content === 'string' && m.content.trim().length > 0);
  if (previousUser) {
    const topic = previousUser.content;
    if (NEEDS_CURRENT_INFO.test(topic) || NEEDS_CURRENT_INFO_BN.test(topic)) return 'auto';
    if (STABLE_KNOWLEDGE.test(topic) || STABLE_KNOWLEDGE_BN.test(topic)) return 'off';
  }
  return 'auto';
};

/** Stored content of an image-only user turn (see chatWithAiService). */
const IMAGE_ONLY_MARKERS = new Set(['[ছবি]', '[image]']);
/**
 * What the model sees instead of a stored image marker: the photo itself is not
 * re-sent (Kado takes inline data URLs only), but the turn is kept so the
 * discussion around it does not lose its place.
 */
const IMAGE_TURN_MARKER = '[Student attached an image in this earlier turn]';

export const isStoredImageMarker = (content: string): boolean =>
  IMAGE_ONLY_MARKERS.has(content.trim());

/**
 * Chronological order for chat rows. Both rows of one turn are inserted in a
 * single batch, so created_at can be identical while id is a random uuid:
 * within the same timestamp a user turn always precedes its answer.
 */
export const compareChatMessages = (
  a: { id?: string | null; role?: string | null; created_at?: string | null },
  b: { id?: string | null; role?: string | null; created_at?: string | null },
): number => {
  const aAt = String(a.created_at ?? '');
  const bAt = String(b.created_at ?? '');
  if (aAt !== bAt) return aAt < bAt ? -1 : 1;
  if (a.role !== b.role) return a.role === 'user' ? -1 : 1;
  const aId = String(a.id ?? '');
  const bId = String(b.id ?? '');
  return aId < bId ? -1 : aId > bId ? 1 : 0;
};

export interface ChatWithAiOptions {
  /** Aborted when the student stops generating or the HTTP client disconnects. */
  signal?: AbortSignal;
  /** Receives streamed text chunks of the final answer. */
  onDelta?: (text: string) => void;
  /** Called as soon as the active session id is known. */
  onSession?: (sessionId: string) => void;
  /** Called when a streamed reply stops before the provider finishes it. */
  onInterrupted?: () => void;
}

export const chatWithAiService = async (
  userId: string,
  sessionId: string | null,
  message: string,
  subjectId?: string | null,
  requestedLanguage?: unknown,
  images?: unknown,
  options: ChatWithAiOptions = {},
) => {
  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  const parsedImages = parseChatImages(images);
  if (!parsedImages.ok) {
    // Read the language only after the images, so a bad photo still gets a clear message.
    const lang = /[\u0980-\u09FF]/.test(trimmedMessage) ? 'bn' : parseLanguage(requestedLanguage);
    throw createHttpError(describeImageRejection(parsedImages.reason, lang), 400);
  }
  if (!trimmedMessage && parsedImages.images.length === 0) throw createHttpError('Message is required', 400);
  if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
    throw createHttpError('Message must be at most ' + MAX_MESSAGE_LENGTH + ' characters', 400);
  }
  // Bengali script in the message wins over an explicit 'en' hint; otherwise the requested/default language applies.
  const language = /[\u0980-\u09FF]/.test(trimmedMessage) ? 'bn' : parseLanguage(requestedLanguage);
  const imageDataUrls = parsedImages.images.map((image) => image.dataUrl);
  // An image-only message is stored as a marker ([ছবি]/[image]); the model must
  // never see it as the question text, or it answers the marker instead.
  const modelMessage = trimmedMessage || ' ';
  // Kado receives the validated inline data URL in this turn; the durable
  // Cloudinary URL is stored on the message row so history can render it later.
  const historyMessage = trimmedMessage || (language === 'en' ? '[image]' : '[ছবি]');
  const safeSubjectId =
    typeof subjectId === 'string' &&
    subjectId.trim().length > 0 &&
    subjectId.trim().length <= MAX_CHAT_ID_LENGTH
      ? subjectId.trim()
      : null;
  const safeSessionId =
    typeof sessionId === 'string' &&
    sessionId.trim().length > 0 &&
    sessionId.trim().length <= MAX_CHAT_ID_LENGTH
      ? sessionId.trim()
      : null;

  // Three independent reads before the model call: the subject name, the active
  // system prompt and the session's ownership. Running them one after another
  // added a round trip each to every reply, so they go together.
  const [subjectResult, config, ownedSession] = await Promise.all([
    safeSubjectId !== null
      ? supabase.from('subjects').select('name_en, name_bn').eq('id', safeSubjectId).single()
      : Promise.resolve({ data: null }),
    getAiConfigService(),
    safeSessionId
      ? supabase
          .from('ai_chat_sessions')
          .select('id, subject_id')
          .eq('id', safeSessionId)
          .eq('user_id', userId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const subjectData = (subjectResult?.data ?? null) as
    | { name_en?: string | null; name_bn?: string | null }
    | null;
  const subject = resolveChatSubject(safeSubjectId, subjectData, language);
  const hasSubject = subject.subjectId !== null;

  // Session ownership: a sessionId only counts when it belongs to this user. Otherwise start fresh
  // (never read or write another student's session).
  let history: { role: 'user' | 'assistant'; content: string }[] = [];
  const ownedRow = (ownedSession?.data ?? null) as { id: string; subject_id?: string | null } | null;

  // A follow-up inside an existing chat keeps the subject the chat was started
  // with: the app sends subjectId null once the student clears the picker.
  let subjectName = subject.subjectName;
  const sessionSubjectId = !hasSubject ? resolveFollowUpSubjectId(safeSubjectId, ownedRow?.subject_id) : null;
  if (sessionSubjectId) {
    const { data: sessionSubject } = await supabase
      .from('subjects')
      .select('name_en, name_bn')
      .eq('id', sessionSubjectId)
      .maybeSingle();
    subjectName = resolveChatSubject(
      sessionSubjectId,
      (sessionSubject ?? null) as { name_en?: string | null; name_bn?: string | null } | null,
      language,
    ).subjectName;
  }

  if (ownedRow) {
    const { data: rows, error: histError } = await supabase
      .from('ai_chat_messages')
      .select('id, role, content, created_at')
      .eq('session_id', ownedRow.id)
      // Twenty messages (ten exchanges) is what the agent forwards anyway; the
      // rest was fetched, trimmed and paid for as prompt tokens.
      .order('created_at', { ascending: false })
      .limit(20);
    if (histError) logger.error('Error loading AI chat history:', histError);
    history = [...(rows ?? [])]
      .sort(compareChatMessages)
      .filter((r) => r.role === 'user' || r.role === 'assistant')
      .map((r) => ({
        role: r.role as 'user' | 'assistant',
        // An earlier photo turn keeps its place as a plain marker instead of
        // being dropped, so the turns around it are not merged together.
        content:
          r.role === 'user' && isStoredImageMarker(String(r.content ?? ''))
            ? IMAGE_TURN_MARKER
            : String(r.content ?? ''),
      }));
  }

  // Durable image URLs are stored with the user message, separate from the
  // inline data URL that Kado receives in this turn.
  let storedImages: StoredChatImage[] = [];
  if (parsedImages.images.length > 0) {
    try {
      storedImages = await uploadChatImages(parsedImages.images, userId);
    } catch (uploadError) {
      logger.error(`Chat image upload failed: ${(uploadError as Error).message}`);
      const en = language === 'en';
      throw createHttpError(
        en ? 'The image could not be uploaded. Please try again.' : 'ছবিটি আপলোড করা যায়নি। আবার চেষ্টা করো।',
        502,
      );
    }
  }

  // The session exists before the model call so a streamed reply can carry its
  // id from the first event and a stopped reply can still save partial text.
  let activeSessionId: string | null = ownedRow?.id ?? null;
  let createdSession = false;

  const ensureSession = async (): Promise<string | null> => {
    if (activeSessionId) return activeSessionId;
    const { data: newSession, error: sessError } = await supabase
      .from('ai_chat_sessions')
      .insert({
        user_id: userId,
        session_title: historyMessage.substring(0, 30),
        ...(subject.subjectId ? { subject_id: subject.subjectId } : {}),
      })
      .select('id')
      .single();
    if (sessError) logger.error('Error creating AI chat session:', sessError);
    if (newSession?.id) {
      activeSessionId = newSession.id;
      createdSession = true;
    }
    return activeSessionId;
  };

  const cleanupTurn = async (): Promise<void> => {
    if (storedImages.length > 0) {
      await destroyChatImages(storedImages.map((image) => image.public_id));
      storedImages = [];
    }
    if (createdSession && activeSessionId) {
      await Promise.resolve(
        supabase.from('ai_chat_sessions').delete().eq('id', activeSessionId).eq('user_id', userId),
      );
      activeSessionId = null;
    }
  };

  // A stop before any reply text arrived is not a failed turn: keep the
  // student's message (and its durable photo) so it stays in the thread.
  const persistStoppedWithoutReply = async (): Promise<void> => {
    if (!activeSessionId) {
      await cleanupTurn();
      return;
    }
    const { error } = await supabase.from('ai_chat_messages').insert({
      session_id: activeSessionId,
      content: historyMessage,
      role: 'user',
      images: storedImages as unknown as Json,
    });
    if (error) {
      logger.error('Error saving stopped AI chat message:', error);
      await cleanupTurn();
    }
  };

  const persistTurn = async (
    assistantText: string,
    usage?: { promptTokenCount?: number; candidatesTokenCount?: number },
  ): Promise<void> => {
    if (!activeSessionId) return;
    const userAt = new Date();
    // The pair is one batch insert, so a shared created_at would leave their
    // order to a random uuid on reload. One millisecond apart keeps the user
    // turn strictly before its answer.
    const assistantAt = new Date(userAt.getTime() + 1);
    const writes: Promise<unknown>[] = [
      Promise.resolve(
        supabase.from('ai_chat_messages').insert([
          {
            session_id: activeSessionId,
            content: historyMessage,
            role: 'user',
            images: storedImages as unknown as Json,
            created_at: userAt.toISOString(),
          },
          {
            session_id: activeSessionId,
            content: assistantText,
            role: 'assistant',
            prompt_tokens: usage?.promptTokenCount || 0,
            completion_tokens: usage?.candidatesTokenCount || 0,
            created_at: assistantAt.toISOString(),
          },
        ]),
      ),
    ];
    // Every turn touches the session, so the chat list sorts by the latest
    // reply rather than by the last time the student changed subject. A fresh
    // session already carries this subject, so subject_id is only written when
    // the student switched subject inside an existing chat.
    writes.push(
      Promise.resolve(
        supabase
          .from('ai_chat_sessions')
          .update({
            last_active_at: new Date().toISOString(),
            ...(ownedRow && subject.subjectId && ownedRow.subject_id !== subject.subjectId
              ? { subject_id: subject.subjectId }
              : {}),
          })
          .eq('id', activeSessionId)
          .eq('user_id', userId),
      ),
    );
    await Promise.all(writes);
  };

  try {
    const turnSessionId = await ensureSession();
    if (turnSessionId) options.onSession?.(turnSessionId);

    const model = createKadoAgentModel({
      safetyIdentifier: deriveSafetyIdentifier(userId),
      temperature: config.temperature || 0.7,
    });
    const result = await runAgentTurn({
      model,
      executeTool: defaultToolRegistry.execute,
      userId,
      history,
      message: modelMessage,
      language,
      baseSystemPrompt: config.system_prompt,
      subjectHint: subjectName ? 'The currently selected subject is ' + subjectName : null,
      images: imageDataUrls,
      ...(chooseWebSearch(trimmedMessage, history) === 'off' ? { webSearch: 'off' as const } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.onDelta ? { onDelta: options.onDelta } : {}),
      ...(options.onInterrupted ? { onInterrupted: options.onInterrupted } : {}),
    });

    if (options.signal?.aborted) {
      const partial = result.reply.trim();
      if (!partial) {
        await persistStoppedWithoutReply();
        return { reply: '', sessionId: activeSessionId ?? ownedRow?.id ?? null, images: [], stopped: true };
      }
      await persistTurn(result.reply, result.usageMetadata);
      return { reply: result.reply, sessionId: activeSessionId, images: storedImages, stopped: true };
    }

    if (!result.reply.trim()) throw new Error('Empty AI reply');

    await persistTurn(result.reply, result.usageMetadata);

    return { reply: result.reply, sessionId: activeSessionId, images: storedImages, stopped: false };
  } catch (err: unknown) {
    if (err instanceof AgentAbortedError || options.signal?.aborted) {
      await persistStoppedWithoutReply();
      return { reply: '', sessionId: activeSessionId ?? ownedRow?.id ?? null, images: [], stopped: true };
    }

    const error = err as Error;
    if (error instanceof AgentTimeoutError) logger.warn('AI agent turn timed out');
    else if (error instanceof KadoApiError) logger.error(`KADO AI ERROR (status ${error.status}${error.code ? ' ' + error.code : ''}): ${error.message}`);
    else logger.error('CRITICAL AI ERROR: ' + error.message);

    await cleanupTurn();
    const failure = describeExamAssistantFailure(err, language);
    throw createHttpError(failure.message, failure.status);
  }
};

export const explainQuestionWithAiService = async (
  userId: string,
  question: unknown,
  requestedLanguage?: unknown,
) => {
  const language = parseLanguage(requestedLanguage);
  if (!question || typeof question !== 'object') {
    throw createHttpError('Question is required', 400);
  }

  const questionData = question as Record<string, unknown>;
  const prompt = `
You are an expert tutor. Explain the following question and its solution clearly.
Question: ${JSON.stringify(questionData)}
Respond only in ${language === 'en' ? 'English' : 'Bangla (বাংলা)'}.
Do not mention internal IDs or database details.
`;

  try {
    const config = await getAiConfigService();
    const explanation = await runKadoChatCompletion({
      safetyIdentifier: deriveSafetyIdentifier(userId),
      temperature: config.temperature || 0.7,
      messages: [{ role: 'user', content: prompt }],
    });
    if (!explanation.trim()) throw new Error('Empty AI explanation');
    return { explanation, lang: language };
  } catch (err: unknown) {
    logger.error(`CRITICAL AI EXPLANATION ERROR: ${(err as Error).message}`);
    const failure = describeExamAssistantFailure(err, language);
    throw createHttpError(failure.message, failure.status);
  }
};

export const generateVectorEmbedding = async (text: string): Promise<number[]> => {
  if (!isNonEmptyString(text)) {
    throw createHttpError('Text is required to generate embedding', 400);
  }

  try {
    const embeddingClient = getEmbeddingGeminiClient();
    const embeddingModel = embeddingClient.getGenerativeModel({ model: MODEL.embedding });
    
    // 👈 ডাটাবেস যেন ক্র্যাশ না করে তাই আমরা জোড় করে 768 ডাইমেনশন চাচ্ছি
    const requestPayload: any = {
      content: { role: 'user', parts: [{ text }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: 768 
    };
    
    const result = await embeddingModel.embedContent(requestPayload);
    return result.embedding.values;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to generate vector embedding';
    throw createHttpError(message, 502);
  }
};

export const syncVectorEmbeddingsService = async () => {
  return { message: 'Embedding sync is ready.' };
};

export const updateAiConfigService = async (payload: Record<string, unknown>) => {
  return payload;
};
