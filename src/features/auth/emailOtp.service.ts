import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import nodemailer from 'nodemailer';

import { supabaseAdmin } from '../../config/supabaseAdmin';
import { publicWebUrl } from '../../config/publicWeb';

export const EMAIL_OTP_TTL_SECONDS = 10 * 60;
export const EMAIL_OTP_RESEND_SECONDS = 60;
export const EMAIL_OTP_MAX_ATTEMPTS = 5;
const EMAIL_OTP_HOURLY_LIMIT = 6;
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

/**
 * Codes live in the existing auth_otps table (phone_number carries the email)
 * so no extra table is needed in production.
 */
const otpPurpose = (purpose: EmailOtpPurpose): string =>
  purpose === 'signup_verify' ? 'email_signup_verify' : 'email_password_reset';

/** In-process wrong-attempt counter; the code is burned after the limit. */
const failedAttempts = new Map<string, { count: number; expiresAt: number }>();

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

const hashCode = (email: string, purpose: EmailOtpPurpose, code: string): string =>
  createHmac('sha256', getSecret()).update(`${purpose}:${email}:${code}`).digest('hex');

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

const sendOtpEmail = async (args: {
  to: string;
  purpose: EmailOtpPurpose;
  code: string;
  link: string | null;
}): Promise<void> => {
  const user = process.env.SMTP_EMAIL;
  const pass = process.env.SMTP_PASSWORD;
  if (!user || !pass) throw new Error('SMTP is not configured');

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });

  const isReset = args.purpose === 'password_reset';
  const subject = isReset
    ? 'Porokh password reset code'
    : 'Porokh email verification code';
  const actionLabel = isReset ? 'Reset password' : 'Verify email';
  const intro = isReset
    ? 'Use this code to reset your Porokh account password.'
    : 'Use this code to verify your Porokh account email.';

  const linkBlock = args.link
    ? `<p style="margin:24px 0 8px;color:#555;font-size:14px;">Or use the link below:</p>
       <a href="${args.link}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#111;color:#fff;text-decoration:none;font-weight:600;">${actionLabel}</a>`
    : '';
  const textLink = args.link ? `\n\nOr open this link: ${args.link}` : '';

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;">
      <h2 style="margin:0 0 12px;font-size:20px;color:#111;">Porokh</h2>
      <p style="margin:0 0 16px;color:#333;font-size:15px;line-height:22px;">${intro}</p>
      <div style="margin:16px 0;padding:16px;border-radius:12px;background:#f4f4f5;text-align:center;">
        <span style="font-size:32px;letter-spacing:8px;font-weight:700;color:#111;">${args.code}</span>
      </div>
      <p style="margin:0;color:#555;font-size:13px;">This code expires in 10 minutes. Never share it with anyone.</p>
      ${linkBlock}
    </div>
  `;

  const text = `${intro}\n\nYour code: ${args.code}\n\nIt expires in 10 minutes. Never share it with anyone.${textLink}`;

  await transporter.sendMail({
    from: `"Porokh" <${user}>`,
    to: args.to,
    subject,
    text,
    html,
  });
};

/**
 * Creates a fallback one-click link through Supabase Auth (no Supabase email is
 * sent). Returns null when the link cannot be produced; the code still works.
 */
const createFallbackLink = async (
  email: string,
  purpose: EmailOtpPurpose
): Promise<string | null> => {
  const origin = publicWebUrl();
  try {
    if (purpose === 'password_reset') {
      const { data, error } = await supabaseAdmin.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo: `${origin}/auth/change-password` },
      });
      if (error) return null;
      return (data as any)?.properties?.action_link ?? null;
    }

    const { data, error } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: `${origin}/auth/callback` },
    });
    if (error) return null;
    return (data as any)?.properties?.action_link ?? null;
  } catch {
    return null;
  }
};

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
  }

  // Cooldown + hourly cap per email and purpose.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const dbPurpose = otpPurpose(purpose);
  const { data: recentRows, error: recentError } = await supabaseAdmin
    .from('auth_otps')
    .select('created_at')
    .eq('phone_number', email)
    .eq('purpose', dbPurpose)
    .gte('created_at', hourAgo)
    .order('created_at', { ascending: false });
  if (recentError) throw new Error('Unable to read verification state');

  const rows = recentRows ?? [];
  if (rows.length > 0) {
    const lastCreated = new Date((rows[0] as any).created_at).getTime();
    const waitSeconds = Math.ceil((lastCreated + EMAIL_OTP_RESEND_SECONDS * 1000 - Date.now()) / 1000);
    if (waitSeconds > 0) {
      throw new EmailOtpError(429, 'COOLDOWN', 'Please wait before requesting another code', waitSeconds);
    }
  }
  if (rows.length >= EMAIL_OTP_HOURLY_LIMIT) {
    throw new EmailOtpError(429, 'RATE_LIMITED', 'Too many codes requested. Try again later.');
  }

  // Password reset never reveals whether the account exists: an unknown email
  // gets a normal success response without any email being sent.
  if (purpose === 'password_reset') {
    const profile = await findProfileByEmail(email);
    if (!profile) {
      return { expiresIn: EMAIL_OTP_TTL_SECONDS, resendAfter: EMAIL_OTP_RESEND_SECONDS };
    }
  }

  const code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_SECONDS * 1000).toISOString();

  // Only the newest code may be used.
  await supabaseAdmin
    .from('auth_otps')
    .update({ is_used: true })
    .eq('phone_number', email)
    .eq('purpose', dbPurpose)
    .eq('is_used', false);

  const { error: insertError } = await supabaseAdmin.from('auth_otps').insert({
    phone_number: email,
    purpose: dbPurpose,
    otp_code: hashCode(email, purpose, code),
    expires_at: expiresAt,
    is_used: false,
  });
  failedAttempts.delete(`${dbPurpose}:${email}`);
  if (insertError) throw new Error('Unable to store verification code');

  const link = await createFallbackLink(email, purpose);
  try {
    await sendOtpEmail({ to: email, purpose, code, link });
  } catch (error) {
    console.error('[email-otp] delivery failed:', error instanceof Error ? error.message : error);
    if (purpose === 'signup_verify') {
      throw new EmailOtpError(503, 'EMAIL_UNAVAILABLE', 'Could not send the verification email');
    }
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
  | { purpose: 'signup_verify'; userId: string; email: string };

export const verifyEmailCode = async (
  rawEmail: unknown,
  purpose: EmailOtpPurpose,
  rawCode: unknown
): Promise<EmailOtpVerifyResult> => {
  const email = normalizeEmail(rawEmail);
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';
  if (!email) throw new EmailOtpError(400, 'VALIDATION_FAILED', 'Enter a valid email address');
  if (!/^\d{6}$/.test(code)) throw new EmailOtpError(400, 'INVALID_CODE', 'Enter the 6-digit code');

  const dbPurpose = otpPurpose(purpose);
  const attemptKey = `${dbPurpose}:${email}`;
  const { data: row, error } = await supabaseAdmin
    .from('auth_otps')
    .select('id, otp_code, expires_at')
    .eq('phone_number', email)
    .eq('purpose', dbPurpose)
    .eq('is_used', false)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('Unable to read verification code');

  if (!row) throw new EmailOtpError(400, 'INVALID_CODE', 'Invalid or expired code');
  const expiresAtMs = new Date((row as any).expires_at).getTime();
  if (expiresAtMs <= Date.now()) {
    throw new EmailOtpError(410, 'EXPIRED', 'This code has expired. Request a new one.');
  }
  const attempts = failedAttempts.get(attemptKey);
  if (attempts && attempts.expiresAt > Date.now() && attempts.count >= EMAIL_OTP_MAX_ATTEMPTS) {
    throw new EmailOtpError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Request a new code.');
  }

  if (!safeEquals(hashCode(email, purpose, code), String((row as any).otp_code))) {
    const nextCount = (attempts && attempts.expiresAt > Date.now() ? attempts.count : 0) + 1;
    if (nextCount >= EMAIL_OTP_MAX_ATTEMPTS) {
      failedAttempts.delete(attemptKey);
      await supabaseAdmin.from('auth_otps').update({ is_used: true }).eq('id', (row as any).id);
      throw new EmailOtpError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Request a new code.');
    }
    failedAttempts.set(attemptKey, { count: nextCount, expiresAt: expiresAtMs });
    throw new EmailOtpError(400, 'INVALID_CODE', 'Invalid or expired code');
  }

  failedAttempts.delete(attemptKey);
  await supabaseAdmin.from('auth_otps').update({ is_used: true }).eq('id', (row as any).id);

  const profile = await findProfileByEmail(email);
  if (!profile) throw new EmailOtpError(404, 'ACCOUNT_NOT_FOUND', 'No account found for this email');

  if (purpose === 'password_reset') {
    return { purpose, resetToken: createResetToken(profile.id, email) };
  }

  const { error: confirmError } = await supabaseAdmin.auth.admin.updateUserById(profile.id, {
    email_confirm: true,
  });
  if (confirmError) throw new Error('Unable to verify email');

  return { purpose, userId: profile.id, email };
};

export const resetPasswordWithToken = async (
  rawToken: unknown,
  rawPassword: unknown
): Promise<void> => {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  if (!token) throw new EmailOtpError(400, 'INVALID_RESET_TOKEN', 'Invalid reset session');
  if (password.length < 8 || password.length > 72) {
    throw new EmailOtpError(400, 'WEAK_PASSWORD', 'Password must be 8-72 characters');
  }

  const { userId } = verifyResetToken(token);
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
  if (error) {
    const message = error.message?.toLowerCase() ?? '';
    if (message.includes('password')) {
      throw new EmailOtpError(400, 'WEAK_PASSWORD', 'Password is not accepted');
    }
    throw new Error('Unable to reset password');
  }
};
