import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

type Row = Record<string, any>;

process.env.OTP_HMAC_SECRET = 'test-otp-secret-for-recovery-spec';

const state: Row = {
  updateCalls: [] as Row[],
  verifyOtpCalls: [] as Row[],
  mintCalls: [] as string[],
  updateError: null as Row | null,
  mintSession: null as Row | null,
  otpResult: null as Row | null,
};

const profiles = [{ id: 'user-1', email: 'student@example.com' }];

const fakeSupabaseAdmin = {
  from: () => {
    const builder: any = {
      select: () => builder,
      ilike: (_column: string, email: string) => {
        builder._email = email;
        return builder;
      },
      eq: () => builder,
      maybeSingle: async () => ({
        data: profiles.find((p) => p.email.toLowerCase() === String(builder._email).toLowerCase()) ?? null,
        error: null,
      }),
    };
    return builder;
  },
  auth: {
    admin: {
      updateUserById: async (userId: string, payload: Row) => {
        state.updateCalls.push({ userId, payload });
        if (state.updateError) return { data: { user: null }, error: state.updateError };
        return { data: { user: { id: userId, email: 'student@example.com' } }, error: null };
      },
      generateLink: async () => ({ data: { properties: { hashed_token: 'hash' } }, error: null }),
    },
  },
};

const fakeSupabaseAuth = {
  auth: {
    resetPasswordForEmail: async () => ({ data: null, error: null }),
    verifyOtp: async (payload: Row) => {
      state.verifyOtpCalls.push(payload);
      return state.otpResult ?? { data: { user: { id: 'user-1' } }, error: null };
    },
  },
};

const fakeAuthService = {
  authService: {
    mintSessionForEmail: async (email: string) => {
      state.mintCalls.push(email);
      return state.mintSession;
    },
  },
};

const require = createRequire(__filename);
const installFake = (modulePath: string, exports: Row) => {
  const resolved = require.resolve(modulePath);
  require.cache[resolved] = {
    id: resolved,
    filename: resolved,
    loaded: true,
    exports,
  } as any;
};

installFake('../../config/supabaseAdmin', { supabaseAdmin: fakeSupabaseAdmin });
installFake('../../config/supabaseAuth', { supabaseAuth: fakeSupabaseAuth });
installFake('./auth.service', fakeAuthService);

const { emailOtpController } = require('./emailOtp.controller');

const createRes = () => {
  const res: any = { statusCode: 0, body: null };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: any) => {
    res.body = body;
    return res;
  };
  res.setHeader = () => res;
  return res;
};

const invoke = async (handler: any, body: Row) => {
  const res = createRes();
  await handler({ body }, res);
  return res;
};

beforeEach(() => {
  state.updateCalls = [];
  state.verifyOtpCalls = [];
  state.mintCalls = [];
  state.updateError = null;
  state.otpResult = { data: { user: { id: 'user-1' } }, error: null };
  state.mintSession = {
    access_token: 'issued-access-token',
    refresh_token: 'issued-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
  };
});

test('valid recovery code -> signed reset token -> password update returns a real session', async () => {
  const verify = await invoke(emailOtpController.verify, {
    email: 'student@example.com',
    purpose: 'password_reset',
    code: '123456',
  });
  assert.equal(verify.statusCode, 200, JSON.stringify(verify.body));
  assert.equal(verify.body.success, true);
  assert.equal(state.verifyOtpCalls[0].type, 'recovery');
  assert.equal(state.verifyOtpCalls[0].email, 'student@example.com');
  assert.ok(typeof verify.body.reset_token === 'string');

  const reset = await invoke(emailOtpController.resetPassword, {
    reset_token: verify.body.reset_token,
    password: 'new-password-123',
  });
  assert.equal(reset.statusCode, 200, JSON.stringify(reset.body));
  assert.equal(reset.body.success, true);
  assert.equal(reset.body.session.access_token, 'issued-access-token');
  assert.equal(reset.body.session.refresh_token, 'issued-refresh-token');
  assert.equal(state.updateCalls.length, 1);
  assert.equal(state.updateCalls[0].userId, 'user-1');
  assert.deepEqual(state.mintCalls, ['student@example.com']);
});

test('invalid recovery code -> no reset token and no session', async () => {
  state.otpResult = { data: { user: null }, error: { message: 'Invalid token' } };
  const verify = await invoke(emailOtpController.verify, {
    email: 'student@example.com',
    purpose: 'password_reset',
    code: '000000',
  });
  assert.equal(verify.statusCode, 400);
  assert.equal(verify.body.code, 'INVALID_CODE');
  assert.equal(verify.body.reset_token, undefined);
  assert.equal(verify.body.session, undefined);
  assert.equal(state.updateCalls.length, 0);
});

test('expired recovery code -> expired response and no session', async () => {
  state.otpResult = { data: { user: null }, error: { message: 'Token has expired' } };
  const verify = await invoke(emailOtpController.verify, {
    email: 'student@example.com',
    purpose: 'password_reset',
    code: '123456',
  });
  assert.equal(verify.statusCode, 410);
  assert.equal(verify.body.code, 'EXPIRED');
  assert.equal(verify.body.session, undefined);
  assert.equal(state.updateCalls.length, 0);
});

test('password update failure -> no false success and no session', async () => {
  const verify = await invoke(emailOtpController.verify, {
    email: 'student@example.com',
    purpose: 'password_reset',
    code: '123456',
  });
  state.updateError = { message: 'database unavailable' };

  const reset = await invoke(emailOtpController.resetPassword, {
    reset_token: verify.body.reset_token,
    password: 'new-password-123',
  });
  assert.equal(reset.statusCode, 503);
  assert.equal(reset.body.success, false);
  assert.equal(reset.body.session, undefined);
  assert.equal(state.mintCalls.length, 0);
});

test('session minting failure after password update is not reported as authenticated', async () => {
  const verify = await invoke(emailOtpController.verify, {
    email: 'student@example.com',
    purpose: 'password_reset',
    code: '123456',
  });
  state.mintSession = null;

  const reset = await invoke(emailOtpController.resetPassword, {
    reset_token: verify.body.reset_token,
    password: 'new-password-123',
  });
  assert.equal(reset.statusCode, 503);
  assert.equal(reset.body.code, 'SESSION_UNAVAILABLE');
  assert.equal(reset.body.session, undefined);
});

test('client-supplied user ids are ignored and a tampered reset token cannot update an account', async () => {
  const reset = await invoke(emailOtpController.resetPassword, {
    reset_token: 'forged.payload.signature',
    password: 'new-password-123',
    user_id: 'someone-else',
    email: 'other@example.com',
  });
  assert.equal(reset.statusCode, 400);
  assert.equal(reset.body.code, 'INVALID_RESET_TOKEN');
  assert.equal(state.updateCalls.length, 0);
  assert.equal(state.mintCalls.length, 0);
});
