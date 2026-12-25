import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/**
 * Access-control regression tests. The guard is the only thing standing between
 * a read-only staff account and a write through the service-role backend, so
 * every path must fail closed and must never silently allow.
 */

type Row = Record<string, any>;

const state: {
  rpcResult: boolean | null;
  rpcError: Row | null;
  rpcCalls: Array<{ name: string; args: Row }>;
  inserts: Array<{ table: string; payload: any }>;
} = {
  rpcResult: true,
  rpcError: null,
  rpcCalls: [],
  inserts: [],
};

const fakeSupabase = {
  rpc: async (name: string, args: Row) => {
    state.rpcCalls.push({ name, args });
    if (state.rpcError) return { data: null, error: state.rpcError };
    return { data: state.rpcResult, error: null };
  },
  from: (table: string) => {
    const builder: any = {
      insert: (payload: any) => {
        state.inserts.push({ table, payload });
        return Promise.resolve({ error: null });
      },
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => ({ data: null, error: null }),
    };
    return builder;
  },
};

const nodeRequire = createRequire(__filename);
{
  const resolved = nodeRequire.resolve('../config/supabase');
  nodeRequire.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    exports: { supabase: fakeSupabase },
  } as any;
}

const { requireStaffAccess, requireStaffAccessRowOnly } = nodeRequire('./staffAccessGuard') as {
  requireStaffAccess: (
    permission: string,
    mode: 'read' | 'write',
  ) => (req: any, res: any, next: () => void) => Promise<any>;
  requireStaffAccessRowOnly: (mode: 'read' | 'write') => (req: any, res: any, next: () => void) => Promise<any>;
};

const makeRes = () => {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: any) {
      res.body = payload;
      return res;
    },
  };
  return res;
};

const run = async (
  guard: (req: any, res: any, next: () => void) => Promise<any>,
  req: Row,
): Promise<{ nextCalled: boolean; res: any }> => {
  const res = makeRes();
  let nextCalled = false;
  await guard(req, res, () => {
    nextCalled = true;
  });
  return { nextCalled, res };
};

beforeEach(() => {
  state.rpcResult = true;
  state.rpcError = null;
  state.rpcCalls = [];
  state.inserts = [];
});

test('a read is allowed when the access check returns true', async () => {
  const { nextCalled } = await run(requireStaffAccess('users.read', 'read'), {
    user: { id: 'staff-1' },
    method: 'GET',
    originalUrl: '/api/v1/admin/users',
  });
  assert.equal(nextCalled, true);
  assert.equal(state.rpcCalls[0].name, 'staff_access_allows');
  assert.equal(state.rpcCalls[0].args.p_write, false);
});

test('a write in read-only mode is blocked with READ_ONLY_ACCESS and audited', async () => {
  // write check false, view check true => read-only mode
  let call = 0;
  const fakeRpc = async (_name: string, args: Row) => {
    call += 1;
    state.rpcCalls.push({ name: _name, args });
    return { data: args.p_write === false ? true : false, error: null };
  };
  // swap rpc for this test
  (fakeSupabase as any).rpc = fakeRpc;

  const { nextCalled, res } = await run(requireStaffAccess('questions.manage', 'write'), {
    user: { id: 'staff-1' },
    userRole: 'admin',
    method: 'POST',
    originalUrl: '/api/v1/admin/content/questions',
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'READ_ONLY_ACCESS');
  assert.ok(state.inserts.length > 0, 'the blocked write must be recorded');
  assert.equal(state.inserts[0].payload[0].outcome, 'denied');

  (fakeSupabase as any).rpc = async (name: string, args: Row) => {
    state.rpcCalls.push({ name, args });
    if (state.rpcError) return { data: null, error: state.rpcError };
    return { data: state.rpcResult, error: null };
  };
});

test('a write without the permission is denied with PERMISSION_DENIED', async () => {
  const orig = (fakeSupabase as any).rpc;
  (fakeSupabase as any).rpc = async () => ({ data: false, error: null });
  const { nextCalled, res } = await run(requireStaffAccess('questions.manage', 'write'), {
    user: { id: 'staff-1' },
    method: 'POST',
    originalUrl: '/api/v1/admin/content/questions',
  });
  (fakeSupabase as any).rpc = orig;

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'PERMISSION_DENIED');
});

test('an unavailable access check fails closed', async () => {
  const orig = (fakeSupabase as any).rpc;
  state.rpcError = { message: 'boom' };
  (fakeSupabase as any).rpc = async () => ({ data: null, error: state.rpcError });
  const { nextCalled, res } = await run(requireStaffAccess('users.read', 'read'), {
    user: { id: 'staff-1' },
    method: 'GET',
    originalUrl: '/api/v1/admin/users',
  });
  (fakeSupabase as any).rpc = orig;

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 503);
});

test('an unauthenticated request is rejected', async () => {
  const { nextCalled, res } = await run(requireStaffAccess('users.read', 'read'), {});
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('row-only write guard blocks read-only rows', async () => {
  const origFrom = fakeSupabase.from;
  fakeSupabase.from = () =>
    ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { access_mode: 'read_only', write_until: null }, error: null }) }) }),
      insert: (payload: any) => {
        state.inserts.push({ table: 'security_audit_logs', payload });
        return Promise.resolve({ error: null });
      },
    }) as any;
  const { nextCalled, res } = await run(requireStaffAccessRowOnly('write'), {
    user: { id: 'staff-1' },
    method: 'POST',
    originalUrl: '/api/v1/enterprise/reports/request',
  });
  fakeSupabase.from = origFrom;

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'READ_ONLY_ACCESS');
});

test('row-only write guard allows an unexpired temporary write override', async () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const origFrom = fakeSupabase.from;
  fakeSupabase.from = () =>
    ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { access_mode: 'read_only', write_until: future }, error: null }) }) }),
    }) as any;
  const { nextCalled } = await run(requireStaffAccessRowOnly('write'), {
    user: { id: 'staff-1' },
    method: 'POST',
    originalUrl: '/api/v1/enterprise/reports/request',
  });
  fakeSupabase.from = origFrom;

  assert.equal(nextCalled, true);
});
