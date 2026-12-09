import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import crypto from 'crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DbService } from '../db/db.service.js';
import { revokeAllUserSessionsInDb, type SessionClientMeta } from './auth.service.js';
import { EmailWebhookService } from './email-webhook.service.js';
import { hashPassword } from './password.js';
import { hashClientIp } from './token.js';

const DEFAULT_RESET_TTL_MINUTES = 15;
const COOLDOWN_WINDOW_MINUTES = 60;
const COOLDOWN_SCHEDULE_SECONDS = [30, 60, 120, 180] as const;
const MAX_OTP_ATTEMPTS = 5;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getCooldownSeconds(attemptIndex: number): number {
  const safeIndex = Math.max(0, Math.min(attemptIndex, COOLDOWN_SCHEDULE_SECONDS.length - 1));
  return COOLDOWN_SCHEDULE_SECONDS[safeIndex];
}

interface ResetTargetUserRow extends RowDataPacket {
  id: number;
  username: string;
  email: string;
  full_name: string | null;
  status: string;
}

interface PasswordResetSessionRow extends RowDataPacket {
  id: number;
  public_session_id: string;
  user_id: number;
  client_binding_hash: string;
  link_token_hash: string;
  otp_code_hash: string;
  grant_token_hash: string | null;
  status: string;
  attempt_count: number;
  expires_at: Date | string;
  verified_at: Date | string | null;
  consumed_at: Date | string | null;
  is_expired?: number;
  remaining_seconds?: number;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hmacOtpHex(publicSessionId: string, code: string): string {
  const secret = process.env.JWT_SECRET || 'dev-secret-change-me';
  return crypto
    .createHmac('sha256', `${secret}:${publicSessionId}`)
    .update(code)
    .digest('hex');
}

function timingSafeMatchHex(expectedHex: string | null | undefined, actualHex: string): boolean {
  if (!expectedHex || !/^[a-f0-9]{64}$/i.test(expectedHex) || !/^[a-f0-9]{64}$/i.test(actualHex)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(actualHex, 'hex'));
}

function getResetTtlMinutes(): number {
  const configured = Number(process.env.PASSWORD_RESET_TTL_MINUTES || DEFAULT_RESET_TTL_MINUTES);
  return Number.isSafeInteger(configured) && configured >= 5 && configured <= 60
    ? configured
    : DEFAULT_RESET_TTL_MINUTES;
}

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(EmailWebhookService) private readonly emailWebhookService: EmailWebhookService,
  ) {}

  async requestPasswordReset(rawEmail: unknown, meta: SessionClientMeta = {}) {
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!email || !EMAIL_REGEX.test(email)) {
      throw new BadRequestException('Please enter a valid email address.');
    }

    const ttlMinutes = getResetTtlMinutes();
    const expiresInSeconds = ttlMinutes * 60;
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    const user = await this.db.one<ResetTargetUserRow>(
      'SELECT id, username, email, full_name, status FROM users WHERE LOWER(email) = ? LIMIT 1',
      [email],
    );

    // Anti-enumeration: return identical session structure even when email does not match an active user
    if (!user || user.status !== 'ACTIVE') {
      return {
        rid: crypto.randomBytes(24).toString('hex'),
        client_session_token: crypto.randomBytes(32).toString('hex'),
        expires_at: expiresAt.toISOString(),
        expires_in_seconds: expiresInSeconds,
        cooldown_seconds: getCooldownSeconds(0),
      };
    }

    const recentStats = await this.db.one<RowDataPacket & { recent_count: number; elapsed_seconds: number | null }>(
      `
        SELECT
          COUNT(*) AS recent_count,
          TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS elapsed_seconds
        FROM password_reset_sessions
        WHERE user_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
      `,
      [user.id, COOLDOWN_WINDOW_MINUTES],
    );

    const recentCount = Number(recentStats?.recent_count || 0);
    const elapsedSeconds = recentStats?.elapsed_seconds !== null && recentStats?.elapsed_seconds !== undefined
      ? Number(recentStats.elapsed_seconds)
      : null;

    if (recentCount > 0 && elapsedSeconds !== null) {
      const requiredCooldown = getCooldownSeconds(recentCount - 1);
      if (elapsedSeconds >= 0 && elapsedSeconds < requiredCooldown) {
        const waitSeconds = Math.max(1, requiredCooldown - elapsedSeconds);
        throw new BadRequestException(`Please wait ${waitSeconds} seconds before requesting a new code.`);
      }
    }

    const nextCooldownSeconds = getCooldownSeconds(recentCount);

    const rid = crypto.randomBytes(24).toString('hex');
    const clientSessionToken = crypto.randomBytes(32).toString('hex');
    const linkToken = crypto.randomBytes(32).toString('hex');
    const otpCode = String(crypto.randomInt(100000, 1000000));

    const clientBindingHash = sha256Hex(clientSessionToken);
    const linkTokenHash = sha256Hex(linkToken);
    const otpCodeHash = hmacOtpHex(rid, otpCode);
    const ipHash = hashClientIp(meta.ip);
    const userAgent = meta.userAgent ? String(meta.userAgent).slice(0, 255) : null;

    const insertedId = await this.db.transaction(async (tx) => {
      await tx.execute(
        `
          UPDATE password_reset_sessions
          SET status = 'SUPERSEDED', grant_token_hash = NULL
          WHERE user_id = ? AND status IN ('PENDING', 'VERIFIED')
        `,
        [user.id],
      );

      const res = await tx.execute<ResultSetHeader>(
        `
          INSERT INTO password_reset_sessions (
            public_session_id, user_id, client_binding_hash, link_token_hash, otp_code_hash,
            status, attempt_count, ip_hash, user_agent, expires_at
          ) VALUES (?, ?, ?, ?, ?, 'PENDING', 0, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))
        `,
        [rid, user.id, clientBindingHash, linkTokenHash, otpCodeHash, ipHash, userAgent, ttlMinutes],
      );
      return Number(res.insertId);
    });

    const resetUrl = `${this.emailWebhookService.getFrontendOrigin()}/reset-password?rid=${encodeURIComponent(rid)}&token=${encodeURIComponent(linkToken)}`;

    try {
      await this.emailWebhookService.sendPasswordResetEmail({
        toEmail: user.email,
        toName: user.full_name || user.username,
        sessionId: rid,
        code: otpCode,
        resetUrl,
        expiresInMinutes: ttlMinutes,
        expiresAt,
      });
    } catch (error) {
      await this.db.execute('DELETE FROM password_reset_sessions WHERE id = ?', [insertedId]);
      throw error;
    }

    return {
      rid,
      client_session_token: clientSessionToken,
      expires_at: expiresAt.toISOString(),
      expires_in_seconds: expiresInSeconds,
      cooldown_seconds: nextCooldownSeconds,
    };
  }

  async verifyResetCode(input: {
    rid?: unknown;
    client_session_token?: unknown;
    code?: unknown;
  }) {
    const rid = typeof input.rid === 'string' ? input.rid.trim() : '';
    const clientSessionToken = typeof input.client_session_token === 'string' ? input.client_session_token.trim() : '';
    const code = typeof input.code === 'string' ? input.code.trim() : '';

    if (!rid || !clientSessionToken) {
      throw new BadRequestException(
        'No verification session found in this browser. Please use the link in your email or start a new reset request.',
      );
    }
    if (!/^\d{6}$/.test(code)) {
      throw new BadRequestException('Verification code must be exactly 6 digits.');
    }

    const outcome = await this.db.transaction(async (tx) => {
      const row = await tx.one<PasswordResetSessionRow>(
        `
          SELECT *, (expires_at <= NOW()) AS is_expired
          FROM password_reset_sessions
          WHERE public_session_id = ?
          FOR UPDATE
        `,
        [rid],
      );

      if (!row) {
        return { ok: false as const, message: 'Verification session not found. Please start a new password reset request.' };
      }

      if (!timingSafeMatchHex(row.client_binding_hash, sha256Hex(clientSessionToken))) {
        return {
          ok: false as const,
          message: 'Verification code does not match the browser session that requested it. Please open the link in your email or request a new code in this browser.',
        };
      }

      if (row.status === 'SUPERSEDED') {
        return {
          ok: false as const,
          message: 'This verification code belongs to a previous request that was superseded. Please use the 6-digit code from the latest email.',
        };
      }

      if (row.status === 'COMPLETED' || row.consumed_at) {
        return { ok: false as const, message: 'This password reset session has already been used.' };
      }

      if (row.status === 'LOCKED' || Number(row.attempt_count) >= MAX_OTP_ATTEMPTS) {
        return {
          ok: false as const,
          message: 'This verification session is locked after 5 incorrect attempts. Please request a new code.',
        };
      }

      if (Number(row.is_expired) === 1 || row.status === 'EXPIRED') {
        if (row.status !== 'EXPIRED') {
          await tx.execute("UPDATE password_reset_sessions SET status = 'EXPIRED' WHERE id = ?", [row.id]);
        }
        return {
          ok: false as const,
          message: 'The 6-digit verification code has expired. Please request a new code.',
        };
      }

      const codeMatched = timingSafeMatchHex(row.otp_code_hash, hmacOtpHex(rid, code));
      if (!codeMatched) {
        const nextAttempts = Number(row.attempt_count) + 1;
        const nextStatus = nextAttempts >= MAX_OTP_ATTEMPTS ? 'LOCKED' : row.status;
        await tx.execute(
          'UPDATE password_reset_sessions SET attempt_count = ?, status = ? WHERE id = ?',
          [nextAttempts, nextStatus, row.id],
        );
        const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
        return {
          ok: false as const,
          message:
            remainingAttempts > 0
              ? `Incorrect 6-digit verification code (${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining for this session).`
              : 'Too many incorrect attempts (5/5). This verification session is now locked; please request a new code.',
        };
      }

      const resetGrantToken = crypto.randomBytes(32).toString('hex');
      const grantHash = sha256Hex(resetGrantToken);
      await tx.execute(
        `
          UPDATE password_reset_sessions
          SET status = 'VERIFIED', verified_at = NOW(), grant_token_hash = ?
          WHERE id = ?
        `,
        [grantHash, row.id],
      );

      return {
        ok: true as const,
        reset_grant_token: resetGrantToken,
        expires_at: new Date(row.expires_at).toISOString(),
      };
    });

    if (!outcome.ok) {
      throw new BadRequestException(outcome.message);
    }

    return {
      verified: true,
      reset_grant_token: outcome.reset_grant_token,
      expires_at: outcome.expires_at,
    };
  }

  async validateResetLink(input: { rid?: unknown; token?: unknown }) {
    const rid = typeof input.rid === 'string' ? input.rid.trim() : '';
    const token = typeof input.token === 'string' ? input.token.trim() : '';

    if (!rid || !token) {
      throw new BadRequestException('Password reset link is invalid or incomplete.');
    }

    const row = await this.db.one<PasswordResetSessionRow>(
      `
        SELECT *, TIMESTAMPDIFF(SECOND, NOW(), expires_at) AS remaining_seconds
        FROM password_reset_sessions
        WHERE public_session_id = ?
        LIMIT 1
      `,
      [rid],
    );

    if (!row || !timingSafeMatchHex(row.link_token_hash, sha256Hex(token))) {
      throw new BadRequestException('Password reset link is invalid.');
    }

    if (row.status === 'SUPERSEDED') {
      throw new BadRequestException('This link belongs to an older request that was superseded by a newer email.');
    }

    if (row.status === 'COMPLETED' || row.consumed_at) {
      throw new BadRequestException('This password reset link has already been used.');
    }

    if (row.status === 'LOCKED') {
      throw new BadRequestException('This password reset session has been locked. Please request a new reset.');
    }

    const remainingSeconds = Number(row.remaining_seconds ?? 0);
    if (remainingSeconds <= 0 || row.status === 'EXPIRED') {
      throw new BadRequestException('This password reset link has expired (over 15 minutes). Please request a new one.');
    }

    return {
      valid: true,
      expires_at: new Date(row.expires_at).toISOString(),
      remaining_seconds: remainingSeconds,
    };
  }

  async resetPassword(input: {
    rid?: unknown;
    new_password?: unknown;
    client_session_token?: unknown;
    reset_grant_token?: unknown;
    link_token?: unknown;
  }) {
    const rid = typeof input.rid === 'string' ? input.rid.trim() : '';
    const newPassword = typeof input.new_password === 'string' ? input.new_password : '';
    const clientSessionToken = typeof input.client_session_token === 'string' ? input.client_session_token.trim() : '';
    const resetGrantToken = typeof input.reset_grant_token === 'string' ? input.reset_grant_token.trim() : '';
    const linkToken = typeof input.link_token === 'string' ? input.link_token.trim() : '';

    if (!rid) {
      throw new BadRequestException('Missing password reset session ID.');
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      throw new BadRequestException('New password must be between 6 and 128 characters.');
    }
    if (!linkToken && (!clientSessionToken || !resetGrantToken)) {
      throw new BadRequestException('Missing password reset session verification credentials.');
    }

    const newPasswordHash = await hashPassword(newPassword);

    const outcome = await this.db.transaction(async (tx) => {
      const row = await tx.one<PasswordResetSessionRow>(
        `
          SELECT *, (expires_at <= NOW()) AS is_expired
          FROM password_reset_sessions
          WHERE public_session_id = ?
          FOR UPDATE
        `,
        [rid],
      );

      if (!row) {
        return { ok: false as const, message: 'Invalid password reset session.' };
      }

      if (row.status === 'SUPERSEDED') {
        return { ok: false as const, message: 'This reset session was superseded by a newer request.' };
      }

      if (row.status === 'COMPLETED' || row.consumed_at) {
        return { ok: false as const, message: 'This password reset session has already been used.' };
      }

      if (row.status === 'LOCKED') {
        return { ok: false as const, message: 'This password reset session has been locked.' };
      }

      if (Number(row.is_expired) === 1 || row.status === 'EXPIRED') {
        if (row.status !== 'EXPIRED') {
          await tx.execute("UPDATE password_reset_sessions SET status = 'EXPIRED', grant_token_hash = NULL WHERE id = ?", [row.id]);
        }
        return { ok: false as const, message: 'Password reset session has expired. Please request a new one.' };
      }

      let authorized = false;
      if (linkToken) {
        authorized =
          (row.status === 'PENDING' || row.status === 'VERIFIED') &&
          timingSafeMatchHex(row.link_token_hash, sha256Hex(linkToken));
      } else {
        authorized =
          row.status === 'VERIFIED' &&
          timingSafeMatchHex(row.client_binding_hash, sha256Hex(clientSessionToken)) &&
          timingSafeMatchHex(row.grant_token_hash, sha256Hex(resetGrantToken));
      }

      if (!authorized) {
        return {
          ok: false as const,
          message: 'Password reset session credentials do not match or are no longer valid.',
        };
      }

      const updateUser = await tx.execute<ResultSetHeader>(
        `
          UPDATE users
          SET password_hash = ?,
              session_version = COALESCE(session_version, 1) + 1,
              failed_login_attempts = 0,
              locked_until = NULL
          WHERE id = ? AND status = 'ACTIVE'
        `,
        [newPasswordHash, row.user_id],
      );

      if (updateUser.affectedRows === 0) {
        return { ok: false as const, message: 'Account is no longer active for password reset.' };
      }

      await tx.execute(
        `
          UPDATE password_reset_sessions
          SET status = 'COMPLETED', consumed_at = NOW(), grant_token_hash = NULL
          WHERE id = ?
        `,
        [row.id],
      );

      await tx.execute(
        `
          UPDATE password_reset_sessions
          SET status = 'SUPERSEDED', grant_token_hash = NULL
          WHERE user_id = ? AND id <> ? AND status IN ('PENDING', 'VERIFIED')
        `,
        [row.user_id, row.id],
      );

      // Delete ALL active database sessions of this account across every browser/device
      const revokedSessions = await revokeAllUserSessionsInDb(tx, Number(row.user_id));

      return {
        ok: true as const,
        revokedSessions,
      };
    });

    if (!outcome.ok) {
      throw new BadRequestException(outcome.message);
    }

    return {
      success: true,
      revoked_sessions: outcome.revokedSessions,
      message: 'Password updated successfully. All previous login sessions have been signed out.',
    };
  }
}
