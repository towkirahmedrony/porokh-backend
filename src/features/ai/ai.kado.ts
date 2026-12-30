import { createHmac } from 'node:crypto';
import type { FunctionDeclaration } from '@google/generative-ai';
import type { AgentContent, AgentFunctionCall, AgentModel, AgentModelRequest, AgentModelResponse } from './ai.agent';

/**
 * Kado is the only AI provider for the Exam Assistant (student tutor chat and
 * question explanations). Requests always run here on the server: the API key
 * never reaches the frontend, the APK or a client-side environment variable.
 *
 * OpenAI-compatible Chat Completions: https://kado.so/docs/reference/chat
 */

const KADO_CHAT_COMPLETIONS_URL = 'https://api.kado.so/v1/chat/completions';
const KADO_MODEL = 'kado';
// Kado's built-in web search stays enabled: the model decides when a question
// needs current information (see the search rules in the system prompt).

const REQUEST_TIMEOUT_MS = 20_000;
/** Upstream 5xx: two retries with 1s then 2s backoff, then give up. Never a loop. */
const MAX_RETRIES = 2;

const BACKOFF_MS = [1_000, 2_000];
/** A 429 asking us to wait longer than this is reported to the student instead of retried. */
const MAX_HONORED_RETRY_AFTER_SECONDS = 2;

/** Per-request switches Kado exposes as headers, not body fields. */
export interface KadoRequestOptions {
  /**
   * 'off' sends `x-kado-web-search: off`, so the model answers from knowledge
   * instead of spending a search round trip on a stable textbook question.
   * Omitted means search stays available and the model decides.
   */
  webSearch?: 'off';
}

export class KadoApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, opts: { code?: string; retryAfterSeconds?: number } = {}) {
    super(message);
    this.name = 'KadoApiError';
    this.status = status;
    this.code = opts.code;
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

export const getKadoApiKey = (): string => {
  const key = process.env.KADO_API_KEY;
  if (!key) throw new KadoApiError('Missing environment variable: KADO_API_KEY', 0);
  return key;
};

/**
 * Stable, non-PII per-student identifier for Kado's `safety_identifier`.
 * HMAC-SHA256 of the verified Supabase user id with a server-side secret, so
 * one student keeps the same id across devices, sessions and conversations
 * while no email, phone number or raw user id ever leaves the server.
 */
export const deriveSafetyIdentifier = (userId: string): string => {
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new KadoApiError('A verified user id is required for safety_identifier', 0);
  }
  const secret = process.env.KADO_IDENTIFIER_SECRET || getKadoApiKey();
  const digest = createHmac('sha256', secret).update(`porokh:exam-assistant:${userId.trim()}`).digest('hex');
  return `usr_${digest.slice(0, 32)}`;
};

export interface KadoToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type KadoContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface KadoMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null | KadoContentPart[];
  tool_calls?: KadoToolCall[];
  tool_call_id?: string;
}

interface KadoErrorBody {
  error?: { message?: string; type?: string; code?: string };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const parseRetryAfterSeconds = (value: string | null | undefined): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
};

/**
 * A daily/quota 429 is terminal for the day: retrying it only burns the
 * student's remaining allowance. Rate and concurrency 429s stay retryable.
 */
const isQuotaExhausted = (code: string | undefined): boolean =>
  typeof code === 'string' && /daily|quota|allowance/i.test(code);

/**
 * One Chat Completions request with bounded retries.
 *
 * `fetchImpl` is injectable so tests never spend production quota.
 */
export const callKadoChatCompletion = async (
  body: Record<string, unknown>,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  opts: KadoRequestOptions = {},
): Promise<Record<string, unknown>> => {
  let retriesUsed = 0;

  for (;;) {
    let response: Response;
    try {
      response = await fetchImpl(KADO_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getKadoApiKey()}`,
          'Content-Type': 'application/json',
          ...(opts.webSearch === 'off' ? { 'x-kado-web-search': 'off' } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // A request that already burned the whole timeout is not a quick
      // transport blip: retrying it waits the same 20s again while the agent
      // deadline (25s) is already gone, so report the failure instead.
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (!timedOut && retriesUsed < MAX_RETRIES) {
        await delay(BACKOFF_MS[retriesUsed]);
        retriesUsed += 1;
        continue;
      }
      throw new KadoApiError('Kado request failed before a response arrived', 0);
    }

    if (response.ok) {
      const payload = await response.json().catch(() => null);
      // The key never appears in the payload, and only the choice is used by callers.
      return (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    }

    const errorBody = (await response.json().catch(() => null)) as KadoErrorBody | null;
    const code = errorBody?.error?.code;
    const message = errorBody?.error?.message || `Kado request failed with status ${response.status}`;
    const retryAfterSeconds = parseRetryAfterSeconds(response.headers?.get?.('retry-after'));

    const retryable =
      response.status >= 500 ||
      (response.status === 429 &&
        !isQuotaExhausted(code) &&
        (retryAfterSeconds ?? 0) <= MAX_HONORED_RETRY_AFTER_SECONDS);

    if (retryable && retriesUsed < MAX_RETRIES) {
      const waitMs = retryAfterSeconds !== undefined ? retryAfterSeconds * 1000 : BACKOFF_MS[retriesUsed];
      retriesUsed += 1;
      await delay(waitMs);
      continue;
    }

    throw new KadoApiError(message, response.status, { code, retryAfterSeconds });
  }
};

const readUsage = (data: Record<string, unknown>) => {
  const usage = (data.usage ?? {}) as Record<string, unknown>;
  const read = (field: string): number => (typeof usage[field] === 'number' ? (usage[field] as number) : 0);
  return {
    promptTokenCount: read('prompt_tokens'),
    candidatesTokenCount: read('completion_tokens'),
    totalTokenCount: read('total_tokens'),
  };
};

/** The tool declarations are already JSON Schema apart from the type casing. */
interface DeclaredSchema {
  type: string;
  description?: string;
  enum?: unknown[];
  properties?: Record<string, DeclaredSchema>;
  items?: DeclaredSchema;
  required?: string[];
}

export const toKadoSchema = (schema: DeclaredSchema): Record<string, unknown> => {
  const out: Record<string, unknown> = { type: String(schema.type).toLowerCase() };
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toKadoSchema(value)]),
    );
    out.additionalProperties = false;
  }
  if (schema.items) out.items = toKadoSchema(schema.items);
  if (schema.required) out.required = schema.required;
  return out;
};

export const toKadoTools = (declarations: FunctionDeclaration[]) =>
  declarations.map((declaration) => ({
    type: 'function' as const,
    function: {
      name: declaration.name,
      description: declaration.description ?? '',
      parameters: declaration.parameters
        ? toKadoSchema(declaration.parameters as unknown as DeclaredSchema)
        : { type: 'object', properties: {} },
    },
  }));

const parseToolArgs = (raw: unknown): Record<string, unknown> => {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

/**
 * Agent contents -> OpenAI-compatible messages (system, user, assistant with
 * tool_calls, tool results). Kado needs each tool result tied to the call id
 * that produced it, so the id travels with the call through the agent loop.
 */
export const toKadoMessages = (req: AgentModelRequest): KadoMessage[] => {
  const messages: KadoMessage[] = [];
  if (req.systemInstruction) messages.push({ role: 'system', content: req.systemInstruction });

  let pendingToolCalls: KadoToolCall[] = [];
  const consumedCallIds = new Set<string>();

  const takeCallId = (name: string, explicitId?: string): string => {
    if (explicitId) {
      consumedCallIds.add(explicitId);
      return explicitId;
    }
    const match = pendingToolCalls.find((c) => c.function.name === name && !consumedCallIds.has(c.id));
    if (match) {
      consumedCallIds.add(match.id);
      return match.id;
    }
    return `call_${name}`;
  };

  for (const content of req.contents as AgentContent[]) {
    if (content.role === 'model') {
      const text = content.parts
        .map((part) => part.text)
        .filter((part): part is string => typeof part === 'string')
        .join('\n');
      const calls: KadoToolCall[] = content.parts
        .filter((part) => part.functionCall)
        .map((part, index) => {
          const call = part.functionCall as AgentFunctionCall;
          return {
            id: call.id || `call_${index}_${call.name}`,
            type: 'function' as const,
            function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          };
        });
      pendingToolCalls = calls;
      consumedCallIds.clear();
      messages.push({
        role: 'assistant',
        content: text || null,
        ...(calls.length > 0 ? { tool_calls: calls } : {}),
      });
      continue;
    }

    const toolParts = content.parts.filter((part) => part.functionResponse);
    for (const part of toolParts) {
      const response = part.functionResponse!;
      messages.push({
        role: 'tool',
        tool_call_id: takeCallId(response.name, response.id),
        content: JSON.stringify(response.response ?? {}),
      });
    }

    const text = content.parts
      .map((part) => part.text)
      .filter((part): part is string => typeof part === 'string')
      .join('\n');
    const images = content.parts
      .map((part) => part.image?.dataUrl)
      .filter((url): url is string => typeof url === 'string' && url.startsWith('data:image/'));

    if (images.length > 0) {
      // Kado takes images as image_url parts with an inline base64 data URL
      // (remote URLs are rejected), next to the question text.
      messages.push({
        role: 'user',
        content: [
          ...(text ? [{ type: 'text' as const, text }] : []),
          ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
        ],
      });
    } else if (text) {
      messages.push({ role: 'user', content: text });
    }
  }

  return messages;
};

/**
 * Production adapter over Kado Chat Completions for the student agent loop.
 * Tool calls come back in OpenAI form and are mapped to the loop's shape.
 */
export const createKadoAgentModel = (opts: {
  safetyIdentifier: string;
  temperature: number;
  fetchImpl?: FetchLike;
}): AgentModel => ({
  generateContent: async (req: AgentModelRequest): Promise<AgentModelResponse> => {
    const body: Record<string, unknown> = {
      model: KADO_MODEL,
      safety_identifier: opts.safetyIdentifier,
      temperature: opts.temperature,
      messages: toKadoMessages(req),
    };
    if (req.tools && req.tools.length > 0) body.tools = toKadoTools(req.tools);

    const data = await callKadoChatCompletion(
      body,
      opts.fetchImpl,
      req.webSearch === 'off' ? { webSearch: 'off' } : {},
    );
    const choices = data.choices as Array<{ message?: Record<string, unknown> }> | undefined;
    const message = choices?.[0]?.message ?? {};
    const rawCalls = Array.isArray(message.tool_calls) ? (message.tool_calls as KadoToolCall[]) : [];

    const functionCalls: AgentFunctionCall[] = rawCalls
      .map((call, index) => ({
        id: typeof call?.id === 'string' && call.id ? call.id : `call_${index}`,
        name: typeof call?.function?.name === 'string' ? call.function.name : '',
        args: parseToolArgs(call?.function?.arguments),
      }))
      .filter((call) => call.name.length > 0);

    const text = typeof message.content === 'string' ? message.content : '';
    const usage = (data.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };

    return {
      text: () => text,
      functionCalls: () => functionCalls,
      usageMetadata: readUsage(data),
    };
  },
});

/** Single-turn completion for the explanation endpoint (no tools, no loop). */
export const runKadoChatCompletion = async (
  opts: { safetyIdentifier: string; messages: KadoMessage[]; temperature: number },
  fetchImpl?: FetchLike,
): Promise<string> => {
  const data = await callKadoChatCompletion(
    {
      model: KADO_MODEL,
      safety_identifier: opts.safetyIdentifier,
      temperature: opts.temperature,
      messages: opts.messages,
    },
    fetchImpl,
  );
  const choices = data.choices as Array<{ message?: { content?: unknown } }> | undefined;
  const content = choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
};
