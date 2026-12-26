import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase } from '../../config/supabase';
import logger from '../../lib/utils/logger';
import { parseLanguage } from '../../lib/utils/language';
import { AgentTimeoutError, createGeminiAgentModel, runAgentTurn } from './ai.agent';
import { defaultToolRegistry } from './ai.agent.tools';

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

const MODEL = {
  chat: 'gemini-2.5-flash',
  embedding: 'gemini-embedding-001', // 👈 নতুন আপডেট করা মডেল
} as const;

const MAX_MESSAGE_LENGTH = 1200;
// Mirrors the tool-layer MAX_ID cap. Ids are uuid or short text, so a longer
// value is not authoritative and degrades to "none" instead of erroring.
const MAX_CHAT_ID_LENGTH = 128;
const DEFAULT_SYSTEM_PROMPT =
  'You are ParaSathi AI, a helpful Bengali study tutor for Bangladeshi students. Explain clearly, avoid hallucinations, and tell students to verify important information.';

let genAiClient: GoogleGenerativeAI | null = null;
let embeddingGenAiClient: GoogleGenerativeAI | null = null;

/**
 * Shared Gemini client for the student AI Assistant (chat and explanations).
 * Question extraction uses its own provider credential instead.
 */
export const getGeminiClient = (): GoogleGenerativeAI => {
  if (!genAiClient) {
    genAiClient = new GoogleGenerativeAI(getEnvOrThrow('GEMINI_API_KEY'));
  }
  return genAiClient;
};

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

export const chatWithAiService = async (
  userId: string,
  sessionId: string | null,
  message: string,
  subjectId?: string | null,
  requestedLanguage?: unknown,
) => {
  const trimmedMessage = typeof message === 'string' ? message.trim() : '';
  if (!trimmedMessage) throw createHttpError('Message is required', 400);
  if (trimmedMessage.length > MAX_MESSAGE_LENGTH) {
    throw createHttpError('Message must be at most ' + MAX_MESSAGE_LENGTH + ' characters', 400);
  }
  // Bengali script in the message wins over an explicit 'en' hint; otherwise the requested/default language applies.
  const language = /[\u0980-\u09FF]/.test(trimmedMessage) ? 'bn' : parseLanguage(requestedLanguage);
  const safeSubjectId =
    typeof subjectId === 'string' &&
    subjectId.trim().length > 0 &&
    subjectId.trim().length <= MAX_CHAT_ID_LENGTH
      ? subjectId.trim()
      : null;
  let subjectData: { name_en?: string | null; name_bn?: string | null } | null = null;
  if (safeSubjectId !== null) {
    const { data } = await supabase
      .from('subjects')
      .select('name_en, name_bn')
      .eq('id', safeSubjectId)
      .single();
    subjectData = data ?? null;
  }
  const subject = resolveChatSubject(safeSubjectId, subjectData, language);
  const hasSubject = subject.subjectId !== null;
  const subjectName = subject.subjectName;

  const config = await getAiConfigService();

  // Session ownership: a sessionId only counts when it belongs to this user. Otherwise start fresh
  // (never read or write another student's session).
  let activeSessionId: string | null = null;
  let history: { role: 'user' | 'assistant'; content: string }[] = [];
  const safeSessionId =
    typeof sessionId === 'string' &&
    sessionId.trim().length > 0 &&
    sessionId.trim().length <= MAX_CHAT_ID_LENGTH
      ? sessionId.trim()
      : null;
  if (safeSessionId) {
    const { data: owned } = await supabase
      .from('ai_chat_sessions')
      .select('id')
      .eq('id', safeSessionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (owned) {
      activeSessionId = owned.id;
      const { data: rows, error: histError } = await supabase
        .from('ai_chat_messages')
        .select('role, content')
        .eq('session_id', activeSessionId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(10);
      if (histError) logger.error('Error loading AI chat history:', histError);
      history = [...(rows ?? [])]
        .reverse()
        .filter((r) => r.role === 'user' || r.role === 'assistant')
        .map((r) => ({ role: r.role as 'user' | 'assistant', content: String(r.content ?? '') }));
    }
  }

  try {
    const model = createGeminiAgentModel(getGeminiClient(), {
      model: MODEL.chat,
      temperature: config.temperature || 0.7,
    });
    const result = await runAgentTurn({
      model,
      executeTool: defaultToolRegistry.execute,
      userId,
      history,
      message: trimmedMessage,
      language,
      baseSystemPrompt: config.system_prompt,
      subjectHint: subject.subjectName ? 'The currently selected subject is ' + subject.subjectName : null,
    });
    if (!result.reply.trim()) throw new Error('Empty AI reply');

    const usage = result.usageMetadata;
    if (!activeSessionId) {
      const { data: newSession, error: sessError } = await supabase
        .from('ai_chat_sessions')
        .insert({
          user_id: userId,
          session_title: trimmedMessage.substring(0, 30),
          ...(subject.subjectId ? { subject_id: subject.subjectId } : {}),
        })
        .select('id')
        .single();
      if (sessError) logger.error('Error creating AI chat session:', sessError);
      if (newSession) activeSessionId = newSession.id;
    } else if (subject.subjectId) {
      await supabase.from('ai_chat_sessions')
        .update({ subject_id: subject.subjectId, last_active_at: new Date().toISOString() })
        .eq('id', activeSessionId)
        .eq('user_id', userId);
    }

    if (activeSessionId) {
      await supabase.from('ai_chat_messages').insert([
        { session_id: activeSessionId, content: trimmedMessage, role: 'user' },
        {
          session_id: activeSessionId,
          content: result.reply,
          role: 'assistant',
          prompt_tokens: usage?.promptTokenCount || 0,
          completion_tokens: usage?.candidatesTokenCount || 0,
        },
      ]);
    }

    return { reply: result.reply, sessionId: activeSessionId };
  } catch (err: unknown) {
    const error = err as Error;
    if (error instanceof AgentTimeoutError) logger.warn('AI agent turn timed out');
    else logger.error('CRITICAL AI ERROR: ' + error.message);

    return {
      reply: language === 'en'
        ? 'Sorry, AI is unable to answer right now. Please try again later.'
        : 'দুঃখিত, এই মুহূর্তে AI উত্তর দিতে পারছে না। পরে আবার চেষ্টা করুন।',
      sessionId: activeSessionId,
    };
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
    const model = getGeminiClient().getGenerativeModel({
      model: MODEL.chat,
      generationConfig: { temperature: config.temperature || 0.7 },
    });
    const result = await model.generateContent(prompt);
    return { explanation: result.response.text(), lang: language };
  } catch (err: unknown) {
    logger.error(`CRITICAL AI EXPLANATION ERROR: ${(err as Error).message}`);
    return {
      explanation: language === 'en'
        ? 'Sorry, an explanation is not available right now.'
        : 'দুঃখিত, এই মুহূর্তে ব্যাখ্যা পাওয়া যাচ্ছে না।',
      lang: language,
    };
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
