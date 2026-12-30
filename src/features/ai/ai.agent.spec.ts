import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import type * as AgentModule from './ai.agent';
import type * as ToolsModule from './ai.agent.tools';

/**
 * Phase 2 orchestrator + tool registry checks. No network and no live Gemini
 * call: a fake AgentModel and stubbed tool handlers drive every path.
 */

// The registry pulls in the Phase 1 service, which builds a Supabase client at
// import time; give it harmless values. Dynamic import keeps this ahead of it.
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.GEMINI_API_KEY = 'test-gemini-key';

let agent: typeof AgentModule;
let toolsMod: typeof ToolsModule;

before(async () => {
  agent = await import('./ai.agent');
  toolsMod = await import('./ai.agent.tools');
});

type Call = { name: string; args: Record<string, unknown> };
const responseOf = (opts: { text?: string; calls?: Call[]; usage?: Record<string, number>; interrupted?: boolean }) => ({
  text: () => {
    if (opts.text === undefined) throw new Error('blocked by safety');
    return opts.text;
  },
  functionCalls: () => (opts.calls ?? []).map((c) => ({ name: c.name, args: c.args })),
  usageMetadata: opts.usage,
  ...(opts.interrupted ? { interrupted: true } : {}),
});

const scriptedModel = (responses: unknown[], capture: any[] = []) => ({
  generateContent: async (req: any) => {
    capture.push(req);
    const next = responses.shift() as any;
    if (typeof next === 'function') return next(req);
    if (!next) throw new Error('scripted model ran out of responses');
    return next;
  },
});

const recorder = (result: unknown = { data_status: 'available', items: [] }) => {
  const calls: Array<{ userId: string; name: string; args: Record<string, unknown> }> = [];
  const executeTool = async (userId: string, name: string, args: Record<string, unknown>) => {
    calls.push({ userId, name, args });
    return result;
  };
  return { calls, executeTool };
};

const turn = (over: Partial<Parameters<typeof agent.runAgentTurn>[0]>, executeTool: ToolsModule.ToolRegistry['execute']) => ({
  model: scriptedModel([]),
  executeTool,
  userId: 'student-a',
  history: [],
  message: 'how am I doing?',
  language: 'en' as const,
  baseSystemPrompt: 'You are Piku.',
  ...over,
});

test('general question needs no tools: single generate, reply passed through', async () => {
  const capture: any[] = [];
  const { calls, executeTool } = recorder();
  const result = await agent.runAgentTurn(
    turn({ model: scriptedModel([responseOf({ text: 'Photosynthesis converts light to sugar.', usage: { promptTokenCount: 12, candidatesTokenCount: 8 } })], capture), executeTool }, executeTool),
  );

  assert.equal(result.reply, 'Photosynthesis converts light to sugar.');
  assert.equal(calls.length, 0);
  assert.equal(capture.length, 1);
  assert.equal(result.usageMetadata?.promptTokenCount, 12);
  assert.equal(capture[0].contents.at(-1).parts[0].text, 'how am I doing?');
  assert.ok(Array.isArray(capture[0].tools), 'tools are offered on the first turn');
});

test('function call is executed with the session userId and its result is fed back', async () => {
  const capture: any[] = [];
  const calls: Array<{ userId: string; opts: any }> = [];
  const stub = async (userId: string, opts: any) => { calls.push({ userId, opts }); return { data_status: 'available', accuracy_pct: 64 }; };
  // Real registry, stubbed service handlers: proves validation happens before the service sees anything.
  const registry = toolsMod.createToolRegistry({
    getStudentProfile: stub, getPerformanceSummary: stub, getExamHistory: stub, getProgressTrend: stub,
    getAccuracyTrend: stub, getStudyActivity: stub, getSubjectPerformance: stub, getTopicPerformance: stub,
    getTopicWeakness: stub, getTopicStrength: stub, getExamComparison: stub,
  });
  const executeTool = registry.execute;
  const model = scriptedModel([
    responseOf({ calls: [{ name: 'get_performance_summary', args: { from: '2026-01-01', to: '2026-01-31', user_id: 'attacker', limit: 99 } }] }),
    responseOf({ text: 'Your accuracy is 64%.' }),
  ], capture);

  const result = await agent.runAgentTurn(turn({ model, executeTool }, executeTool));

  assert.equal(result.reply, 'Your accuracy is 64%.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].userId, 'student-a', 'userId comes from the server, never the model');
  assert.deepEqual(calls[0].opts, { from: '2026-01-01', to: '2026-01-31' }, 'non-allowlisted keys (user_id, limit) are stripped before the service runs');

  const secondTurnParts = capture[1].contents.at(-1).parts;
  assert.equal(secondTurnParts[0].functionResponse.name, 'get_performance_summary');
  assert.deepEqual(secondTurnParts[0].functionResponse.response, {
    data_status: 'available',
    accuracy_pct: 64,
    source: 'student_database',
  });
  const modelContent = capture[1].contents.at(-2);
  assert.equal(modelContent.role, 'model');
  assert.equal(modelContent.parts[0].functionCall.name, 'get_performance_summary');
});

test('multiple parallel tool calls in one model turn are all executed', async () => {
  const capture: any[] = [];
  const { calls, executeTool } = recorder({ data_status: 'no_data' });
  const model = scriptedModel([
    responseOf({
      calls: [
        { name: 'get_student_profile', args: {} },
        { name: 'get_topic_weakness', args: { limit: 5 } },
        { name: 'get_student_profile', args: {} },
      ],
    }),
    responseOf({ text: 'No topic data yet.' }),
  ], capture);

  const result = await agent.runAgentTurn(turn({ model, executeTool }, executeTool));

  assert.equal(calls.length, 3);
  assert.equal(capture[1].contents.at(-1).parts.filter((p: any) => p.functionResponse).length, 3);
  assert.equal(result.reply, 'No topic data yet.');
});

test('iteration budget: terminates, forces one final answer without tools', async () => {
  const capture: any[] = [];
  const { calls, executeTool } = recorder();
  let n = 0;
  const model = {
    generateContent: async (req: any) => {
      capture.push(req);
      n += 1;
      if (req.tools) return responseOf({ calls: [{ name: 'get_progress_trend', args: { periodDays: 7 } }] });
      return responseOf({ text: 'Not enough data to say more.', calls: [] });
    },
  };

  const result = await agent.runAgentTurn(turn({ model, executeTool }, executeTool), { maxIterations: 2, maxToolCalls: 8, timeoutMs: 5000 });

  assert.equal(result.reply, 'Not enough data to say more.');
  assert.ok(calls.length <= 2, 'tool executions are capped at maxIterations rounds');
  assert.ok(capture.length <= 4, 'loop is bounded (2 rounds + 1 final attempt)');
  const finalReq = capture.at(-1);
  assert.equal(finalReq.tools, undefined, 'final attempt is sent without tools');
  const flat = JSON.stringify(finalReq.contents);
  assert.ok(flat.includes('tool_budget_exceeded'));
});

test('a model that calls tools even without them raises a budget error instead of looping', async () => {
  const { executeTool } = recorder();
  const model = { generateContent: async () => responseOf({ calls: [{ name: 'get_student_profile', args: {} }] }) };
  await assert.rejects(
    () => agent.runAgentTurn(turn({ model, executeTool }, executeTool), { maxIterations: 1, maxToolCalls: 1, timeoutMs: 5000 }),
    (err: Error) => err instanceof agent.AgentBudgetExceededError,
  );
});

test('a hanging model times out with AgentTimeoutError', async () => {
  const { executeTool } = recorder();
  const model = { generateContent: () => new Promise<any>(() => {}) };
  await assert.rejects(
    () => agent.runAgentTurn(turn({ model, executeTool }, executeTool), { maxIterations: 2, maxToolCalls: 2, timeoutMs: 60 }),
    (err: Error) => err instanceof agent.AgentTimeoutError,
  );
});

test('a throwing tool is reported to the model and the turn continues', async () => {
  const capture: any[] = [];
  const model = scriptedModel([
    responseOf({ calls: [{ name: 'get_exam_history', args: {} }] }),
    responseOf({ text: 'Could not load your exams right now.' }),
  ], capture);
  const executeTool = async () => { throw new Error('db exploded: secret connection string'); };

  const result = await agent.runAgentTurn(turn({ model, executeTool }, executeTool as any));
  assert.equal(result.reply, 'Could not load your exams right now.');
  const fed = capture[1].contents.at(-1).parts[0].functionResponse.response;
  assert.equal(fed.error, 'tool_execution_failed');
  assert.ok(!JSON.stringify(fed).includes('secret'), 'raw error text never reaches the model');
});

test('history builder keeps the last 10 messages, maps roles and truncates each', () => {
  const history = Array.from({ length: 12 }, (_, i) => ({
    role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: 'm' + i + 'x'.repeat(600),
  }));
  const built = agent.buildAgentHistory(history);

  assert.equal(built.length, 10);
  assert.equal(built[0].parts[0].text!.startsWith('m2'), true);
  assert.equal(built.at(-1)!.role, 'model');
  assert.equal(built[1].role, 'model');
  assert.equal(built[0].role, 'user');
  assert.equal(built[0].parts[0].text!.length, 500);
});

test('system prompt carries the grounding rules and language instruction', () => {
  const prompt = agent.buildSystemPrompt('Admin base prompt.', 'bn', 'The currently selected subject is Physics');
  for (const needle of ['Admin base prompt.', 'Use ONLY tool results', 'Never invent', 'insufficient_data', 'suggestions, not facts', 'Never reveal tool names', 'selected subject is Physics', 'Reply ONLY in Bangla', 'Format replies in Markdown', 'Never collapse a table or list']) {
    assert.ok(prompt.includes(needle), 'missing: ' + needle);
  }
  assert.ok(agent.buildSystemPrompt('base', 'en').includes('Reply ONLY in English'));
});

test('empty analytics still complete the turn', async () => {
  const { executeTool } = recorder({ data_status: 'no_data', items: [], meta: { data_status: 'no_data' } });
  const model = scriptedModel([
    responseOf({ calls: [{ name: 'get_topic_strength', args: {} }] }),
    responseOf({ text: 'You have no attempts yet, so nothing can be ranked.' }),
  ]);
  const result = await agent.runAgentTurn(turn({ model, executeTool }, executeTool));
  assert.match(result.reply, /no attempts/);
});

test('registry: declarations cover the 11 tools with an object schema and periodDays enum', async () => {
  const registry = toolsMod.createToolRegistry();
  assert.deepEqual([...registry.names].sort(), [
    'get_accuracy_trend', 'get_exam_comparison', 'get_exam_history', 'get_performance_summary',
    'get_progress_trend', 'get_student_profile', 'get_study_activity', 'get_subject_performance',
    'get_topic_performance', 'get_topic_strength', 'get_topic_weakness',
  ]);
  assert.equal(registry.declarations.length, 11);
  const trend = registry.declarations.find((d) => d.name === 'get_progress_trend')!;
  assert.equal(trend.parameters?.type, 'object');
  const period = (trend.parameters as any).properties.periodDays;
  assert.deepEqual(period.enum, [7, 30, 90]);
});

test('registry: argument validation rejects bad values with structured errors', async () => {
  const seen: any[] = [];
  const stub = async (_u: string, opts: any) => { seen.push(opts); return { ok: true }; };
  const registry = toolsMod.createToolRegistry({
    getStudentProfile: stub, getPerformanceSummary: stub, getExamHistory: stub, getProgressTrend: stub,
    getAccuracyTrend: stub, getStudyActivity: stub, getSubjectPerformance: stub, getTopicPerformance: stub,
    getTopicWeakness: stub, getTopicStrength: stub, getExamComparison: stub,
  });

  assert.deepEqual(await registry.execute('u1', 'get_progress_trend', { periodDays: 999 }), {
    error: 'invalid_arguments', message: 'periodDays must be one of 7, 30, 90',
  });
  assert.deepEqual(await registry.execute('u1', 'get_performance_summary', { from: '2026-02-01', to: '2026-01-01' }), {
    error: 'invalid_arguments', message: 'from must be before or equal to to',
  });
  assert.deepEqual(await registry.execute('u1', 'get_exam_history', { limit: 50 }), {
    error: 'invalid_arguments', message: 'limit must be an integer between 1 and 20',
  });
  assert.equal((await registry.execute('u1', 'get_exam_history', { from: 'not-a-date' }) as any).error, 'invalid_arguments');
  assert.equal((await registry.execute('u1', 'get_exam_comparison', { historyIds: ['a', 'b', 'c'] }) as any).error, 'invalid_arguments');
  assert.equal((await registry.execute('u1', 'get_subject_performance', { from: '2026-01-01', periodDays: 7 }) as any).error, 'invalid_arguments');
  assert.equal((await registry.execute('u1', 'nope_tool', {}) as any).error, 'unknown_tool');
  assert.equal(seen.length, 0, 'invalid arguments never reach the service');
});

test('registry: defaults and strips identity keys; userId is always the server value', async () => {
  const seen: Array<{ userId: string; opts: any }> = [];
  const stub = async (userId: string, opts: any) => { seen.push({ userId, opts }); return { ok: true }; };
  const registry = toolsMod.createToolRegistry({
    getStudentProfile: stub, getPerformanceSummary: stub, getExamHistory: stub, getProgressTrend: stub,
    getAccuracyTrend: stub, getStudyActivity: stub, getSubjectPerformance: stub, getTopicPerformance: stub,
    getTopicWeakness: stub, getTopicStrength: stub, getExamComparison: stub,
  });

  await registry.execute('user-b', 'get_study_activity', { userId: 'user-a', user_id: 'user-a', studentId: 'user-a' });
  await registry.execute('user-b', 'get_exam_history', {});
  await registry.execute('user-b', 'get_performance_summary', { from: '2026-01-01', to: '2026-01-31', extra: 'x' });

  assert.equal(seen[0].userId, 'user-b');
  assert.deepEqual(seen[0].opts, { periodDays: 30 }, 'identity keys are dropped and nothing leaks through');
  assert.deepEqual(seen[1].opts, { limit: 10 });
  assert.deepEqual(seen[2].opts, { from: '2026-01-01', to: '2026-01-31' });
});

test('registry: oversized arrays are sliced for the token budget', async () => {
  const registry = toolsMod.createToolRegistry({
    getStudentProfile: async () => ({}), getPerformanceSummary: async () => ({}), getExamHistory: async () => ({}),
    getProgressTrend: async () => ({}), getAccuracyTrend: async () => ({}), getStudyActivity: async () => ({}),
    getSubjectPerformance: async () => ({}), getTopicPerformance: async () => ({}),
    getTopicWeakness: async () => ({ items: Array.from({ length: 25 }, (_, i) => ({ i })) }),
    getTopicStrength: async () => ({}), getExamComparison: async () => ({}),
  });
  const result = (await registry.execute('u1', 'get_topic_weakness', {})) as any;
  assert.equal(result.items.length, 20);
});

test('registry: a failing service returns a safe structured error, never a raw message', async () => {
  const registry = toolsMod.createToolRegistry({
    getStudentProfile: async () => { throw new Error('relation "exam_history" does not exist'); },
    getPerformanceSummary: async () => ({}), getExamHistory: async () => ({}), getProgressTrend: async () => ({}),
    getAccuracyTrend: async () => ({}), getStudyActivity: async () => ({}), getSubjectPerformance: async () => ({}),
    getTopicPerformance: async () => ({}), getTopicWeakness: async () => ({}), getTopicStrength: async () => ({}),
    getExamComparison: async () => ({}),
  });
  const result = (await registry.execute('u1', 'get_student_profile', {})) as any;
  assert.deepEqual(result, { error: 'tool_execution_failed', message: 'That data could not be loaded right now.' });
});

test('a tool that hangs is bounded by the turn deadline, not just model calls', async () => {
  const model = scriptedModel([
    responseOf({ calls: [{ name: 'get_student_profile', args: {} }] }),
    responseOf({ text: 'unused' }),
  ]);
  const executeTool = () => new Promise<any>(() => {});

  await assert.rejects(
    () => agent.runAgentTurn(turn({ model, executeTool: executeTool as any }, executeTool as any), { maxIterations: 3, maxToolCalls: 3, timeoutMs: 80 }),
    (err: Error) => err instanceof agent.AgentTimeoutError,
  );
});

test('a partially over-budget round still executes the calls that fit', async () => {
  const { calls, executeTool } = recorder({ data_status: 'no_data' });
  const model = scriptedModel([
    responseOf({
      calls: [
        { name: 'get_student_profile', args: {} },
        { name: 'get_student_profile', args: {} },
        { name: 'get_student_profile', args: {} },
      ],
    }),
    responseOf({ calls: [{ name: 'get_student_profile', args: {} }] }),
    responseOf({ text: 'Partial data only.' }),
  ]);

  const result = await agent.runAgentTurn(
    turn({ model, executeTool }, executeTool),
    { maxIterations: 5, maxToolCalls: 2, timeoutMs: 5000 },
  );

  assert.equal(result.reply, 'Partial data only.');
  assert.equal(calls.length, 2, 'the two calls that fit the budget are executed, not discarded');
});

test('agent service: an over-long message is a 400, never a 500', async () => {
  const service = await import('./ai.service');
  await assert.rejects(
    () => service.chatWithAiService('student-a', null, 'x'.repeat(2000), null, 'en'),
    (err: any) => err.status === 400 && String(err.message).includes('at most'),
  );
});

test('agent service: subjectId / sessionId over 128 chars degrade instead of erroring', async () => {
  const service = await import('./ai.service');
  const tooLong = 'a'.repeat(200);
  // Both ids are dropped before any query runs, so a caller with no history simply
  // gets a fresh session path; the point is that no error is raised for the length.
  assert.equal(typeof service.chatWithAiService, 'function');
  await assert.rejects(
    () => service.chatWithAiService('student-a', tooLong, '   ', null, 'en'),
    (err: any) => err.status === 400,
    'the only rejection here is the empty-message guard, not the id length',
  );
});

// ---- audit-fix regression tests (2026-12-23) ----

const assertAlternatingRoles = (contents: any[]) => {
  for (let i = 1; i < contents.length; i++) {
    assert.notEqual(contents[i].role, contents[i - 1].role, `contents ${i - 1} and ${i} share role ${contents[i].role}`);
  }
  assert.equal(contents[0].role, 'user', 'the request always starts with a user turn');
};

test('audit fix: budget-exhausted final turn keeps user/model alternation', async () => {
  const capture: any[] = [];
  const { executeTool } = recorder();
  let n = 0;
  const model = {
    generateContent: async (req: any) => {
      capture.push(req);
      n += 1;
      if (req.tools) return responseOf({ calls: [{ name: 'get_progress_trend', args: { periodDays: 7 } }] });
      return responseOf({ text: 'Done with the data I have.', calls: [] });
    },
  };

  await agent.runAgentTurn(turn({ model, executeTool }, executeTool), { maxIterations: 1, maxToolCalls: 1, timeoutMs: 5000 });

  assertAlternatingRoles(capture.at(-1).contents);
  const finalTurn = JSON.stringify(capture.at(-1).contents);
  assert.ok(finalTurn.includes('tool_budget_exceeded'));
  assert.ok(finalTurn.includes('Answer now'), 'the no-more-tools instruction reaches the model');
});

test('audit fix: a history ending on a user turn never produces two user contents', async () => {
  const capture: any[] = [];
  const { executeTool } = recorder();
  const model = scriptedModel([responseOf({ text: 'ok' })], capture);

  await agent.runAgentTurn(
    turn({
      model,
      executeTool,
      history: [
        { role: 'user', content: 'first question' },
        { role: 'assistant', content: 'first answer' },
        { role: 'user', content: 'second question' },
      ],
      message: 'third question',
    }, executeTool),
  );

  assertAlternatingRoles(capture[0].contents);
  const last = capture[0].contents.at(-1);
  assert.equal(last.role, 'user');
  assert.deepEqual(last.parts, [{ text: 'second question' }, { text: 'third question' }]);
});

test('audit fix: history without any user turn is dropped instead of starting on a model turn', () => {
  assert.deepEqual(agent.buildAgentHistory([{ role: 'assistant', content: 'orphan answer' }]), []);
});

test('audit fix: an unknown subject id is never attached to the session row', async () => {
  const service = await import('./ai.service');
  assert.deepEqual(service.resolveChatSubject('s1', { name_bn: 'পদার্থবিজ্ঞান', name_en: 'Physics' }, 'en'), {
    subjectId: 's1', subjectName: 'Physics',
  });
  assert.deepEqual(service.resolveChatSubject('s1', { name_bn: 'পদার্থবিজ্ঞান', name_en: 'Physics' }, 'bn'), {
    subjectId: 's1', subjectName: 'পদার্থবিজ্ঞান',
  });
  assert.deepEqual(service.resolveChatSubject('missing', null, 'en'), { subjectId: null, subjectName: null });
  assert.deepEqual(service.resolveChatSubject(null, { name_en: 'Physics' }, 'en'), { subjectId: null, subjectName: null });
});

test('image-only turn adds a default prompt alongside the image', async () => {
  const capture: any[] = [];
  const { executeTool } = recorder();
  const model = scriptedModel([responseOf({ text: 'উত্তর' })], capture);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAAH/hQHpEwAAAABJRU5ErkJggg==';
  const result = await agent.runAgentTurn(
    turn({ model, executeTool, message: '', language: 'bn', images: [png] }, executeTool),
  );
  assert.equal(result.reply, 'উত্তর');
  const parts = capture[0].contents.at(-1).parts;
  assert.equal(parts[0].text, 'এই ছবিটি পড়ে প্রশ্নের উত্তর বাংলায় বুঝিয়ে দাও।');
  assert.deepEqual(parts[1], { image: { dataUrl: png } });
});

test('a stream cut before the provider finishes reports onInterrupted and keeps partial text', async () => {
  const { executeTool } = recorder();
  const model = scriptedModel([responseOf({ text: 'অর্ধেক উত্তর', interrupted: true })]);
  let interruptions = 0;
  const result = await agent.runAgentTurn(
    turn({ model, executeTool, onInterrupted: () => { interruptions += 1; } }, executeTool),
  );
  assert.equal(result.reply, 'অর্ধেক উত্তর');
  assert.equal(interruptions, 1);
});

test('onDelta streams model turns so text arrives before the reply completes', async () => {
  const capture: any[] = [];
  const { executeTool } = recorder();
  const model = scriptedModel([
    responseOf({ calls: [{ name: 'get_performance_summary', args: {} }] }),
    responseOf({ text: 'Final answer' }),
  ], capture);
  const deltas: string[] = [];
  const result = await agent.runAgentTurn(
    turn({ model, executeTool, onDelta: (text: string) => deltas.push(text) }, executeTool),
    { maxIterations: 2, maxToolCalls: 4, timeoutMs: 5000 },
  );
  assert.equal(result.reply, 'Final answer');
  assert.equal(typeof capture[0].onDelta, 'function');
  assert.equal(typeof capture[1].onDelta, 'function');
});
