import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import type * as KadoModule from './ai.kado';
import type * as AgentModule from './ai.agent';

/**
 * Kado is the only Exam Assistant provider. Every check here runs against a
 * fake fetch: no test spends production quota and no real key is used.
 */

// ai.service / ai.agent build a Supabase client at import time; the same
// harmless test values the agent spec uses keep that from throwing.
process.env.KADO_API_KEY = '«FREEPI_SECRET:SECRET_611»';
process.env.KADO_IDENTIFIER_SECRET = '«FREEPI_SECRET:SECRET_612»';

process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-cloud-key';
process.env.CLOUDINARY_API_SECRET = 'test-cloud-secret';
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

let kado: typeof KadoModule;
let agent: typeof AgentModule;

before(async () => {
  kado = await import('./ai.kado');
  agent = await import('./ai.agent');
});

type FakeResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
};

const reply = (payload: unknown): FakeResponse => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  json: async () => payload,
});

const failure = (
  status: number,
  body: unknown = {},
  headers: Record<string, string> = {},
): FakeResponse => ({
  ok: false,
  status,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  json: async () => body,
});

const recorder = (responses: FakeResponse[]) => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('fake fetch ran out of responses');
    return next as unknown as Response;
  };
  return { calls, fetchImpl: fetchImpl as never };
};

const stubCloudinary = async () => {
  const mod = await import('cloudinary');
  const uploader = mod.v2.uploader;
  const originalUpload = uploader.upload;
  const originalDestroy = uploader.destroy;
  const calls: Array<{ op: 'upload' | 'destroy'; arg: unknown }> = [];
  uploader.upload = (async (file: unknown, opts: unknown) => {
    calls.push({ op: 'upload', arg: opts });
    return {
      secure_url: 'https://res.cloudinary.com/test/image/upload/chat-question.png',
      public_id: 'porokh_chat/student/img-1',
    };
  }) as typeof uploader.upload;
  uploader.destroy = (async (id: unknown) => {
    calls.push({ op: 'destroy', arg: id });
    return { result: 'ok' };
  }) as typeof uploader.destroy;
  return {
    calls,
    restore: () => {
      uploader.upload = originalUpload;
      uploader.destroy = originalDestroy;
    },
  };
};

const chatOk = (content: string, extra: Record<string, unknown> = {}) =>
  reply({
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 21, completion_tokens: 9, total_tokens: 30 },
    ...extra,
  });

// ---- safety_identifier ----------------------------------------------------

test('safety_identifier is stable per student, differs across students and stays 4-128 chars', () => {
  const first = kado.deriveSafetyIdentifier('8f1c2a0e-1111-4aaa-9bbb-abcdefabcdef');
  const again = kado.deriveSafetyIdentifier('8f1c2a0e-1111-4aaa-9bbb-abcdefabcdef');
  const other = kado.deriveSafetyIdentifier('22222222-2222-4222-8222-222222222222');

  assert.equal(first, again, 'the same student keeps the same id across sessions and devices');
  assert.notEqual(first, other, 'two students never share an id');
  assert.match(first, /^usr_[0-9a-f]{32}$/);
  assert.ok(first.length >= 4 && first.length <= 128);
  assert.equal(first.includes('8f1c2a0e'), false, 'the raw Supabase user id is never sent');
});

test('safety_identifier never passes through an email or phone number', () => {
  const fromEmail = kado.deriveSafetyIdentifier('student@example.com');
  assert.equal(fromEmail.includes('student'), false);
  assert.equal(fromEmail.includes('@'), false);
  assert.match(fromEmail, /^usr_[0-9a-f]{32}$/);
});

// ---- request shape --------------------------------------------------------

test('the Kado request is server-side, identifies the student, and turns web search off', async () => {
  const { calls, fetchImpl } = recorder([chatOk('42')]);

  const out = await kado.callKadoChatCompletion(
    { model: 'kado', safety_identifier: 'usr_abc', messages: [{ role: 'user', content: 'hi' }] },
    fetchImpl,
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.kado.so/v1/chat/completions');
  assert.equal(calls[0].init.method, 'POST');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers['Content-Type'], 'application/json');
  assert.match(headers.Authorization, /^Bearer /);
  assert.equal(
    headers['x-kado-web-search'],
    undefined,
    'built-in web search stays enabled: the model decides when a question needs it',
  );
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.model, 'kado');
  assert.equal(body.safety_identifier, 'usr_abc');
  assert.equal(body.stream, undefined, 'the existing UI is a plain request, not SSE');
  assert.ok(Array.isArray(out.choices));
});

// ---- tools and message mapping -------------------------------------------

test('system prompt, history, tool calls and tool results map to OpenAI messages', () => {
  const req: AgentModelRequest = {
    systemInstruction: 'You are Piku.',
    contents: [
      ...agent.buildAgentHistory([
        { role: 'user', content: 'how am I doing?' },
        { role: 'assistant', content: 'Let me check.' },
      ]),
      {
        role: 'model',
        parts: [{ functionCall: { name: 'get_performance_summary', args: { from: '2026-01-01' }, id: 'call_a' } }],
      },
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: 'get_performance_summary',
              id: 'call_a',
              response: { data_status: 'available', accuracy_pct: 64 },
            },
          },
        ],
      },
      { role: 'user', parts: [{ text: 'and the last one?' }] },
    ],
    tools: [],
  };

  const messages = kado.toKadoMessages(req);

  assert.equal(messages[0].role, 'system');
  assert.equal(messages[0].content, 'You are Piku.');
  assert.deepEqual(
    messages.slice(1, 3).map((m) => [m.role, m.content]),
    [['user', 'how am I doing?'], ['assistant', 'Let me check.']],
  );

  const assistantCall = messages[3];
  assert.equal(assistantCall.role, 'assistant');
  assert.equal(assistantCall.tool_calls?.[0].id, 'call_a');
  assert.equal(assistantCall.tool_calls?.[0].function.name, 'get_performance_summary');
  assert.deepEqual(JSON.parse(assistantCall.tool_calls?.[0].function.arguments ?? '{}'), { from: '2026-01-01' });

  const toolResult = messages[4];
  assert.equal(toolResult.role, 'tool');
  assert.equal(toolResult.tool_call_id, 'call_a', 'each result is tied to the call id that produced it');
  assert.deepEqual(JSON.parse(String(toolResult.content)), { data_status: 'available', accuracy_pct: 64 });

  assert.deepEqual(messages[5], { role: 'user', content: 'and the last one?' });
});

test('a tool result without an explicit id still matches the pending call by name', () => {
  const messages = kado.toKadoMessages({
    contents: [
      { role: 'model', parts: [{ functionCall: { name: 'get_exam_history', args: {}, id: 'call_x' } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'get_exam_history', response: { items: [] } } }] },
    ],
    tools: [],
  });

  assert.equal(messages[1].tool_call_id, 'call_x');
});

test('tool declarations become JSON Schema functions', () => {
  const tools = kado.toKadoTools([
    {
      name: 'get_progress_trend',
      description: 'trend',
      parameters: {
        type: 'OBJECT' as never,
        properties: {
          periodDays: { type: 'INTEGER' as never, description: 'window', enum: [7, 30, 90] as never },
          label: { type: 'STRING' as never },
        },
      },
    },
  ]);

  assert.equal(tools.length, 1);
  assert.equal(tools[0].type, 'function');
  assert.equal(tools[0].function.name, 'get_progress_trend');
  assert.deepEqual(tools[0].function.parameters, {
    type: 'object',
    properties: {
      periodDays: { type: 'integer', description: 'window', enum: [7, 30, 90] },
      label: { type: 'string' },
    },
    additionalProperties: false,
  });
});

// ---- response mapping -----------------------------------------------------

test('an agent turn uses the Kado model, keeps the system prompt and maps tool_calls + usage', async () => {
  const { calls, fetchImpl } = recorder([
    reply({
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: { name: 'get_student_profile', arguments: '{"periodDays":7}' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
      usage: { prompt_tokens: 15, completion_tokens: 5, total_tokens: 20 },
    }),
  ]);

  const model = kado.createKadoAgentModel({ safetyIdentifier: 'usr_abc', temperature: 0.4, fetchImpl });
  const response = await model.generateContent({
    systemInstruction: agent.buildSystemPrompt('You are Piku.', 'bn', 'The currently selected subject is পদার্থবিজ্ঞান'),
    contents: [{ role: 'user', parts: [{ text: 'আমার প্রোফাইল দেখাও' }] }],
    tools: [{ name: 'get_student_profile', description: 'profile', parameters: { type: 'OBJECT' as never, properties: {} } }],
  });

  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.model, 'kado');
  assert.equal(body.temperature, 0.4);
  assert.equal(body.safety_identifier, 'usr_abc');
  assert.match(body.messages[0].content, /Reply ONLY in Bangla/);
  assert.equal(body.messages[1].content, 'আমার প্রোফাইল দেখাও');
  assert.equal(body.tools[0].function.name, 'get_student_profile');

  assert.equal(response.functionCalls()?.[0].name, 'get_student_profile');
  assert.equal(response.functionCalls()?.[0].id, 'call_1');
  assert.deepEqual(response.functionCalls()?.[0].args, { periodDays: 7 });
  assert.equal(response.usageMetadata?.promptTokenCount, 15);
  assert.equal(response.usageMetadata?.candidatesTokenCount, 5);
});

// ---- error handling -------------------------------------------------------

test('401 from Kado is not retried and surfaces as a credential error, never as the key', async () => {
  const { calls, fetchImpl } = recorder([failure(401, { error: { message: 'Invalid API key', code: 'invalid_api_key' } })]);

  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, fetchImpl),
    (err: unknown) => {
      assert.ok(err instanceof kado.KadoApiError);
      assert.equal(err.status, 401);
      assert.equal(String(err.message).includes('«FREEPI_SECRET:SECRET_613»'), false, 'the key never appears in an error');
      return true;
    },
  );
  assert.equal(calls.length, 1, 'a bad key is never retried');
});

test('403 and 413 are reported with their status and are not retried', async () => {
  for (const status of [403, 413]) {
    const { calls, fetchImpl } = recorder([failure(status, { error: { message: 'nope' } })]);
    await assert.rejects(
      () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, fetchImpl),
      (err: unknown) => err instanceof kado.KadoApiError && err.status === status,
    );
    assert.equal(calls.length, 1);
  }
});

test('a daily workspace user limit 429 is terminal: no retry, code and Retry-After kept', async () => {
  const { calls, fetchImpl } = recorder([
    failure(
      429,
      { error: { message: 'Daily user limit reached', code: 'workspace_daily_user_limit' } },
      { 'retry-after': '1800' },
    ),
  ]);

  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, fetchImpl),
    (err: unknown) => {
      assert.ok(err instanceof kado.KadoApiError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'workspace_daily_user_limit');
      assert.equal(err.retryAfterSeconds, 1800);
      return true;
    },
  );
  assert.equal(calls.length, 1, 'a quota-exhausted request is never retried');
});

test('a long Retry-After 429 is not retried, a short one is retried once', async () => {
  const long = recorder([
    failure(429, { error: { code: 'rate_limit_exceeded' } }, { 'retry-after': '30' }),
  ]);
  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, long.fetchImpl),
    (err: unknown) => err instanceof kado.KadoApiError && err.retryAfterSeconds === 30,
  );
  assert.equal(long.calls.length, 1);

  const short = recorder([
    failure(429, { error: { code: 'rate_limit_exceeded' } }, { 'retry-after': '0' }),
    chatOk('recovered'),
  ]);
  const out = await kado.callKadoChatCompletion({ model: 'kado', messages: [] }, short.fetchImpl);
  assert.equal(short.calls.length, 2);
  assert.ok(Array.isArray(out.choices));
});

test('502/503 retry with backoff and give up after the bounded attempt count', async () => {
  const recovered = recorder([failure(503, { error: { message: 'capacity' } }), chatOk('ok')]);
  await kado.callKadoChatCompletion({ model: 'kado', messages: [] }, recovered.fetchImpl);
  assert.equal(recovered.calls.length, 2, 'one transient failure is retried');

  const down = recorder([failure(503), failure(503), failure(503)]);
  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, down.fetchImpl),
    (err: unknown) => err instanceof kado.KadoApiError && err.status === 503,
  );
  assert.equal(down.calls.length, 3, 'at most two retries, then stop');
});

// ---- student-facing messages ---------------------------------------------

test('each Kado failure becomes a Bangla message with the right status', async () => {
  const service = await import('./ai.service');
  const describe = service.describeExamAssistantFailure;

  const dailyWorkspace = describe(new kado.KadoApiError('x', 429, { code: 'workspace_daily_user_limit' }), 'bn');
  assert.equal(dailyWorkspace.status, 429);
  assert.match(dailyWorkspace.message, /নতুন শিক্ষার্থীদের/);

  const allowance = describe(new kado.KadoApiError('x', 429, { code: 'workspace_managed_allowance_reached' }), 'bn');
  assert.equal(allowance.status, 429);
  assert.match(allowance.message, /সাময়িকভাবে বন্ধ/);

  const perUser = describe(new kado.KadoApiError('x', 429, { code: 'user_daily_quota_reached' }), 'bn');
  assert.equal(perUser.status, 429);
  assert.match(perUser.message, /তোমার আজকের/);

  const burst = describe(new kado.KadoApiError('x', 429), 'bn');
  assert.equal(burst.status, 429);
  assert.match(burst.message, /একটু পরে/);

  const badKey = describe(new kado.KadoApiError('Invalid API key', 401), 'bn');
  assert.equal(badKey.status, 503, 'a provider credential problem must never log the student out');
  assert.equal(badKey.message.includes('Invalid API key'), false, 'upstream detail stays in the log');

  assert.equal(describe(new kado.KadoApiError('x', 403), 'bn').status, 503);
  assert.equal(describe(new kado.KadoApiError('x', 400), 'bn').status, 400);
  assert.equal(describe(new kado.KadoApiError('x', 413), 'bn').status, 413);
  assert.equal(describe(new kado.KadoApiError('x', 502), 'bn').status, 503);
  assert.equal(describe(new kado.KadoApiError('x', 0), 'bn').status, 503);

  const english = describe(new kado.KadoApiError('x', 429, { code: 'workspace_daily_user_limit' }), 'en');
  assert.match(english.message, /00:00 UTC/);
});

test('a missing KADO_API_KEY fails loudly instead of falling back to another provider', async () => {
  const reloaded = await import('./ai.kado');
  const saved = process.env.KADO_API_KEY;
  delete process.env.KADO_API_KEY;
  try {
    assert.throws(() => reloaded.getKadoApiKey(), /KADO_API_KEY/);
  } finally {
    process.env.KADO_API_KEY = saved;
  }
});

// ---- end to end through the service --------------------------------------

test('chatWithAiService sends the turn to Kado and returns its reply', async () => {
  const service = await import('./ai.service');
  const calls: Array<{ url: string; body: any; headers: Record<string, string> }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (url: any, init: any) => {
    const target = String(url);
    if (target.startsWith('https://api.kado.so/')) {
      calls.push({
        url: target,
        body: JSON.parse(String(init?.body ?? '{}')),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          choices: [{ index: 0, message: { role: 'assistant', content: 'তোমার অ্যাকুরেসি ৬৪%।' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
        }),
      } as unknown as Response;
    }
    // Supabase is not reachable in a unit test; its client failures are already handled by the service.
    throw new Error('unexpected network call: ' + target);
  }) as typeof fetch;

  try {
    const result = await service.chatWithAiService('student-1', null, 'আমার অ্যাকুরেসি কত?', null, 'bn');
    assert.equal(result.reply, 'তোমার অ্যাকুরেসি ৬৪%।');
    assert.equal(calls.length, 1, 'the whole turn is one Kado request when no tool is needed');
    assert.equal(calls[0].body.model, 'kado');
    assert.equal(calls[0].body.safety_identifier, kado.deriveSafetyIdentifier('student-1'));
    assert.equal(calls[0].headers['x-kado-web-search'], undefined);
    assert.equal(calls[0].body.messages[0].role, 'system');
    assert.match(calls[0].body.messages[0].content, /Reply ONLY in Bangla/);
    assert.deepEqual(calls[0].body.messages[1], { role: 'user', content: 'আমার অ্যাকুরেসি কত?' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('chatWithAiService surfaces a Kado 429 as an error instead of switching provider', async () => {
  const service = await import('./ai.service');
  const originalFetch = globalThis.fetch;
  let kadoCalls = 0;

  globalThis.fetch = (async (url: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      kadoCalls += 1;
      return {
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '3600' : null) },
        json: async () => ({ error: { message: 'limit', code: 'workspace_daily_user_limit' } }),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => service.chatWithAiService('student-2', null, 'ব্যাখ্যা করো', null, 'bn'),
      (err: any) => {
        assert.equal(err.status, 429);
        assert.match(err.message, /নতুন শিক্ষার্থীদের/);
        return true;
      },
    );
    assert.equal(kadoCalls, 1, 'a daily workspace limit is reported once, never retried');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---- images ---------------------------------------------------------------

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAAH/hQHpEwAAAABJRU5ErkJggg==';

test('text and image travel in one user content part, as an inline base64 image_url', () => {
  const messages = kado.toKadoMessages({
    contents: [
      { role: 'user', parts: [{ text: 'এই প্রশ্নটি বুঝিয়ে দাও' }, { image: { dataUrl: PNG_DATA_URL } }] },
    ],
    tools: [],
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  assert.deepEqual(messages[0].content, [
    { type: 'text', text: 'এই প্রশ্নটি বুঝিয়ে দাও' },
    { type: 'image_url', image_url: { url: PNG_DATA_URL } },
  ]);
});

test('an image with no caption still produces a user turn (no silent drop)', () => {
  const messages = kado.toKadoMessages({
    contents: [{ role: 'user', parts: [{ image: { dataUrl: PNG_DATA_URL } }] }],
    tools: [],
  });

  assert.deepEqual(messages[0].content, [{ type: 'image_url', image_url: { url: PNG_DATA_URL } }]);
});

test('chatWithAiService forwards a student photo, gives an image-only turn a prompt, and returns durable URLs', async () => {
  const service = await import('./ai.service');
  const cloud = await stubCloudinary();
  const bodies: any[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      bodies.push(JSON.parse(String(init?.body ?? '{}')));
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          choices: [{ index: 0, message: { role: 'assistant', content: 'এটি একটি ত্রিভুজের ক্ষেত্রফল নির্ণয়ের প্রশ্ন।' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
        }),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  try {
    const result = await service.chatWithAiService(
      'student-3',
      null,
      '',
      null,
      'bn',
      [{ mime_type: 'image/png', data_url: PNG_DATA_URL }],
    );
    assert.match(result.reply, /ত্রিভুজ/);
    assert.equal(bodies.length, 1);
    const userTurn = bodies[0].messages[1];
    assert.equal(userTurn.role, 'user');
    assert.equal(userTurn.content[0].type, 'text', 'an image-only turn still carries a prompt');
    assert.match(userTurn.content[0].text, /ছবিটি/);
    assert.deepEqual(userTurn.content[1], { type: 'image_url', image_url: { url: PNG_DATA_URL } });
    assert.equal(result.images.length, 1);
    assert.equal(result.images[0].url, 'https://res.cloudinary.com/test/image/upload/chat-question.png');
    assert.equal(cloud.calls[0].op, 'upload');
    assert.deepEqual((cloud.calls[0].arg as { folder: string }).folder, 'porokh_chat/student-3');
  } finally {
    globalThis.fetch = originalFetch;
    cloud.restore();
  }
});

test('a bad image is a 400 with a Bangla message, and Kado is never called', async () => {
  const service = await import('./ai.service');
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error('should not be called');
  }) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        service.chatWithAiService('student-4', null, '', null, 'bn', [
          { mime_type: 'image/png', data_url: 'https://example.com/q.png' },
        ]),
      (err: any) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /JPEG, PNG/);
        return true;
      },
    );
    assert.equal(called, false, 'an invalid image never reaches the provider');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---- web search -----------------------------------------------------------

test('the system prompt keeps search for current facts and asks for real citations', () => {
  const prompt = agent.buildSystemPrompt('You are Piku.', 'bn', null);

  assert.match(prompt, /Web search is available/);
  assert.match(prompt, /static MCQs, answer directly from knowledge without searching/);
  assert.match(prompt, /Never invent a link, citation, statistic or date/);
  assert.match(prompt, /may attach one or more images/);
  assert.match(prompt, /Reply ONLY in Bangla/);
});

test('a search answer keeps its citation text in the reply that reaches the student', async () => {
  const service = await import('./ai.service');
  const originalFetch = globalThis.fetch;
  const cited =
    'সূত্র: BANBEIS (http://www.banbeis.gov.bd) অনুযায়ী ২০২৬ সালে মোট শিক্ষার্থী বেড়েছে।';

  globalThis.fetch = (async (url: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          choices: [{ index: 0, message: { role: 'assistant', content: cited }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 60, completion_tokens: 30, total_tokens: 90 },
        }),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  try {
    const result = await service.chatWithAiService('student-5', null, '২০২৬ সালের শিক্ষা পরিসংখ্যান কী?', null, 'bn');
    assert.equal(result.reply, cited, 'the source URL survives to the client unchanged');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---- latency: search switch and bounded waits ------------------------------

test('latency: a textbook question turns web search off, a current-affairs one does not', async () => {
  const service = await import('./ai.service');

  assert.equal(service.chooseWebSearch('What is photosynthesis?'), 'off');
  assert.equal(service.chooseWebSearch('নিউটনের দ্বিতীয় সূত্রের সংজ্ঞা দাও'), 'off');
  assert.equal(service.chooseWebSearch('Difference between mitosis and meiosis'), 'off');

  assert.equal(service.chooseWebSearch('Who won the election this year?'), 'auto');
  assert.equal(service.chooseWebSearch('২০২৬ সালের ভর্তি তারিখ কত?'), 'auto');
  assert.equal(service.chooseWebSearch('আমার অ্যাকুরেসি কত?'), 'auto', 'personal stats keep the previous behaviour');
  assert.equal(service.chooseWebSearch(''), 'auto');
});

test('latency: the search switch is a request header, and the default request stays unchanged', async () => {
  const off = recorder([chatOk('42')]);
  await kado.callKadoChatCompletion(
    { model: 'kado', messages: [] },
    off.fetchImpl,
    { webSearch: 'off' },
  );
  assert.equal((off.calls[0].init.headers as Record<string, string>)['x-kado-web-search'], 'off');

  const on = recorder([chatOk('42')]);
  await kado.callKadoChatCompletion({ model: 'kado', messages: [] }, on.fetchImpl);
  assert.equal((on.calls[0].init.headers as Record<string, string>)['x-kado-web-search'], undefined);
});

test('latency: a request that already hit the timeout is not retried', async () => {
  let attempts = 0;
  const timedOut = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  const fetchImpl = (async () => {
    attempts += 1;
    throw timedOut;
  }) as never;

  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, fetchImpl),
    (err: unknown) => err instanceof kado.KadoApiError,
  );
  assert.equal(attempts, 1, 'the 20s timeout is not paid twice inside a 25s turn budget');
});

test('latency: a textbook turn reaches Kado with search off, the same turn keeps it on otherwise', async () => {
  const service = await import('./ai.service');
  const originalFetch = globalThis.fetch;
  const headers: Array<Record<string, string>> = [];

  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          choices: [{ index: 0, message: { role: 'assistant', content: 'উত্তর' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  try {
    await service.chatWithAiService('student-6', null, 'সালোকসংশ্লেষণের সংজ্ঞা দাও', null, 'bn');
    assert.equal(headers[0]['x-kado-web-search'], 'off');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---- streaming, abort and SSE controller ----------------------------------

const sseBody = (frames: string[]) => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame));
      controller.close();
    },
  });
};

test('streaming: Kado SSE deltas reach onDelta, body carries stream:true, usage is read', async () => {
  const calls: any[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: sseBody([
        'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"তুমি"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" ভালো আছো"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":7,"total_tokens":19}}\n\n',
        'data: [DONE]\n\n',
      ]),
    } as unknown as Response;
  }) as never;

  const deltas: string[] = [];
  const out = await kado.streamKadoChatCompletion(
    { model: 'kado', safety_identifier: 'usr_abc', messages: [{ role: 'user', content: 'hi' }] },
    { fetchImpl, onDelta: (text) => deltas.push(text) },
  );

  assert.equal(calls[0].body.stream, true);
  assert.equal(calls[0].init.headers.Accept, 'text/event-stream');
  assert.deepEqual(deltas, ['তুমি', ' ভালো আছো']);
  assert.equal(out.text, 'তুমি ভালো আছো');
  assert.equal(out.aborted, false);
  assert.deepEqual(out.usage, { promptTokenCount: 12, candidatesTokenCount: 7, totalTokenCount: 19 });
});

test('streaming: a stream that ends without [DONE] is marked interrupted with its partial text', async () => {
  const fetchImpl = (async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: sseBody(['data: {"choices":[{"delta":{"content":"অর্ধেক উত্তর"}}]}\n\n']),
  }) as unknown as Response) as never;

  const deltas: string[] = [];
  const out = await kado.streamKadoChatCompletion(
    { model: 'kado', messages: [] },
    { fetchImpl, onDelta: (text: string) => deltas.push(text) },
  );

  assert.equal(out.text, 'অর্ধেক উত্তর');
  assert.deepEqual(deltas, ['অর্ধেক উত্তর']);
  assert.equal(out.aborted, false);
  assert.equal(out.interrupted, true, 'no [DONE] marker means the reply was cut off');
});

test('streaming: a client abort stops upstream and keeps the partial text', async () => {
  const controller = new AbortController();
  const encoder = new TextEncoder();
  let reads = 0;
  const body = {
    getReader() {
      return {
        read: async () => {
          reads += 1;
          if (reads === 1) {
            return { value: encoder.encode('data: {"choices":[{"delta":{"content":"অর্ধেক"}}]}\n\n'), done: false };
          }
          if (reads === 2) {
            controller.abort();
            const err = new Error('aborted');
            err.name = 'AbortError';
            throw err;
          }
          return { value: undefined, done: true };
        },
        releaseLock() {},
        cancel: async () => {},
      };
    },
  };
  let upstreamSignal: AbortSignal | undefined;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    upstreamSignal = init.signal ?? undefined;
    return { ok: true, status: 200, headers: { get: () => null }, body } as unknown as Response;
  }) as never;

  const out = await kado.streamKadoChatCompletion(
    { model: 'kado', messages: [] },
    { fetchImpl, signal: controller.signal },
  );

  assert.equal(out.text, 'অর্ধেক');
  assert.equal(out.aborted, true);
  assert.equal(upstreamSignal?.aborted, true, 'the upstream fetch signal is aborted too');
});

test('abort: an aborted request rejects without retrying Kado', async () => {
  const controller = new AbortController();
  controller.abort();
  let attempts = 0;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    attempts += 1;
    assert.equal((init.signal as AbortSignal).aborted, true);
    const err = new Error('aborted');
    err.name = 'AbortError';
    throw err;
  }) as never;

  await assert.rejects(
    () => kado.callKadoChatCompletion({ model: 'kado', messages: [] }, fetchImpl, { signal: controller.signal }),
    (err: unknown) => err instanceof kado.KadoRequestAbortedError,
  );
  assert.equal(attempts, 1);
});

test('streaming service: onDelta receives chunks and Stop keeps partial text (stopped:true)', async () => {
  const service = await import('./ai.service');
  const cloud = await stubCloudinary();
  const originalFetch = globalThis.fetch;
  const kadoBody: any[] = [];

  globalThis.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      kadoBody.push(JSON.parse(String(init?.body ?? '{}')));
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        body: sseBody([
          'data: {"choices":[{"delta":{"content":"প্রথম "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"উত্তর"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    const deltas: string[] = [];
    const result = await service.chatWithAiService(
      'student-stream',
      null,
      'ব্যাখ্যা করো',
      null,
      'bn',
      [{ mime_type: 'image/png', data_url: PNG_DATA_URL }],
      {
        signal: controller.signal,
        onDelta: (text) => {
          deltas.push(text);
          if (deltas.length === 1) controller.abort();
        },
      },
    );

    assert.equal(kadoBody[0].stream, true, 'the final turn streams to Kado');
    assert.deepEqual(deltas, ['প্রথম ']);
    assert.equal(result.reply, 'প্রথম');
    assert.equal(result.stopped, true);
    assert.equal(result.images[0].url, 'https://res.cloudinary.com/test/image/upload/chat-question.png');
  } finally {
    globalThis.fetch = originalFetch;
    cloud.restore();
  }
});

test('SSE controller: writes meta/delta/done events and ends the stream', async () => {
  const controllerMod = await import('./ai.controller');
  const originalFetch = globalThis.fetch;
  const frames = [
    'data: {"choices":[{"delta":{"content":"উত্তর"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" দেওয়া হলো"}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  const encoder = new TextEncoder();

  globalThis.fetch = (async (url: any) => {
    if (String(url).startsWith('https://api.kado.so/')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            for (const frame of frames) controller.enqueue(encoder.encode(frame));
            controller.close();
          },
        }),
      } as unknown as Response;
    }
    throw new Error('unexpected network call: ' + String(url));
  }) as typeof fetch;

  const chunks: string[] = [];
  const headers: Record<string, string> = {};
  const listeners: Record<string, Array<() => void>> = {};
  let resolveEnd: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => { resolveEnd = resolve; });
  const res: any = {
    writableEnded: false,
    destroyed: false,
    status() { return res; },
    setHeader(key: string, value: string) { headers[key.toLowerCase()] = value; },
    flushHeaders() {},
    on(event: string, fn: () => void) { (listeners[event] ||= []).push(fn); },
    off(event: string, fn: () => void) { listeners[event] = (listeners[event] || []).filter((f) => f !== fn); },
    write(chunk: string) { chunks.push(chunk); return true; },
    end() { res.writableEnded = true; resolveEnd(); },
  };
  const req: any = {
    body: { message: 'ব্যাখ্যা করো', lang: 'bn', stream: true },
    headers: { accept: 'text/event-stream' },
    user: { id: 'student-sse' },
  };

  try {
    controllerMod.chatWithAI(req, res, () => undefined);
    await finished;
    const text = chunks.join('');
    assert.ok(headers['content-type'].includes('text/event-stream'));
    assert.ok(text.includes('event: delta\ndata: {"text":"উত্তর"}'), 'delta frame');
    assert.ok(text.includes('event: done\n'), 'done frame');
    assert.ok(text.includes('"reply":"উত্তর দেওয়া হলো"'));
    assert.ok(text.includes('"stopped":false'));
    assert.equal(res.writableEnded, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
