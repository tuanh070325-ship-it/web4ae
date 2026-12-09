import { describe, expect, jest, test } from '@jest/globals';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../../src/auth/auth.service.js';
import { hashPassword, verifyPassword } from '../../src/auth/password.js';
import { verifyAuthToken } from '../../src/auth/token.js';
import type { DbService } from '../../src/db/db.service.js';

function createMockDb() {
  return {
    one: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    execute: jest.fn<(...args: unknown[]) => Promise<{ insertId: number; affectedRows: number }>>(),
    transaction: jest.fn(),
  };
}

describe('AuthService (Unit)', () => {
  test('hashes and verifies password securely with scrypt', async () => {
    const hashed = await hashPassword('AkibaCore#2026');
    expect(hashed).not.toBe('AkibaCore#2026');
    await expect(verifyPassword('AkibaCore#2026', hashed)).resolves.toBe(true);
    await expect(verifyPassword('WrongPassword', hashed)).resolves.toBe(false);
  });

  test('rejects registration when username/email missing or password < 6 chars', async () => {
    const db = createMockDb();
    const service = new AuthService(db as unknown as DbService);

    await expect(
      service.register({ username: 'otaku', email: 'otaku@example.com', password: '123' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  test('rejects duplicate username or email on registration', async () => {
    const db = createMockDb();
    db.one.mockResolvedValueOnce({ id: 1, username: 'otaku', email: 'otaku@example.com' });
    const service = new AuthService(db as unknown as DbService);

    await expect(
      service.register({ username: 'otaku', email: 'otaku@example.com', password: 'password123' }),
    ).rejects.toThrow('Username or email already exists');
  });

  test('registers a new user, persists session, and returns signed token', async () => {
    const db = createMockDb();
    const createdUser = {
      id: 42,
      username: 'new_reader',
      email: 'reader@example.com',
      password_hash: 'hashed',
      full_name: 'New Reader',
      avatar_url: null,
      phone: null,
      status: 'ACTIVE',
      role: 'CUSTOMER',
      session_version: 1,
    };

    db.one
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(createdUser);
    db.execute
      .mockResolvedValueOnce({ insertId: 42, affectedRows: 1 })
      .mockResolvedValueOnce({ insertId: 1, affectedRows: 1 });

    const service = new AuthService(db as unknown as DbService);
    const result = await service.register(
      { username: 'new_reader', email: 'Reader@Example.com', password: 'Password123', full_name: 'New Reader' },
      { ip: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(result.user.id).toBe(42);
    expect(result.user.role).toBe('CUSTOMER');
    const payload = verifyAuthToken(result.token);
    expect(payload?.sub).toBe(42);
    expect(payload?.email).toBe('reader@example.com');
  });

  test('rejects login for inactive/locked account or wrong password', async () => {
    const db = createMockDb();
    const passwordHash = await hashPassword('CorrectPass123');
    const service = new AuthService(db as unknown as DbService);

    db.one.mockResolvedValueOnce({
      id: 2,
      username: 'locked',
      email: 'locked@example.com',
      password_hash: passwordHash,
      status: 'BANNED',
      role: 'CUSTOMER',
    });
    await expect(
      service.login({ email: 'locked@example.com', password: 'CorrectPass123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    db.one.mockResolvedValueOnce({
      id: 3,
      username: 'active_user',
      email: 'active@example.com',
      password_hash: passwordHash,
      status: 'ACTIVE',
      role: 'CUSTOMER',
    });
    await expect(
      service.login({ email: 'active@example.com', password: 'WrongPassword' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  test('logs out by deleting current session from user_sessions', async () => {
    const db = createMockDb();
    db.execute.mockResolvedValueOnce({ insertId: 0, affectedRows: 1 });
    const service = new AuthService(db as unknown as DbService);

    const res = await service.logout({
      id: 10,
      username: 'otaku',
      email: 'otaku@example.com',
      role: 'CUSTOMER',
      sessionId: 'sess-abc',
    });

    expect(res).toEqual({ success: true, message: 'Logged out' });
    expect(db.execute).toHaveBeenCalledWith(
      'DELETE FROM user_sessions WHERE session_id = ? AND user_id = ?',
      ['sess-abc', 10],
    );
  });
});
