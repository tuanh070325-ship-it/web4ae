import { describe, expect, jest, test } from '@jest/globals';
import { ProductKnowledgeService } from '../../src/chatbot/product-knowledge.service.js';
import type { DbService } from '../../src/db/db.service.js';

function createMockDb() {
  return {
    one: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    execute: jest.fn<(...args: unknown[]) => Promise<{ insertId: number; affectedRows: number }>>(),
  };
}

describe('ProductKnowledgeService (Unit)', () => {
  test('syncs product JSON metadata into ai_product_knowledge with normalized search text and SHA-256 hash', async () => {
    const db = createMockDb();
    db.query.mockResolvedValueOnce([
      {
        id: 101,
        name: 'Jujutsu Kaisen Tập 1',
        slug: 'jujutsu-kaisen-tap-1',
        status: 'ACTIVE',
        description: 'Bộ manga hành động siêu nhiên nổi tiếng của Gege Akutami.',
        original_price: '12.00',
        discount_percent: '15',
        price: '10.20',
        discount_price: '10.20',
        shipping_final_fee: '0',
        stock_quantity: 25,
        sold_count: 120,
        average_rating: '4.85',
        review_count: 34,
        book_format: 'Paperback',
        age_rating: '16+',
        volume_number: 1,
        author_name: 'Gege Akutami',
        series_name: 'Jujutsu Kaisen',
        primary_category_name: 'Shonen',
        secondary_category_names: 'Action, Supernatural',
      },
    ]);
    db.execute.mockResolvedValue({ insertId: 1, affectedRows: 1 });

    const service = new ProductKnowledgeService(db as unknown as DbService);
    const syncedCount = await service.syncAllProducts();

    expect(syncedCount).toBe(1);
    const insertCall = db.execute.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO ai_product_knowledge'),
    ) as [string, unknown[]] | undefined;
    expect(insertCall).toBeDefined();

    const [, params] = insertCall!;
    expect(params[0]).toBe(101); // product_id
    expect(params[3]).toBe(1); // in_stock
    expect(params[4]).toBe(1); // on_sale
    expect(String(params[12])).toContain('Jujutsu Kaisen Tap 1'); // ASCII normalized search_text
    const parsedMeta = JSON.parse(String(params[13]));
    expect(parsedMeta).toMatchObject({
      id: 101,
      slug: 'jujutsu-kaisen-tap-1',
      url: '/product/jujutsu-kaisen-tap-1',
      categories: ['Shonen', 'Action', 'Supernatural'],
      inStock: true,
      price: 10.2,
    });
    expect(String(params[14])).toMatch(/^[a-f0-9]{64}$/); // content_hash
  });

  test('marks out-of-stock or inactive products with inStock = false', async () => {
    const db = createMockDb();
    db.query.mockResolvedValueOnce([
      {
        id: 202,
        name: 'Out Of Stock Manga',
        slug: 'out-of-stock',
        status: 'ACTIVE',
        description: null,
        original_price: '10.00',
        discount_percent: '0',
        price: '10.00',
        discount_price: null,
        shipping_final_fee: '2.00',
        stock_quantity: 0,
        sold_count: 5,
        average_rating: '4.0',
        review_count: 2,
        book_format: null,
        age_rating: null,
        volume_number: null,
        author_name: null,
        series_name: null,
        primary_category_name: 'Manga',
        secondary_category_names: null,
      },
    ]);
    db.execute.mockResolvedValue({ insertId: 2, affectedRows: 1 });

    const service = new ProductKnowledgeService(db as unknown as DbService);
    await service.syncAllProducts();

    const insertCall = db.execute.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO ai_product_knowledge'),
    ) as [string, unknown[]] | undefined;
    expect(insertCall).toBeDefined();

    const [, params] = insertCall!;
    expect(params[3]).toBe(0); // in_stock = 0
    const parsedMeta = JSON.parse(String(params[13]));
    expect(parsedMeta.inStock).toBe(false);
  });
});
