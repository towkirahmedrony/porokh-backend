import { Request, Response } from 'express';
import { authService } from './auth.service';
import {
  EmailOtpError,
  requestEmailCode,
  resetPasswordWithToken,
  verifyEmailCode,
  type EmailOtpPurpose,
} from './emailOtp.service';

const readPurpose = (value: unknown): EmailOtpPurpose | null =>
  value === 'signup_verify' || value === 'password_reset' ? value : null;

const sendError = (res: Response, error: unknown) => {
  if (error instanceof EmailOtpError) {
    if (error.retryAfter !== undefined) {
      res.setHeader('Retry-After', String(Math.max(0, error.retryAfter)));
    }
    return res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
      ...(error.retryAfter !== undefined ? { retry_after: error.retryAfter } : {}),
    });
  }
  console.error('[email-otp] unexpected error:', error instanceof Error ? error.message : error);
  return res.status(503).json({
    success: false,
    code: 'UNAVAILABLE',
    message: 'Service is temporarily unavailable',
  });
};

export const emailOtpController = {
  /** POST /auth/email-code/request */
  async request(req: Request, res: Response) {
    const purpose = readPurpose(req.body?.purpose);
    if (!purpose) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_FAILED',
        message: 'A valid purpose is required',
      });
    }

    try {
      const result = await requestEmailCode(req.body?.email, purpose);
      return res.status(200).json({
        success: true,
        expires_in: result.expiresIn,
        resend_after: result.resendAfter,
      });
    } catch (error) {
      return sendError(res, error);
    }
  },

  /** POST /auth/email-code/verify */
  async verify(req: Request, res: Response) {
    const purpose = readPurpose(req.body?.purpose);
    if (!purpose) {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_FAILED',
        message: 'A valid purpose is required',
      });
    }

    try {
      const result = await verifyEmailCode(req.body?.email, purpose, req.body?.code);

      if (result.purpose === 'password_reset') {
        return res.status(200).json({
          success: true,
          reset_token: result.resetToken,
        });
      }

      // Signing the user in right after verification keeps the onboarding
      // step seamless (the account was created without an active session).
      const session = await authService.mintSessionForEmail(result.email);
      return res.status(200).json({
        success: true,
        session: session
          ? {
              access_token: session.access_token,
              refresh_token: session.refresh_token,
              expires_at: session.expires_at,
              expires_in: session.expires_in,
              token_type: session.token_type,
            }
          : null,
      });
    } catch (error) {
      return sendError(res, error);
    }
  },

  /** POST /auth/password/reset */
  async resetPassword(req: Request, res: Response) {
    try {
      await resetPasswordWithToken(req.body?.reset_token, req.body?.password);
      return res.status(200).json({ success: true });
    } catch (error) {
      return sendError(res, error);
    }
  },
};
