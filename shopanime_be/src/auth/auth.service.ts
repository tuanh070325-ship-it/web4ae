import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import crypto from 'crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { DatabaseExecutor } from '../db/db.service.js';
import { DbService } from '../db/db.service.js';
import type { RequestUser } from '../db/auth.guard.js';
import { createAuthToken, getAuthTokenTtlSeconds, hashClientIp } from './token.js';
import { hashPassword, verifyPassword } from './password.js';

interface UserRow extends RowDataPacket {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  status: string;
  role: string;
  session_version?: number;
}

export interface SessionClientMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export interface PublicUser {
  id: number;
  username: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  status: string;
  role: string;
}

export async function revokeAllUserSessionsInDb(executor: DatabaseExecutor, userId: number): Promise<number> {
  const result = await executor.execute<ResultSetHeader>('DELETE FROM user_sessions WHERE user_id = ?', [userId]);
  return Number(result.affectedRows || 0);
}

@Injectable()
export class AuthService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  async register(
    body: { username?: string; email?: string; password?: string; full_name?: string },
    meta: SessionClientMeta = {},
  ) {
    const username = body.username?.trim();
    const email = body.email?.trim().toLowerCase();
    const password = body.password || '';

    if (!username || !email || password.length < 6) {
      throw new BadRequestException('Username, valid email, and password with at least 6 characters are required');
    }

    const existing = await this.db.one<UserRow>('SELECT * FROM users WHERE username = ? OR email = ?', [username, email]);
    if (existing) {
      throw new BadRequestException('Username or email already exists');
    }

    const passwordHash = await hashPassword(password);
    const result = await this.db.execute<ResultSetHeader>(
      `
        INSERT INTO users (username, email, password_hash, full_name, status, role, session_version)
        VALUES (?, ?, ?, ?, 'ACTIVE', 'CUSTOMER', 1)
      `,
      [username, email, passwordHash, body.full_name?.trim() || username],
    );

    const user = await this.getUserById(result.insertId);
    return this.createSession(user, meta);
  }

  async login(
    body: { email?: string; username?: string; password?: string },
    meta: SessionClientMeta = {},
  ) {
    const login = (body.email || body.username || '').trim().toLowerCase();
    const password = body.password || '';
    if (!login || !password) {
      throw new BadRequestException('Email/username and password are required');
    }

    const user = await this.db.one<UserRow>('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?', [login, login]);
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordMatches = await verifyPassword(password, user.password_hash);
    const isLegacySeedLogin = user.password_hash === 'dev-password-hash' && password === 'password123';
    if (!passwordMatches && !isLegacySeedLogin) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (isLegacySeedLogin) {
      await this.db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(password), user.id]);
    }

    await this.db.execute('UPDATE users SET last_login_at = NOW(), failed_login_attempts = 0 WHERE id = ?', [user.id]);
    return this.createSession(user, meta);
  }

  async me(user: RequestUser) {
    return this.toPublicUser(await this.getUserById(user.id));
  }

  async logout(user: RequestUser) {
    if (user.sessionId) {
      await this.db.execute('DELETE FROM user_sessions WHERE session_id = ? AND user_id = ?', [
        user.sessionId,
        user.id,
      ]);
    }
    return { success: true, message: 'Logged out' };
  }

  private async getUserById(id: number) {
    const user = await this.db.one<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!user) {
      throw new UnauthorizedException('Invalid user');
    }
    return user;
  }

  private async createSession(user: UserRow, meta: SessionClientMeta = {}) {
    const publicUser = this.toPublicUser(user);
    const sessionId = crypto.randomBytes(32).toString('hex');
    const ttlSeconds = getAuthTokenTtlSeconds();
    const sessionVersion = Number(user.session_version ?? 1);
    const ipHash = hashClientIp(meta.ip);
    const userAgent = meta.userAgent ? String(meta.userAgent).slice(0, 255) : null;

    await this.db.execute(
      `
        INSERT INTO user_sessions (session_id, user_id, ip_hash, user_agent, expires_at)
        VALUES (?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))
      `,
      [sessionId, user.id, ipHash, userAgent, ttlSeconds],
    );

    return {
      user: publicUser,
      token: createAuthToken({
        sub: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        sid: sessionId,
        ver: sessionVersion,
      }),
    };
  }

  private toPublicUser(user: UserRow): PublicUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      avatar_url: user.avatar_url,
      phone: user.phone,
      status: user.status,
      role: user.role,
    };
  }
}
