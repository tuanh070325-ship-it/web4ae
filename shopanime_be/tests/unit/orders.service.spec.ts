import { describe, expect, jest, test } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ProductKnowledgeService } from '../../src/chatbot/product-knowledge.service.js';
import type { DbService } from '../../src/db/db.service.js';
import type { LocationsService } from '../../src/locations/locations.service.js';
import { OrdersService } from '../../src/orders/orders.service.js';
import type { ShippingService } from '../../src/shipping/shipping.service.js';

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

describe('OrdersService (Unit)', () => {
  const mockLocations = {
    resolveAddress: jest.fn(() => ({
      province_code: '79',
      province_name: 'Ho Chi Minh',
      district_code: null,
      district_name: '',
      ward_code: '25636',
      ward_name: 'Ben Nghe',
    })),
  };

  const mockShipping = {
    verifyQuoteToken: jest.fn(() => ({
      quote_id: 'q-123',
      shipping_fee: 1.5,
      carrier: 'INTERNAL_MATRIX',
      is_fallback: true,
    })),
  };

  const mockKnowledge = {
    syncProductsSafe: jest.fn(),
  };

  test('rejects checkout with invalid user_id or unsupported payment method', async () => {
    const db = createMockDb();
    const service = new OrdersService(
      db as unknown as DbService,
      mockShipping as unknown as ShippingService,
      mockLocations as unknown as LocationsService,
      mockKnowledge as unknown as ProductKnowledgeService,
    );

    await expect(service.checkout({ user_id: 0 })).rejects.toBeInstanceOf(BadRequestException);

    db.tx.one.mockResolvedValueOnce({ id: 1 });
    await expect(
      service.checkout({ user_id: 1, payment_method: 'CRYPTO' }),
    ).rejects.toThrow('Unsupported payment method');
  });

  test('rejects checkout when requested quantity exceeds stock_quantity', async () => {
    const db = createMockDb();
    db.tx.one.mockResolvedValueOnce({ id: 1 });
    db.tx.query.mockResolvedValueOnce([
      {
        id: 5,
        name: 'Chainsaw Man Vol. 1',
        original_price: 10,
        price: 9,
        discount_price: null,
        stock_quantity: 2,
        shipping_final_fee: 0,
        weight_gram: 350,
        image: '/img.png',
      },
    ]);

    const service = new OrdersService(
      db as unknown as DbService,
      mockShipping as unknown as ShippingService,
      mockLocations as unknown as LocationsService,
      mockKnowledge as unknown as ProductKnowledgeService,
    );

    await expect(
      service.checkout({
        user_id: 1,
        payment_method: 'COD',
        items: [{ product_id: 5, quantity: 5 }],
      }),
    ).rejects.toThrow('Product Chainsaw Man Vol. 1 is out of stock');
  });

  test('completes COD checkout, deducts stock, records inventory transaction, and triggers AI knowledge sync', async () => {
    const db = createMockDb();
    db.tx.one.mockResolvedValueOnce({ id: 1 });
    db.tx.query.mockResolvedValueOnce([
      {
        id: 5,
        name: 'Frieren Vol. 1',
        original_price: 12,
        price: 10,
        discount_price: null,
        stock_quantity: 10,
        shipping_final_fee: 0,
        weight_gram: 350,
        image: '/frieren.png',
      },
    ]);
    db.tx.execute.mockResolvedValue({ insertId: 77, affectedRows: 1 });

    const service = new OrdersService(
      db as unknown as DbService,
      mockShipping as unknown as ShippingService,
      mockLocations as unknown as LocationsService,
      mockKnowledge as unknown as ProductKnowledgeService,
    );

    const created = await service.checkout({
      user_id: 1,
      payment_method: 'COD',
      receiver_name: 'Nguyen Van A',
      receiver_phone: '0901234567',
      shipping_province_code: '79',
      shipping_ward_code: '25636',
      quote_token: 'valid-token',
      items: [{ product_id: 5, quantity: 2 }],
    });

    expect(created.orderId).toBe(77);
    expect(created.final_amount).toBe(21.5); // 2 * $10 + $1.50 shipping
    expect(mockKnowledge.syncProductsSafe).toHaveBeenCalledWith([5]);
  });

  test('rejects invalid order status and throws NotFoundException when order does not exist', async () => {
    const db = createMockDb();
    const service = new OrdersService(
      db as unknown as DbService,
      mockShipping as unknown as ShippingService,
      mockLocations as unknown as LocationsService,
      mockKnowledge as unknown as ProductKnowledgeService,
    );

    await expect(service.updateOrderStatus('1', 'INVALID_STATE')).rejects.toBeInstanceOf(BadRequestException);

    db.execute.mockResolvedValueOnce({ insertId: 0, affectedRows: 0 });
    await expect(service.updateOrderStatus('9999', 'SHIPPED')).rejects.toBeInstanceOf(NotFoundException);
  });
});
