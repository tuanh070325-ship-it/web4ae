import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { DbService } from '../../src/db/db.service.js';
import { InternalMatrixService } from '../../src/shipping/carriers/internal-matrix.service.js';
import type { ViettelPostService } from '../../src/shipping/carriers/viettelpost.service.js';
import { ShippingService } from '../../src/shipping/shipping.service.js';

function createMockDb() {
  return {
    one: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    execute: jest.fn<(...args: unknown[]) => Promise<{ insertId: number; affectedRows: number }>>(),
  };
}

describe('ShippingService (Unit)', () => {
  beforeEach(() => {
    process.env.USD_TO_VND_RATE = '25000';
    process.env.SHIPPING_FEATURE_VIETTELPOST = 'false';
    process.env.SHIPPING_SIGNING_KEY = 'unit-test-shipping-hmac-secret-key';
  });

  test('rejects invalid province/ward/payment method or empty items', async () => {
    const db = createMockDb();
    const service = new ShippingService(
      db as unknown as DbService,
      { calculateFee: jest.fn() } as unknown as ViettelPostService,
      new InternalMatrixService(),
    );

    await expect(
      service.calculateFee({
        receiver_province_code: 'abc',
        receiver_ward_code: '',
        payment_method: 'COD',
        items: [{ product_id: 1, quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.calculateFee({
        receiver_province_code: '79',
        receiver_ward_code: '25636',
        payment_method: 'COD',
        items: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  test('calculates fallback matrix fee, signs quote_token, and rejects tampered values', async () => {
    const db = createMockDb();
    db.query.mockResolvedValueOnce([
      {
        id: 10,
        weight_gram: 400,
        original_price: 12.5,
        price: 10.0,
        discount_price: null,
      },
    ]);

    const service = new ShippingService(
      db as unknown as DbService,
      { calculateFee: jest.fn() } as unknown as ViettelPostService,
      new InternalMatrixService(),
    );

    const quote = await service.calculateFee({
      receiver_province_code: '79',
      receiver_ward_code: '25636',
      payment_method: 'VIETQR',
      items: [{ product_id: 10, quantity: 2 }],
    });

    expect(quote.success).toBe(true);
    expect(quote.data.is_fallback).toBe(true);
    expect(quote.data.shipping_fee).toBeGreaterThan(0);
    expect(quote.data.quote_token).toContain('.');

    // Verify exact quote passes
    const verified = service.verifyQuoteToken(
      quote.data.quote_token,
      '79',
      null,
      '25636',
      800,
      20,
      'VIETQR',
    );
    expect(verified.shipping_fee).toBe(quote.data.shipping_fee);

    // Tampered province fails
    expect(() =>
      service.verifyQuoteToken(quote.data.quote_token, '01', null, '25636', 800, 20, 'VIETQR'),
    ).toThrow(BadRequestException);

    // Tampered HMAC signature fails
    const tampered = `${quote.data.quote_token.slice(0, -6)}000000`;
    expect(() =>
      service.verifyQuoteToken(tampered, '79', null, '25636', 800, 20, 'VIETQR'),
    ).toThrow(BadRequestException);
  });

  test('falls back to InternalMatrixService via CircuitBreaker when ViettelPost fails', async () => {
    process.env.SHIPPING_FEATURE_VIETTELPOST = 'true';
    process.env.VIETTELPOST_MAPPING_VERIFIED = 'true';
    process.env.VIETTELPOST_TOKEN = 'real-looking-token';

    const db = createMockDb();
    db.query.mockResolvedValueOnce([
      { id: 1, weight_gram: 350, original_price: 8, price: 8, discount_price: null },
    ]);
    const failingCarrier = {
      calculateFee: jest.fn<() => Promise<never>>().mockRejectedValue(new Error('ViettelPost timeout')),
    };

    const service = new ShippingService(
      db as unknown as DbService,
      failingCarrier as unknown as ViettelPostService,
      new InternalMatrixService(),
    );

    const quote = await service.calculateFee({
      receiver_province_code: '01',
      receiver_ward_code: '00004',
      payment_method: 'COD',
      items: [{ product_id: 1, quantity: 1 }],
    });

    expect(failingCarrier.calculateFee).toHaveBeenCalledTimes(1);
    expect(quote.data.is_fallback).toBe(true);
    expect(quote.data.shipping_fee).toBeGreaterThan(0);
  });
});
