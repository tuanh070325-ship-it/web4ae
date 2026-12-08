import mysql from 'mysql2/promise';
import { calculateCrc16, VietQrService } from '../../src/payments/vietqr.service.js';
import { PaymentsService } from '../../src/payments/payments.service.js';
import { OrdersCleanupService } from '../../src/orders/orders-cleanup.service.js';
import { UnauthorizedException, ForbiddenException, BadRequestException } from '@nestjs/common';

describe('Payment & Webhook E2E Test Suite', () => {
  let pool: mysql.Pool;
  let dbService: any;
  let vietQrService: VietQrService;
  let paymentsService: PaymentsService;
  let cleanupService: OrdersCleanupService;
  let validUserId: number = 1;

  const testSecret = 'test-sepay-webhook-secret-key-12345';
  const testAccount = '09012345678';

  const uid = () => `${Date.now()}-${Math.floor(Math.random() * 100000)}`;

  beforeAll(async () => {
    process.env.PAYMENT_WEBHOOK_SECRET = testSecret;
    process.env.VIETQR_BANK_ID = 'MB';
    process.env.VIETQR_ACCOUNT_NO = testAccount;
    process.env.VIETQR_ACCOUNT_NAME = 'AKIBACORE STORE';

    pool = mysql.createPool({
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'shopanime',
      waitForConnections: true,
      connectionLimit: 5,
    });

    const [uRows]: any = await pool.query('SELECT id FROM users LIMIT 1');
    if (uRows && uRows[0]) {
      validUserId = uRows[0].id;
    }

    dbService = {
      execute: async (sql: string, params: any[] = []) => {
        const [result] = await pool.execute(sql, params);
        return result;
      },
      query: async (sql: string, params: any[] = []) => {
        const [rows] = await pool.query(sql, params);
        return rows as any[];
      },
      one: async (sql: string, params: any[] = []) => {
        const [rows] = await pool.query(sql, params);
        return (rows as any[])[0] ?? null;
      },
      transaction: async (cb: (tx: any) => Promise<any>) => {
        const conn = await pool.getConnection();
        await conn.beginTransaction();
        const tx = {
          execute: async (sql: string, params: any[] = []) => {
            const [result] = await conn.execute(sql, params);
            return result;
          },
          query: async (sql: string, params: any[] = []) => {
            const [rows] = await conn.query(sql, params);
            return rows as any[];
          },
          one: async (sql: string, params: any[] = []) => {
            const [rows] = await conn.query(sql, params);
            return (rows as any[])[0] ?? null;
          },
        };
        try {
          const res = await cb(tx);
          await conn.commit();
          return res;
        } catch (err) {
          await conn.rollback();
          throw err;
        } finally {
          conn.release();
        }
      },
    };

    vietQrService = new VietQrService();
    paymentsService = new PaymentsService(dbService, vietQrService);
    cleanupService = new OrdersCleanupService(dbService);
  });

  afterAll(async () => {
    await pool.end();
  });

  // 1. Unit Test: CRC16-CCITT standard test vector
  test('1. CRC16-CCITT algorithm validates against standard test vector', () => {
    const testVector = '123456789';
    const crc = calculateCrc16(testVector);
    expect(crc).toBe('29B1');
  });

  // 2. Unit Test: EMVCo Tag 62 Sub-tag 08 format
  test('2. generateEmvCoPayload includes Sub-tag 08 inside Tag 62', () => {
    const payload = vietQrService.generateEmvCoPayload({
      bankBinOrCode: 'MB',
      accountNumber: '09012345678',
      amount: 150000,
      memo: 'akb10234',
    });

    expect(payload).toContain('0808AKB10234');
    expect(payload).toContain('5303704'); // VND
    expect(payload).toContain('5406150000'); // Amount 150000
    expect(payload.endsWith(calculateCrc16(payload.slice(0, -4)))).toBe(true);
  });

  // 3. E2E: Standard exact match payment
  test('3. Exact match payment marks order PAID and PROCESSING', async () => {
    const code = `ORD-T-${uid()}`;
    const [res]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token)
      VALUES (?, ?, 150000, 'PENDING_PAYMENT', 'UNPAID', 'VIETQR', 'token-001')
    `, [validUserId, code]);
    const orderId = res.insertId;

    const result = await paymentsService.processBankingWebhook(
      {
        id: `TX-MATCH-${uid()}`,
        transferType: 'in',
        accountNumber: testAccount,
        transferAmount: 150000,
        content: `Thanh toan don hang AKB${orderId}`,
      },
      `Apikey ${testSecret}`,
    );

    expect(result.success).toBe(true);

    const [rows]: any = await pool.query('SELECT status, payment_status FROM orders WHERE id = ?', [orderId]);
    expect(rows[0].status).toBe('PROCESSING');
    expect(rows[0].payment_status).toBe('PAID');

    const [txRows]: any = await pool.query('SELECT status, order_paid_total FROM payment_transactions WHERE order_id = ?', [orderId]);
    expect(txRows[0].status).toBe('MATCHED');
    expect(Number(txRows[0].order_paid_total)).toBe(150000);
  });

  // 4. E2E: Underpaid part 1 extends expires_at & part 2 completes
  test('4. Underpaid transfer records UNDERPAID, PARTIALLY_PAID, and extends expires_at', async () => {
    const code = `ORD-T-${uid()}`;
    const [res]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at)
      VALUES (?, ?, 200000, 'PENDING_PAYMENT', 'UNPAID', 'VIETQR', 'token-002', DATE_ADD(NOW(), INTERVAL 5 MINUTE))
    `, [validUserId, code]);
    const orderId = res.insertId;

    await paymentsService.processBankingWebhook(
      {
        id: `TX-PART1-${uid()}`,
        transferType: 'in',
        accountNumber: testAccount,
        transferAmount: 100000,
        content: `AKB${orderId} chuyen tien dot 1`,
      },
      `Apikey ${testSecret}`,
    );

    const [rows]: any = await pool.query('SELECT status, payment_status, expires_at FROM orders WHERE id = ?', [orderId]);
    expect(rows[0].status).toBe('PENDING_PAYMENT');
    expect(rows[0].payment_status).toBe('PARTIALLY_PAID');
    const expiresAt = new Date(rows[0].expires_at).getTime();
    expect(expiresAt).toBeGreaterThan(Date.now() + 10 * 60 * 1000);

    // Cumulative transfer part 2 completes the order
    await paymentsService.processBankingWebhook(
      {
        id: `TX-PART2-${uid()}`,
        transferType: 'in',
        accountNumber: testAccount,
        transferAmount: 100000,
        content: `AKB${orderId} chuyen tien dot 2`,
      },
      `Apikey ${testSecret}`,
    );

    const [finalRows]: any = await pool.query('SELECT status, payment_status FROM orders WHERE id = ?', [orderId]);
    expect(finalRows[0].status).toBe('PROCESSING');
    expect(finalRows[0].payment_status).toBe('PAID');

    const [txRows]: any = await pool.query('SELECT status, order_paid_total FROM payment_transactions WHERE order_id = ? ORDER BY id ASC', [orderId]);
    expect(txRows.length).toBe(2);
    expect(txRows[0].status).toBe('UNDERPAID');
    expect(txRows[1].status).toBe('MATCHED');
    expect(Number(txRows[1].order_paid_total)).toBe(200000);
  });

  // 5. E2E: Already SHIPPED order receiving transfer does not get reverted to PROCESSING
  test('5. Already SHIPPED order receiving duplicate transfer records DUPLICATE_PAYMENT without changing status', async () => {
    const code = `ORD-T-${uid()}`;
    const txId = `TX-DUP-${uid()}`;
    const [res]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token)
      VALUES (?, ?, 150000, 'SHIPPED', 'PAID', 'VIETQR', 'token-003')
    `, [validUserId, code]);
    const orderId = res.insertId;

    await paymentsService.processBankingWebhook(
      {
        id: txId,
        transferType: 'in',
        accountNumber: testAccount,
        transferAmount: 150000,
        content: `AKB${orderId} chuyen trung`,
      },
      `Apikey ${testSecret}`,
    );

    const [rows]: any = await pool.query('SELECT status FROM orders WHERE id = ?', [orderId]);
    expect(rows[0].status).toBe('SHIPPED'); // MUST NOT BE REVERTED!

    const [txRows]: any = await pool.query('SELECT status FROM payment_transactions WHERE transaction_code = ?', [txId]);
    expect(txRows[0].status).toBe('DUPLICATE_PAYMENT');
  });

  // 6. E2E: Outgoing transfers ignored
  test('6. Outgoing transfer is ignored without recording order transaction', async () => {
    const result = await paymentsService.processBankingWebhook(
      {
        id: `TX-OUT-${uid()}`,
        transferType: 'out',
        accountNumber: testAccount,
        transferAmount: 50000,
        content: 'Chuyen khoan di',
      },
      `Apikey ${testSecret}`,
    );

    expect(result.message).toContain('Ignored outgoing transfer');
  });

  // 7. E2E: Duplicate concurrent webhooks return 200 idempotent
  test('7. Duplicate webhook with same transaction code returns 200 idempotent', async () => {
    const code = `ORD-T-${uid()}`;
    const [res]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token)
      VALUES (?, ?, 150000, 'PENDING_PAYMENT', 'UNPAID', 'VIETQR', 'token-004')
    `, [validUserId, code]);
    const orderId = res.insertId;

    const payload = {
      id: `TX-CONCURRENT-${uid()}`,
      transferType: 'in',
      accountNumber: testAccount,
      transferAmount: 150000,
      content: `AKB${orderId}`,
    };

    // First call
    const res1 = await paymentsService.processBankingWebhook(payload, `Apikey ${testSecret}`);
    expect(res1.success).toBe(true);

    // Second call with identical transaction code
    const res2 = await paymentsService.processBankingWebhook(payload, `Apikey ${testSecret}`);
    expect(res2.success).toBe(true);
    expect(res2.message).toContain('Already processed');
  });

  // 8. Unit Test: Wrong-length token returns 401 without throwing buffer length error
  test('8. Wrong-length API key returns 401 without crashing timingSafeEqual', () => {
    expect(() => {
      paymentsService.validateAuthHeader('Apikey short');
    }).toThrow(UnauthorizedException);

    expect(() => {
      paymentsService.validateAuthHeader('Apikey a-very-very-very-long-string-that-has-completely-different-length-than-expected-secret');
    }).toThrow(UnauthorizedException);
  });

  // 9. E2E: Orphan memo records ORPHAN_PAYMENT with null order_id
  test('9. Orphan memo records ORPHAN_PAYMENT with order_id = null', async () => {
    const txCode = `TX-ORPHAN-${uid()}`;
    const result = await paymentsService.processBankingWebhook(
      {
        id: txCode,
        transferType: 'in',
        accountNumber: testAccount,
        transferAmount: 50000,
        content: 'Khong co ma don hang nao ca',
      },
      `Apikey ${testSecret}`,
    );

    expect(result.message).toContain('Orphan payment recorded');
    const [txRows]: any = await pool.query('SELECT status, order_id FROM payment_transactions WHERE transaction_code = ?', [txCode]);
    expect(txRows[0].status).toBe('ORPHAN_PAYMENT');
    expect(txRows[0].order_id).toBeNull();
  });

  // 10. E2E: Expiry cron skips PARTIALLY_PAID orders
  test('10. Expiry cleanup cancels expired UNPAID orders and skips PARTIALLY_PAID orders', async () => {
    const code1 = `ORD-EXP1-${uid()}`;
    const code2 = `ORD-EXP2-${uid()}`;

    // 1. Expired UNPAID order
    const [res1]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at)
      VALUES (?, ?, 100000, 'PENDING_PAYMENT', 'UNPAID', 'VIETQR', 'token-exp1', DATE_SUB(NOW(), INTERVAL 5 MINUTE))
    `, [validUserId, code1]);
    const expiredUnpaidId = res1.insertId;

    // 2. Expired PARTIALLY_PAID order (MUST NOT BE AUTO-CANCELLED)
    const [res2]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at)
      VALUES (?, ?, 100000, 'PENDING_PAYMENT', 'PARTIALLY_PAID', 'VIETQR', 'token-part2', DATE_SUB(NOW(), INTERVAL 5 MINUTE))
    `, [validUserId, code2]);
    const expiredPartialId = res2.insertId;

    await cleanupService.cancelExpiredUnpaidOrders();

    const [unpaidRow]: any = await pool.query('SELECT status FROM orders WHERE id = ?', [expiredUnpaidId]);
    expect(unpaidRow[0].status).toBe('CANCELLED');

    const [partialRow]: any = await pool.query('SELECT status FROM orders WHERE id = ?', [expiredPartialId]);
    expect(partialRow[0].status).toBe('PENDING_PAYMENT'); // KEPT ALIVE FOR MANUAL REVIEW
  });

  // 11. E2E: IDOR protection
  test('11. getPaymentInfo throws ForbiddenException if user does not own order and no valid token provided', async () => {
    const code = `ORD-IDOR-${uid()}`;
    const [res]: any = await pool.execute(`
      INSERT INTO orders (user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token)
      VALUES (?, ?, 100000, 'PENDING_PAYMENT', 'UNPAID', 'VIETQR', 'secret-access-token-xyz')
    `, [validUserId, code]);
    const orderId = res.insertId;

    // Different customer user, no token -> must throw Forbidden
    await expect(
      paymentsService.getPaymentInfo(orderId, { id: validUserId + 9999, role: 'CUSTOMER', username: 'stranger', email: 'stranger@example.com' }, undefined)
    ).rejects.toThrow(ForbiddenException);

    // Wrong token -> must throw Forbidden
    await expect(
      paymentsService.getPaymentInfo(orderId, null, 'wrong-token')
    ).rejects.toThrow(ForbiddenException);

    // Correct token allows guest access
    const info = await paymentsService.getPaymentInfo(orderId, null, 'secret-access-token-xyz');
    expect(info.order_id).toBe(orderId);
  });

  // 12. E2E: Shipping quote signing, verification and tampering protection
  test('12. Shipping quote token signs, verifies with timingSafeEqual and rejects tampering', async () => {
    const { ShippingService } = await import('../../src/shipping/shipping.service.js');
    const { ViettelPostService } = await import('../../src/shipping/carriers/viettelpost.service.js');
    const { InternalMatrixService } = await import('../../src/shipping/carriers/internal-matrix.service.js');

    const shipService = new ShippingService(dbService, new ViettelPostService(), new InternalMatrixService());
    const [productRows]: any = await pool.query(
      'SELECT weight_gram, price FROM products WHERE id = ?',
      [4],
    );
    const expectedWeight = Math.max(100, Number(productRows[0].weight_gram || 350) * 2);
    const expectedOrderValue = Math.round(Number(productRows[0].price)) * 2;
    const receiverWard = '760001';

    const result = await shipService.calculateFee({
      receiver_province_code: '79',
      receiver_district_code: '760',
      receiver_ward_code: receiverWard,
      payment_method: 'VIETQR',
      items: [{ product_id: 4, quantity: 2 }],
    });

    expect(result.success).toBe(true);
    expect(result.data.shipping_fee).toBeGreaterThan(0);
    expect(result.data.quote_token).toContain('.');

    // 1. Valid quote verifies successfully
    const verified = shipService.verifyQuoteToken(
      result.data.quote_token,
      '79',
      '760',
      receiverWard,
      expectedWeight,
      expectedOrderValue,
      'VIETQR',
    );
    expect(verified.shipping_fee).toBe(result.data.shipping_fee);

    // 2. Tampered destination province -> must reject with BadRequestException
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '01', '760', receiverWard, expectedWeight, expectedOrderValue, 'VIETQR',
      );
    }).toThrow(BadRequestException);

    // 3. Missing district, changed ward, weight, cart value, or payment method must reject.
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '79', null, receiverWard, expectedWeight, expectedOrderValue, 'VIETQR',
      );
    }).toThrow(BadRequestException);
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '79', '760', '760002', expectedWeight, expectedOrderValue, 'VIETQR',
      );
    }).toThrow(BadRequestException);
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '79', '760', receiverWard, expectedWeight + 1, expectedOrderValue, 'VIETQR',
      );
    }).toThrow(BadRequestException);
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '79', '760', receiverWard, expectedWeight, expectedOrderValue + 1, 'VIETQR',
      );
    }).toThrow(BadRequestException);
    expect(() => {
      shipService.verifyQuoteToken(
        result.data.quote_token, '79', '760', receiverWard, expectedWeight, expectedOrderValue, 'COD',
      );
    }).toThrow(BadRequestException);

    // 4. Tampered HMAC signature -> must reject with BadRequestException
    const tamperedToken = result.data.quote_token.slice(0, -5) + 'abcde';
    expect(() => {
      shipService.verifyQuoteToken(
        tamperedToken, '79', '760', receiverWard, expectedWeight, expectedOrderValue, 'VIETQR',
      );
    }).toThrow(BadRequestException);
  });
});