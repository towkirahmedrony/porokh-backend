import { createHmac, timingSafeEqual } from 'crypto';

import { supabaseAdmin } from '../../config/supabaseAdmin';
import { supabaseAuth } from '../../config/supabaseAuth';
import { publicWebUrl } from '../../config/publicWeb';
import { authService } from './auth.service';

export const EMAIL_OTP_TTL_SECONDS = 10 * 60;
export const EMAIL_OTP_RESEND_SECONDS = 60;
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

export type EmailOtpPurpose = 'signup_verify' | 'password_reset';

export class EmailOtpError extends Error {
  status: number;
  code: string;
  retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.name = 'EmailOtpError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
};

const getSecret = (): string => {
  const secret = process.env.OTP_HMAC_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('OTP signing secret is not configured');
  return secret;
};

const safeEquals = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Finds the profile row for an email address (profiles are created on signup). */
const findProfileByEmail = async (email: string): Promise<{ id: string; email: string } | null> => {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, email')
    .ilike('email', email)
    .maybeSingle();

  if (error) throw new Error('Email lookup failed');
  if (!data?.id) return null;
  return { id: String(data.id), email: String(data.email ?? email) };
};

const mapAuthError = (message: string | undefined): EmailOtpError => {
  const normalized = (message ?? '').toLowerCase();
  if (normalized.includes('expired')) {
    return new EmailOtpError(410, 'EXPIRED', 'This code has expired. Request a new one.');
  }
  if (normalized.includes('rate limit') || normalized.includes('too many')) {
    return new EmailOtpError(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.', 60);
  }
  if (normalized.includes('already confirmed') || normalized.includes('already verified')) {
    return new EmailOtpError(409, 'ALREADY_VERIFIED', 'Email is already verified');
  }
  return new EmailOtpError(400, 'INVALID_CODE', 'Invalid or expired code');
};

/**
 * Supabase Auth sends the email. The project's "Confirm signup" and "Reset
 * password" templates must include {{ .Token }} for the 6-digit code and
 * {{ .ConfirmationURL }} for the fallback link button.
 */
export const requestEmailCode = async (
  rawEmail: unknown,
  purpose: EmailOtpPurpose
): Promise<{ expiresIn: number; resendAfter: number }> => {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new EmailOtpError(400, 'VALIDATION_FAILED', 'Enter a valid email address');

  if (purpose === 'signup_verify') {
    const profile = await findProfileByEmail(email);
    if (!profile) {
      throw new EmailOtpError(404, 'ACCOUNT_NOT_FOUND', 'No account found for this email');
    }
    const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(profile.id);
    if (userError || !userData?.user) {
      throw new EmailOtpError(404, 'ACCOUNT_NOT_FOUND', 'No account found for this email');
    }
    if (userData.user.email_confirmed_at) {
      throw new EmailOtpError(409, 'ALREADY_VERIFIED', 'Email is already verified');
    }

    const { error } = await supabaseAuth.auth.resend({ type: 'signup', email });
    if (error) throw mapAuthError(error.message);

    return { expiresIn: EMAIL_OTP_TTL_SECONDS, resendAfter: EMAIL_OTP_RESEND_SECONDS };
  }

  // Password reset never reveals whether the account exists: an unknown email
  // gets a normal success response without any email being sent.
  const profile = await findProfileByEmail(email);
  if (!profile) {
    return { expiresIn: EMAIL_OTP_TTL_SECONDS, resendAfter: EMAIL_OTP_RESEND_SECONDS };
  }

  const { error } = await supabaseAuth.auth.resetPasswordForEmail(email, {
    redirectTo: `${publicWebUrl()}/auth/change-password`,
  });
  if (error) {
    const mapped = mapAuthError(error.message);
    // Only surface throttling; everything else stays a generic success.
    if (mapped.code === 'RATE_LIMITED') throw mapped;
  }

  return { expiresIn: EMAIL_OTP_TTL_SECONDS, resendAfter: EMAIL_OTP_RESEND_SECONDS };
};

const createResetToken = (userId: string, email: string): string => {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, exp: Date.now() + RESET_TOKEN_TTL_MS })
  ).toString('base64url');
  const signature = createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
};

const verifyResetToken = (token: string): { userId: string; email: string } => {
  const [payload, signature] = token.split('.');
  if (!payload || !signature) {
    throw new EmailOtpError(400, 'INVALID_RESET_TOKEN', 'Invalid reset session');
  }
  const expected = createHmac('sha256', getSecret()).update(payload).digest('base64url');
  if (!safeEquals(signature, expected)) {
    throw new EmailOtpError(400, 'INVALID_RESET_TOKEN', 'Invalid reset session');
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof decoded?.sub !== 'string' || typeof decoded?.exp !== 'number') {
      throw new Error('malformed');
    }
    if (decoded.exp <= Date.now()) {
      throw new EmailOtpError(410, 'EXPIRED_RESET_TOKEN', 'Reset session has expired');
    }
    return { userId: decoded.sub, email: String(decoded.email ?? '') };
  } catch (error) {
    if (error instanceof EmailOtpError) throw error;
    throw new EmailOtpError(400, 'INVALID_RESET_TOKEN', 'Invalid reset session');
  }
};

export type EmailOtpVerifyResult =
  | { purpose: 'password_reset'; resetToken: string }
  | { purpose: 'signup_verify'; userId: string; email: string; session: any };

export const verifyEmailCode = async (
  rawEmail: unknown,
  purpose: EmailOtpPurpose,
  rawCode: unknown
): Promise<EmailOtpVerifyResult> => {
  const email = normalizeEmail(rawEmail);
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';
  if (!email) throw new EmailOtpError(400, 'VALIDATION_FAILED', 'Enter a valid email address');
  if (!/^\d{6}$/.test(code)) throw new EmailOtpError(400, 'INVALID_CODE', 'Enter the 6-digit code');

  if (purpose === 'password_reset') {
    const { data, error } = await supabaseAuth.auth.verifyOtp({
      type: 'recovery',
      email,
      token: code,
    });
    if (error || !data?.user) throw mapAuthError(error?.message);
    return { purpose, resetToken: createResetToken(data.user.id, email) };
  }

  const { data, error } = await supabaseAuth.auth.verifyOtp({
    type: 'signup',
    email,
    token: code,
  });
  if (error || !data?.user) throw mapAuthError(error?.message);

  return {
    purpose,
    userId: data.user.id,
    email,
    session: data.session ?? null,
  };
};

export type PasswordResetSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
};

export const resetPasswordWithToken = async (
  rawToken: unknown,
  rawPassword: unknown
): Promise<PasswordResetSession> => {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  if (!token) throw new EmailOtpError(400, 'INVALID_RESET_TOKEN', 'Invalid reset session');
  if (password.length < 8 || password.length > 72) {
    throw new EmailOtpError(400, 'WEAK_PASSWORD', 'Password must be 8-72 characters');
  }

  const { userId, email } = verifyResetToken(token);
  const { data: updated, error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
  if (error) {
    const message = error.message?.toLowerCase() ?? '';
    if (message.includes('password')) {
      throw new EmailOtpError(400, 'WEAK_PASSWORD', 'Password is not accepted');
    }
    throw new Error('Unable to reset password');
  }

  if (!updated?.user?.id || updated.user.id !== userId) {
    throw new Error('Password reset account mismatch');
  }

  // The reset token was issued only after Supabase verified the recovery OTP,
  // so this server-side session belongs to the account whose password changed.
  // It is returned only after the password update succeeded.
  const session = await authService.mintSessionForEmail(email);
  if (!session?.access_token || !session.refresh_token) {
    throw new EmailOtpError(503, 'SESSION_UNAVAILABLE', 'Unable to establish a session');
  }

  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    expires_in: session.expires_in,
    token_type: session.token_type,
  };
};
