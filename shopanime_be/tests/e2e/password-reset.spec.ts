import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { BadRequestException, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import http from 'http';
import type { AddressInfo } from 'net';
import type { RowDataPacket } from 'mysql2/promise';
import dotenv from 'dotenv';
import { DbService } from '../../src/db/db.service.js';
import { AuthGuard, OptionalAuthGuard } from '../../src/db/auth.guard.js';
import { AuthService } from '../../src/auth/auth.service.js';
import { EmailWebhookService } from '../../src/auth/email-webhook.service.js';
import { PasswordResetService } from '../../src/auth/password-reset.service.js';

dotenv.config({ path: '.env' });

interface CapturedWebhookPayload {
  event: string;
  fromEmail: string;
  toEmail: string;
  subject: string;
  html: string;
  text: string;
  resetData: {
    sessionId: string;
    code: string;
    resetUrl: string;
    expiresInMinutes: number;
    expiresAt: string;
  };
  inlineLogo?: {
    cid: string;
    filename: string;
    mimeType: string;
    url: string;
    contentBase64?: string;
  };
}

function mockHttpContext(authorization?: string): ExecutionContext {
  const headers: Record<string, string> = {};
  if (authorization !== undefined) {
    headers['authorization'] = authorization;
  }
  const request: { headers: Record<string, string>; user?: unknown } = { headers };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('Password Reset, Gmail Webhook & Full DB Session Revocation E2E Suite', () => {
  let db: DbService;
  let authService: AuthService;
  let emailWebhookService: EmailWebhookService;
  let passwordResetService: PasswordResetService;
  let authGuard: AuthGuard;
  let optionalAuthGuard: OptionalAuthGuard;

  let webhookServer: http.Server;
  const capturedEmails: CapturedWebhookPayload[] = [];
  let prevWebhookUrl: string | undefined;
  let prevSystemEmail: string | undefined;

  const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const testUsername = `reset_e2e_${uniqueSuffix}`;
  const testEmail = `reset.e2e.${uniqueSuffix}@example.com`;
  let testUserId = 0;

  async function bypassCooldown(userId: number) {
    await db.execute(
      'UPDATE password_reset_sessions SET created_at = DATE_SUB(NOW(), INTERVAL 2 MINUTE) WHERE user_id = ?',
      [userId],
    );
  }

  beforeAll(async () => {
    prevWebhookUrl = process.env.ADMIN_EMAIL_WEBHOOK_URL;
    prevSystemEmail = process.env.ADMIN_SYSTEM_EMAIL;

    webhookServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += String(chunk);
      });
      req.on('end', () => {
        try {
          capturedEmails.push(JSON.parse(raw) as CapturedWebhookPayload);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400);
          res.end();
        }
      });
    });

    await new Promise<void>((resolve) => {
      webhookServer.listen(0, '127.0.0.1', () => resolve());
    });
    const port = (webhookServer.address() as AddressInfo).port;
    process.env.ADMIN_EMAIL_WEBHOOK_URL = `http://127.0.0.1:${port}/webhook/email`;
    process.env.ADMIN_SYSTEM_EMAIL = 'security@akibacore.vn';

    db = new DbService();
    await db.onModuleInit();

    authService = new AuthService(db);
    emailWebhookService = new EmailWebhookService();
    passwordResetService = new PasswordResetService(db, emailWebhookService);
    authGuard = new AuthGuard(db);
    optionalAuthGuard = new OptionalAuthGuard(db);

    const registered = await authService.register(
      {
        username: testUsername,
        email: testEmail,
        password: 'OldPassword123',
        full_name: 'Kaito Reset Tester',
      },
      { ip: '127.0.0.1', userAgent: 'Jest-E2E-Device-0' },
    );
    testUserId = registered.user.id;
  });

  afterAll(async () => {
    if (testUserId > 0) {
      await db.execute('DELETE FROM password_reset_sessions WHERE user_id = ?', [testUserId]);
      await db.execute('DELETE FROM user_sessions WHERE user_id = ?', [testUserId]);
      await db.execute('DELETE FROM users WHERE id = ?', [testUserId]);
    }

    if (prevWebhookUrl === undefined) {
      delete process.env.ADMIN_EMAIL_WEBHOOK_URL;
    } else {
      process.env.ADMIN_EMAIL_WEBHOOK_URL = prevWebhookUrl;
    }
    if (prevSystemEmail === undefined) {
      delete process.env.ADMIN_SYSTEM_EMAIL;
    } else {
      process.env.ADMIN_SYSTEM_EMAIL = prevSystemEmail;
    }

    await new Promise<void>((resolve) => webhookServer.close(() => resolve()));
    await db.onModuleDestroy();
  });

  it('TC1: dispatches Gmail-ready HTML template with system logo, 6-digit code, and time-limited reset link via ADMIN_EMAIL_WEBHOOK_URL', async () => {
    capturedEmails.length = 0;
    const session = await passwordResetService.requestPasswordReset(testEmail, {
      ip: '127.0.0.1',
      userAgent: 'Jest-Browser-A',
    });

    expect(session.rid).toBeTruthy();
    expect(session.client_session_token).toHaveLength(64);
    expect(capturedEmails).toHaveLength(1);

    const mail = capturedEmails[0];
    expect(mail.event).toBe('auth.password_reset_requested');
    expect(mail.fromEmail).toBe('security@akibacore.vn');
    expect(mail.toEmail).toBe(testEmail);
    expect(mail.resetData.code).toMatch(/^\d{6}$/);
    expect(mail.resetData.sessionId).toBe(session.rid);
    expect(mail.resetData.resetUrl).toContain(`/reset-password?rid=${session.rid}&token=`);
    expect(mail.html).toContain('Akiba');
    expect(mail.html).toContain(mail.resetData.code);
    expect(mail.html).toContain('15 minutes');
    expect(mail.inlineLogo?.mimeType).toBe('image/png');
    expect(mail.inlineLogo?.contentBase64).toBeTruthy();

    // Cooldown guard prevents immediate spam resend within 60s
    await expect(passwordResetService.requestPasswordReset(testEmail)).rejects.toThrow(BadRequestException);
  });

  it('TC2: enforces session binding for 6-digit code and invalidates superseded codes when a new email is requested', async () => {
    await bypassCooldown(testUserId);
    capturedEmails.length = 0;

    const sessionA = await passwordResetService.requestPasswordReset(testEmail);
    const codeA = capturedEmails[0].resetData.code;

    // Wrong browser session token cannot verify sessionA's 6-digit code
    await expect(
      passwordResetService.verifyResetCode({
        rid: sessionA.rid,
        client_session_token: 'f'.repeat(64),
        code: codeA,
      }),
    ).rejects.toThrow(BadRequestException);

    // Request a newer reset email -> sessionA becomes SUPERSEDED
    await bypassCooldown(testUserId);
    const sessionB = await passwordResetService.requestPasswordReset(testEmail);
    const codeB = capturedEmails[1].resetData.code;

    // Entering sessionA's old code in sessionA must fail as SUPERSEDED
    await expect(
      passwordResetService.verifyResetCode({
        rid: sessionA.rid,
        client_session_token: sessionA.client_session_token,
        code: codeA,
      }),
    ).rejects.toThrow(BadRequestException);

    // Entering sessionA's code against sessionB must also fail
    if (codeA !== codeB) {
      await expect(
        passwordResetService.verifyResetCode({
          rid: sessionB.rid,
          client_session_token: sessionB.client_session_token,
          code: codeA,
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('TC3: locks reset session after 5 wrong 6-digit code attempts and rejects expired sessions', async () => {
    await bypassCooldown(testUserId);
    capturedEmails.length = 0;

    const session = await passwordResetService.requestPasswordReset(testEmail);
    const realCode = capturedEmails[0].resetData.code;
    const wrongCode = realCode === '000000' ? '999999' : '000000';

    for (let i = 0; i < 5; i += 1) {
      await expect(
        passwordResetService.verifyResetCode({
          rid: session.rid,
          client_session_token: session.client_session_token,
          code: wrongCode,
        }),
      ).rejects.toThrow(BadRequestException);
    }

    // 6th attempt even with the REAL 6-digit code must be rejected because session is LOCKED
    await expect(
      passwordResetService.verifyResetCode({
        rid: session.rid,
        client_session_token: session.client_session_token,
        code: realCode,
      }),
    ).rejects.toThrow(BadRequestException);

    // Expired session check
    await bypassCooldown(testUserId);
    capturedEmails.length = 0;
    const expSession = await passwordResetService.requestPasswordReset(testEmail);
    const expCode = capturedEmails[0].resetData.code;
    const expUrl = new URL(capturedEmails[0].resetData.resetUrl);
    const expLinkToken = expUrl.searchParams.get('token') || '';

    await db.execute(
      'UPDATE password_reset_sessions SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE public_session_id = ?',
      [expSession.rid],
    );

    await expect(
      passwordResetService.verifyResetCode({
        rid: expSession.rid,
        client_session_token: expSession.client_session_token,
        code: expCode,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      passwordResetService.validateResetLink({
        rid: expSession.rid,
        token: expLinkToken,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('TC4: resetting password via verified 6-digit code deletes ALL active user_sessions from DB and revokes every old Bearer token', async () => {
    // Log in from 2 additional devices so user has multiple active sessions in DB
    const loginDevice1 = await authService.login(
      { email: testEmail, password: 'OldPassword123' },
      { ip: '10.0.0.1', userAgent: 'Device-1' },
    );
    const loginDevice2 = await authService.login(
      { email: testEmail, password: 'OldPassword123' },
      { ip: '10.0.0.2', userAgent: 'Device-2' },
    );

    // Both tokens pass AuthGuard & OptionalAuthGuard before password reset
    await expect(authGuard.canActivate(mockHttpContext(`Bearer ${loginDevice1.token}`))).resolves.toBe(true);
    await expect(optionalAuthGuard.canActivate(mockHttpContext(`Bearer ${loginDevice2.token}`))).resolves.toBe(true);

    const beforeCount = await db.one<RowDataPacket & { total: number }>(
      'SELECT COUNT(*) AS total FROM user_sessions WHERE user_id = ?',
      [testUserId],
    );
    expect(Number(beforeCount?.total)).toBeGreaterThanOrEqual(3);

    // Perform password reset via session-bound 6-digit code
    await bypassCooldown(testUserId);
    capturedEmails.length = 0;
    const resetSession = await passwordResetService.requestPasswordReset(testEmail);
    const otpCode = capturedEmails[0].resetData.code;

    const verified = await passwordResetService.verifyResetCode({
      rid: resetSession.rid,
      client_session_token: resetSession.client_session_token,
      code: otpCode,
    });
    expect(verified.verified).toBe(true);

    const completed = await passwordResetService.resetPassword({
      rid: resetSession.rid,
      client_session_token: resetSession.client_session_token,
      reset_grant_token: verified.reset_grant_token,
      new_password: 'NewSecurePassword456',
    });
    expect(completed.success).toBe(true);
    expect(completed.revoked_sessions).toBeGreaterThanOrEqual(3);

    // 1. ALL rows in user_sessions for this user MUST be deleted from database
    const afterCount = await db.one<RowDataPacket & { total: number }>(
      'SELECT COUNT(*) AS total FROM user_sessions WHERE user_id = ?',
      [testUserId],
    );
    expect(Number(afterCount?.total)).toBe(0);

    // 2. Old Bearer tokens from both devices MUST immediately fail with 401 Unauthorized
    await expect(authGuard.canActivate(mockHttpContext(`Bearer ${loginDevice1.token}`))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      optionalAuthGuard.canActivate(mockHttpContext(`Bearer ${loginDevice2.token}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // 3. Replaying the same reset session again MUST be rejected
    await expect(
      passwordResetService.resetPassword({
        rid: resetSession.rid,
        client_session_token: resetSession.client_session_token,
        reset_grant_token: verified.reset_grant_token,
        new_password: 'AnotherPassword789',
      }),
    ).rejects.toThrow(BadRequestException);

    // 4. Old password fails, new password succeeds and creates a fresh DB session
    await expect(authService.login({ email: testEmail, password: 'OldPassword123' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const freshLogin = await authService.login({ email: testEmail, password: 'NewSecurePassword456' });
    await expect(authGuard.canActivate(mockHttpContext(`Bearer ${freshLogin.token}`))).resolves.toBe(true);

    // 5. Direct Gmail reset link flow also resets password and wipes freshLogin's DB session
    await bypassCooldown(testUserId);
    capturedEmails.length = 0;
    const linkSession = await passwordResetService.requestPasswordReset(testEmail);
    const parsedUrl = new URL(capturedEmails[0].resetData.resetUrl);
    const emailLinkToken = parsedUrl.searchParams.get('token') || '';

    const linkValidation = await passwordResetService.validateResetLink({
      rid: linkSession.rid,
      token: emailLinkToken,
    });
    expect(linkValidation.valid).toBe(true);

    await passwordResetService.resetPassword({
      rid: linkSession.rid,
      link_token: emailLinkToken,
      new_password: 'FinalResetPassword789',
    });

    await expect(authGuard.canActivate(mockHttpContext(`Bearer ${freshLogin.token}`))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
