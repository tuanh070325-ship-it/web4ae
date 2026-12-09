import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { DbService } from '../../src/db/db.service.js';
import { PaymentsService } from '../../src/payments/payments.service.js';
import { calculateCrc16, VietQrService } from '../../src/payments/vietqr.service.js';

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

describe('PaymentsService & VietQrService (Unit)', () => {
  const secret = 'unit-sepay-secret-key';
  const accountNo = '09012345678';

  beforeEach(() => {
    process.env.PAYMENT_WEBHOOK_SECRET = secret;
    process.env.VIETQR_BANK_ID = 'MB';
    process.env.VIETQR_ACCOUNT_NO = accountNo;
    process.env.VIETQR_ACCOUNT_NAME = 'AKIBACORE STORE';
    process.env.USD_TO_VND_RATE = '25000';
  });

  test('computes standard CRC16-CCITT and valid EMVCo VietQR payload', () => {
    expect(calculateCrc16('123456789')).toBe('29B1');

    const vietQr = new VietQrService();
    const payload = vietQr.generateEmvCoPayload({
      bankBinOrCode: 'MB',
      accountNumber: accountNo,
      amount: 150000,
      memo: 'akb99',
    });

    expect(payload).toContain('0805AKB99');
    expect(payload).toContain('5303704');
    expect(payload.endsWith(calculateCrc16(payload.slice(0, -4)))).toBe(true);
  });

  test('validates SePay Apikey header with timing-safe comparison', () => {
    const db = createMockDb();
    const service = new PaymentsService(db as unknown as DbService, new VietQrService());

    expect(() => service.validateAuthHeader(`Apikey ${secret}`)).not.toThrow();
    expect(() => service.validateAuthHeader('Apikey short')).toThrow(UnauthorizedException);
    expect(() => service.validateAuthHeader('Bearer wrong-scheme')).toThrow(UnauthorizedException);
  });

  test('blocks unauthorized access (IDOR) to getPaymentInfo', async () => {
    const db = createMockDb();
    db.one.mockResolvedValueOnce({
      id: 15,
      user_id: 1,
      order_code: 'ORD-15',
      final_amount: 10,
      status: 'PENDING_PAYMENT',
      payment_status: 'UNPAID',
      payment_method: 'VIETQR',
      order_access_token: 'valid-secret-token',
      expires_at: null,
    });

    const service = new PaymentsService(db as unknown as DbService, new VietQrService());
    await expect(
      service.getPaymentInfo(
        15,
        { id: 999, role: 'CUSTOMER', username: 'other', email: 'other@example.com' },
        undefined,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('ignores outgoing transfers without touching DB', async () => {
    const db = createMockDb();
    const service = new PaymentsService(db as unknown as DbService, new VietQrService());

    const res = await service.processBankingWebhook(
      {
        id: 'TX-OUT-1',
        transferType: 'out',
        accountNumber: accountNo,
        transferAmount: 50000,
        content: 'Outward transfer',
      },
      `Apikey ${secret}`,
    );

    expect(res).toEqual({ success: true, message: 'Ignored outgoing transfer' });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  test('handles duplicate transaction code idempotently on ER_DUP_ENTRY', async () => {
    const db = createMockDb();
    db.tx.execute.mockRejectedValueOnce({ code: 'ER_DUP_ENTRY' });

    const service = new PaymentsService(db as unknown as DbService, new VietQrService());
    const res = await service.processBankingWebhook(
      {
        id: 'TX-DUP-1',
        transferType: 'in',
        accountNumber: accountNo,
        transferAmount: 150000,
        content: 'AKB15',
      },
      `Apikey ${secret}`,
    );

    expect(res).toEqual({ success: true, message: 'Already processed transaction' });
  });

  test('marks order PAID and PROCESSING on exact match VietQR webhook', async () => {
    const db = createMockDb();
    db.tx.execute.mockResolvedValue({ insertId: 501, affectedRows: 1 });
    db.tx.one
      .mockResolvedValueOnce({
        id: 15,
        user_id: 1,
        order_code: 'ORD-15',
        final_amount: 6, // 6 USD * 25000 = 150,000 VND
        status: 'PENDING_PAYMENT',
        payment_status: 'UNPAID',
        payment_method: 'VIETQR',
        order_access_token: 'tok',
        expires_at: new Date(Date.now() + 600_000),
      })
      .mockResolvedValueOnce({ total: 0 });

    const service = new PaymentsService(db as unknown as DbService, new VietQrService());
    const res = await service.processBankingWebhook(
      {
        id: 'TX-OK-1',
        transferType: 'in',
        accountNumber: accountNo,
        transferAmount: 150000,
        content: 'Thanh toan AKB15',
      },
      `Apikey ${secret}`,
    );

    expect(res).toEqual({ success: true, message: 'Order fully paid and processing' });
    expect(db.tx.execute).toHaveBeenCalledWith(
      'UPDATE orders SET payment_status = ?, status = ? WHERE id = ?',
      ['PAID', 'PROCESSING', 15],
    );
  });
});
