import { describe, expect, jest, test } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { EmailWebhookService } from '../../src/auth/email-webhook.service.js';
import { PasswordResetService } from '../../src/auth/password-reset.service.js';
import type { DbService } from '../../src/db/db.service.js';

function createMockDb() {
  const tx = {
    one: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    execute: jest.fn<(...args: unknown[]) => Promise<{ insertId: number; affectedRows: number }>>(),
  };
  return {
    tx,
    one: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    execute: jest.fn<(...args: unknown[]) => Promise<{ insertId: number; affectedRows: number }>>(),
    transaction: jest.fn(async (cb: (executor: typeof tx) => Promise<unknown>) => cb(tx)),
  };
}

function createMockEmailWebhook() {
  return {
    getFrontendOrigin: jest.fn(() => 'http://localhost:3003'),
    sendPasswordResetEmail: jest.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
  };
}

describe('PasswordResetService (Unit)', () => {
  test('rejects malformed email address', async () => {
    const service = new PasswordResetService(
      createMockDb() as unknown as DbService,
      createMockEmailWebhook() as unknown as EmailWebhookService,
    );

    await expect(service.requestPasswordReset('not-an-email')).rejects.toBeInstanceOf(BadRequestException);
  });

  test('returns neutral anti-enumeration payload when email does not exist', async () => {
    const db = createMockDb();
    const webhook = createMockEmailWebhook();
    db.one.mockResolvedValueOnce(null);

    const service = new PasswordResetService(
      db as unknown as DbService,
      webhook as unknown as EmailWebhookService,
    );
    const res = await service.requestPasswordReset('unknown@example.com');

    expect(res.rid).toMatch(/^[a-f0-9]{48}$/);
    expect(res.client_session_token).toMatch(/^[a-f0-9]{64}$/);
    expect(res.cooldown_seconds).toBe(30);
    expect(webhook.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  test('enforces progressive anti-spam cooldown (30s -> 60s -> 120s -> 180s)', async () => {
    const db = createMockDb();
    const webhook = createMockEmailWebhook();
    const activeUser = {
      id: 7,
      username: 'reader7',
      email: 'reader7@example.com',
      full_name: 'Reader 7',
      status: 'ACTIVE',
    };

    const service = new PasswordResetService(
      db as unknown as DbService,
      webhook as unknown as EmailWebhookService,
    );

    // Attempt 1 within 30s -> wait 20s
    db.one
      .mockResolvedValueOnce(activeUser)
      .mockResolvedValueOnce({ recent_count: 1, elapsed_seconds: 10 });

    await expect(service.requestPasswordReset('reader7@example.com')).rejects.toThrow(
      'Please wait 20 seconds before requesting a new code.',
    );

    // Attempt 3 within 120s -> wait 45s
    db.one
      .mockResolvedValueOnce(activeUser)
      .mockResolvedValueOnce({ recent_count: 3, elapsed_seconds: 75 });

    await expect(service.requestPasswordReset('reader7@example.com')).rejects.toThrow(
      'Please wait 45 seconds before requesting a new code.',
    );
    expect(webhook.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  test('dispatches Google email webhook for active user outside cooldown', async () => {
    const db = createMockDb();
    const webhook = createMockEmailWebhook();
    db.one
      .mockResolvedValueOnce({
        id: 8,
        username: 'reader8',
        email: 'reader8@example.com',
        full_name: 'Reader Eight',
        status: 'ACTIVE',
      })
      .mockResolvedValueOnce({ recent_count: 0, elapsed_seconds: null });
    db.tx.execute
      .mockResolvedValueOnce({ insertId: 0, affectedRows: 0 })
      .mockResolvedValueOnce({ insertId: 99, affectedRows: 1 });

    const service = new PasswordResetService(
      db as unknown as DbService,
      webhook as unknown as EmailWebhookService,
    );
    const res = await service.requestPasswordReset('reader8@example.com', { ip: '127.0.0.1' });

    expect(res.rid).toBeTruthy();
    expect(res.cooldown_seconds).toBe(30);
    expect(webhook.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
  });

  test('rejects verifyResetCode when OTP format is invalid', async () => {
    const service = new PasswordResetService(
      createMockDb() as unknown as DbService,
      createMockEmailWebhook() as unknown as EmailWebhookService,
    );

    await expect(
      service.verifyResetCode({ rid: 'abc', client_session_token: 'tok', code: '12ab' }),
    ).rejects.toThrow('Verification code must be exactly 6 digits.');
  });
});
