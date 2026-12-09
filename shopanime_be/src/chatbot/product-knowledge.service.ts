import crypto from 'crypto';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { DbService } from '../db/db.service.js';

export interface ProductKnowledgeMetadata {
  id: number;
  name: string;
  slug: string | null;
  url: string;
  author: string | null;
  categories: string[];
  series: string | null;
  volume: number | null;
  price: number;
  originalPrice: number;
  discountPercent: number;
  shippingFinalFee: number;
  stock: number;
  inStock: boolean;
  rating: number;
  reviewCount: number;
  soldCount: number;
  format: string | null;
  ageRating: string | null;
  summary: string | null;
}

export interface ProductKnowledgeSearchParams {
  query?: string;
  category?: string;
  author?: string;
  minPrice?: number;
  maxPrice?: number;
  onSaleOnly?: boolean;
  inStockOnly?: boolean;
  sortBy?: 'relevance' | 'bestseller' | 'rating' | 'price_asc' | 'price_desc' | 'discount';
  limit?: number;
}

interface RawProductKnowledgeRow extends RowDataPacket {
  id: number;
  name: string;
  slug: string | null;
  status: string;
  description: string | null;
  original_price: number | string | null;
  discount_percent: number | string | null;
  price: number | string;
  discount_price: number | string | null;
  shipping_final_fee: number | string | null;
  stock_quantity: number;
  sold_count: number;
  average_rating: number | string | null;
  review_count: number;
  book_format: string | null;
  age_rating: string | null;
  volume_number: number | null;
  author_name: string | null;
  series_name: string | null;
  primary_category_name: string | null;
  secondary_category_names: string | null;
}

interface KnowledgeMetadataRow extends RowDataPacket {
  product_id: number;
  metadata: string | ProductKnowledgeMetadata;
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stripVietnameseAccents(value: string): string {
  return value
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function summarizeText(value: string | null, maxLength = 200): string | null {
  if (!value) {
    return null;
  }
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return null;
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  const sliced = normalized.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

function parseMetadata(raw: string | ProductKnowledgeMetadata): ProductKnowledgeMetadata | null {
  if (!raw) {
    return null;
  }
  if (typeof raw === 'object') {
    return raw;
  }
  try {
    return JSON.parse(raw) as ProductKnowledgeMetadata;
  } catch {
    return null;
  }
}

function buildSearchText(meta: ProductKnowledgeMetadata): string {
  const parts = [
    meta.name,
    meta.author || '',
    meta.series || '',
    meta.categories.join(' '),
    meta.format || '',
    meta.ageRating || '',
    meta.summary || '',
    meta.discountPercent > 0 ? 'giam gia sale khuyen mai uu dai' : '',
    meta.inStock ? 'con hang san hang' : 'het hang',
    meta.shippingFinalFee === 0 ? 'freeship mien phi van chuyen' : '',
  ]
    .map((part) => part.trim())
    .filter(Boolean);

  const combined = parts.join(' | ');
  const ascii = stripVietnameseAccents(combined);
  return `${combined}\n${ascii}`.slice(0, 4000);
}

@Injectable()
export class ProductKnowledgeService implements OnModuleInit {
  private readonly logger = new Logger(ProductKnowledgeService.name);

  constructor(@Inject(DbService) private readonly db: DbService) {}

  async onModuleInit() {
    try {
      const counts = await this.db.one<RowDataPacket & { product_total: number; knowledge_total: number }>(`
        SELECT
          (SELECT COUNT(*) FROM products) AS product_total,
          (SELECT COUNT(*) FROM ai_product_knowledge) AS knowledge_total
      `);
      if ((counts?.product_total || 0) > 0 && (counts?.knowledge_total || 0) === 0) {
        const synced = await this.syncAllProducts();
        this.logger.log(`Auto-bootstrapped ai_product_knowledge with ${synced} products.`);
      }
    } catch (error) {
      this.logger.warn(
        `Skipped initial ai_product_knowledge bootstrap: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async fetchRawProducts(productIds?: number[]): Promise<RawProductKnowledgeRow[]> {
    const hasFilter = Array.isArray(productIds) && productIds.length > 0;
    const whereClause = hasFilter
      ? `WHERE p.id IN (${productIds.map(() => '?').join(', ')})`
      : '';

    return this.db.query<RawProductKnowledgeRow>(
      `
        SELECT
          p.id,
          p.name,
          p.slug,
          p.status,
          p.description,
          p.original_price,
          p.discount_percent,
          p.price,
          p.discount_price,
          p.shipping_final_fee,
          p.stock_quantity,
          p.sold_count,
          p.average_rating,
          p.review_count,
          p.book_format,
          p.age_rating,
          p.volume_number,
          a.name AS author_name,
          s.name AS series_name,
          c.name AS primary_category_name,
          GROUP_CONCAT(DISTINCT sc.name ORDER BY sc.name SEPARATOR ', ') AS secondary_category_names
        FROM products p
        LEFT JOIN authors a ON a.id = p.author_id
        LEFT JOIN book_series s ON s.id = p.series_id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN product_categories pc ON pc.product_id = p.id
        LEFT JOIN categories sc ON sc.id = pc.category_id
        ${whereClause}
        GROUP BY p.id
      `,
      hasFilter ? productIds : [],
    );
  }

  private buildRecord(row: RawProductKnowledgeRow) {
    const categoriesSet = new Set<string>();
    if (row.primary_category_name?.trim()) {
      categoriesSet.add(row.primary_category_name.trim());
    }
    if (row.secondary_category_names) {
      for (const name of row.secondary_category_names.split(',')) {
        const trimmed = name.trim();
        if (trimmed) {
          categoriesSet.add(trimmed);
        }
      }
    }
    const categories = [...categoriesSet];

    const effectivePrice = toNumber(row.discount_price ?? row.price, toNumber(row.price, 0));
    const originalPrice = toNumber(row.original_price, effectivePrice);
    const discountPercent = toNumber(row.discount_percent, 0);
    const shippingFinalFee = toNumber(row.shipping_final_fee, 0);
    const stock = Math.max(0, Math.floor(toNumber(row.stock_quantity, 0)));
    const rating = Math.round(toNumber(row.average_rating, 0) * 100) / 100;
    const soldCount = Math.max(0, Math.floor(toNumber(row.sold_count, 0)));
    const reviewCount = Math.max(0, Math.floor(toNumber(row.review_count, 0)));

    const metadata: ProductKnowledgeMetadata = {
      id: Number(row.id),
      name: row.name,
      slug: row.slug || null,
      url: row.slug ? `/product/${row.slug}` : `/product/${row.id}`,
      author: row.author_name || null,
      categories,
      series: row.series_name || null,
      volume: row.volume_number ?? null,
      price: effectivePrice,
      originalPrice,
      discountPercent,
      shippingFinalFee,
      stock,
      inStock: stock > 0 && row.status === 'ACTIVE',
      rating,
      reviewCount,
      soldCount,
      format: row.book_format || null,
      ageRating: row.age_rating || null,
      summary: summarizeText(row.description, 200),
    };

    const searchText = buildSearchText(metadata);
    const metadataJson = JSON.stringify(metadata);
    const contentHash = crypto
      .createHash('sha256')
      .update(`${row.status}|${metadataJson}|${searchText}`)
      .digest('hex');

    return {
      productId: metadata.id,
      slug: metadata.slug,
      status: row.status || 'ACTIVE',
      inStock: metadata.inStock ? 1 : 0,
      onSale: discountPercent > 0 ? 1 : 0,
      effectivePrice,
      discountPercent,
      averageRating: rating,
      soldCount,
      categoryNames: categories.join(', ').slice(0, 500) || null,
      authorName: metadata.author,
      seriesName: metadata.series,
      searchText,
      metadataJson,
      contentHash,
    };
  }

  private async upsertRecords(rows: RawProductKnowledgeRow[]): Promise<number> {
    let count = 0;
    for (const row of rows) {
      const record = this.buildRecord(row);
      await this.db.execute(
        `
          INSERT INTO ai_product_knowledge (
            product_id, slug, status, in_stock, on_sale, effective_price, discount_percent,
            average_rating, sold_count, category_names, author_name, series_name,
            search_text, metadata, content_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            slug = VALUES(slug),
            status = VALUES(status),
            in_stock = VALUES(in_stock),
            on_sale = VALUES(on_sale),
            effective_price = VALUES(effective_price),
            discount_percent = VALUES(discount_percent),
            average_rating = VALUES(average_rating),
            sold_count = VALUES(sold_count),
            category_names = VALUES(category_names),
            author_name = VALUES(author_name),
            series_name = VALUES(series_name),
            search_text = VALUES(search_text),
            metadata = VALUES(metadata),
            content_hash = VALUES(content_hash),
            embedding_json = IF(content_hash = VALUES(content_hash), embedding_json, NULL),
            synced_at = CURRENT_TIMESTAMP
        `,
        [
          record.productId,
          record.slug,
          record.status,
          record.inStock,
          record.onSale,
          record.effectivePrice,
          record.discountPercent,
          record.averageRating,
          record.soldCount,
          record.categoryNames,
          record.authorName,
          record.seriesName,
          record.searchText,
          record.metadataJson,
          record.contentHash,
        ],
      );
      count += 1;
    }
    return count;
  }

  async syncProductById(productId: number): Promise<void> {
    if (!Number.isInteger(productId) || productId <= 0) {
      return;
    }
    const rows = await this.fetchRawProducts([productId]);
    if (rows.length === 0) {
      await this.db.execute('DELETE FROM ai_product_knowledge WHERE product_id = ?', [productId]);
      return;
    }
    await this.upsertRecords(rows);
  }

  async syncProductsByIds(productIds: number[]): Promise<void> {
    const uniqueIds = [...new Set(productIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (uniqueIds.length === 0) {
      return;
    }
    const rows = await this.fetchRawProducts(uniqueIds);
    await this.upsertRecords(rows);
  }

  async syncProductsByCategoryId(categoryId: number): Promise<void> {
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      return;
    }
    const rows = await this.db.query<RowDataPacket & { id: number }>(
      `
        SELECT DISTINCT p.id
        FROM products p
        LEFT JOIN product_categories pc ON pc.product_id = p.id
        WHERE p.category_id = ? OR pc.category_id = ?
      `,
      [categoryId, categoryId],
    );
    await this.syncProductsByIds(rows.map((row) => Number(row.id)));
  }

  async syncProductsByAuthorId(authorId: number): Promise<void> {
    if (!Number.isInteger(authorId) || authorId <= 0) {
      return;
    }
    const rows = await this.db.query<RowDataPacket & { id: number }>(
      'SELECT id FROM products WHERE author_id = ?',
      [authorId],
    );
    await this.syncProductsByIds(rows.map((row) => Number(row.id)));
  }

  async syncAllProducts(): Promise<number> {
    await this.db.execute(`
      DELETE k FROM ai_product_knowledge k
      LEFT JOIN products p ON p.id = k.product_id
      WHERE p.id IS NULL
    `);
    const rows = await this.fetchRawProducts();
    return this.upsertRecords(rows);
  }

  syncProductSafe(productId: number): void {
    void this.syncProductById(productId).catch((error) => {
      this.logger.warn(
        `Failed syncing product ${productId} to ai_product_knowledge: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  syncProductsSafe(productIds: number[]): void {
    void this.syncProductsByIds(productIds).catch((error) => {
      this.logger.warn(
        `Failed batch syncing products to ai_product_knowledge: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  async searchProducts(params: ProductKnowledgeSearchParams): Promise<{
    totalMatched: number;
    products: ProductKnowledgeMetadata[];
  }> {
    const limit = Math.min(5, Math.max(1, Math.floor(params.limit ?? 5)));
    const queryText = params.query?.trim() || '';
    const asciiQuery = stripVietnameseAccents(queryText);

    const buildFilterParts = (useFulltext: boolean) => {
      const where: string[] = ["k.status = 'ACTIVE'"];
      const bindings: Array<string | number> = [];

      if (params.inStockOnly !== false) {
        where.push('k.in_stock = 1');
      }
      if (params.onSaleOnly) {
        where.push('k.on_sale = 1');
      }
      if (typeof params.minPrice === 'number' && Number.isFinite(params.minPrice)) {
        where.push('k.effective_price >= ?');
        bindings.push(params.minPrice);
      }
      if (typeof params.maxPrice === 'number' && Number.isFinite(params.maxPrice)) {
        where.push('k.effective_price <= ?');
        bindings.push(params.maxPrice);
      }
      if (params.category?.trim()) {
        const catLike = `%${stripVietnameseAccents(params.category.trim())}%`;
        where.push('(k.category_names LIKE ? OR k.search_text LIKE ?)');
        bindings.push(`%${params.category.trim()}%`, catLike);
      }
      if (params.author?.trim()) {
        const authorLike = `%${stripVietnameseAccents(params.author.trim())}%`;
        where.push('(k.author_name LIKE ? OR k.search_text LIKE ?)');
        bindings.push(`%${params.author.trim()}%`, authorLike);
      }

      let relevanceExpr = '0';
      if (queryText) {
        if (useFulltext) {
          where.push('MATCH(k.search_text) AGAINST (? IN NATURAL LANGUAGE MODE)');
          bindings.push(`${queryText} ${asciiQuery}`.trim());
          relevanceExpr = 'MATCH(k.search_text) AGAINST (? IN NATURAL LANGUAGE MODE)';
        } else {
          const tokens = asciiQuery
            .split(/\s+/)
            .map((token) => token.trim())
            .filter((token) => token.length >= 2)
            .slice(0, 5);
          if (tokens.length > 0) {
            for (const token of tokens) {
              where.push('k.search_text LIKE ?');
              bindings.push(`%${token}%`);
            }
          } else {
            where.push('k.search_text LIKE ?');
            bindings.push(`%${queryText}%`);
          }
        }
      }

      return { where, bindings, relevanceExpr };
    };

    const orderClause = (useFulltext: boolean) => {
      switch (params.sortBy) {
        case 'bestseller':
          return 'k.sold_count DESC, k.average_rating DESC';
        case 'rating':
          return 'k.average_rating DESC, k.sold_count DESC';
        case 'price_asc':
          return 'k.effective_price ASC, k.sold_count DESC';
        case 'price_desc':
          return 'k.effective_price DESC, k.sold_count DESC';
        case 'discount':
          return 'k.discount_percent DESC, k.sold_count DESC';
        case 'relevance':
        default:
          return useFulltext && queryText
            ? 'relevance_score DESC, k.sold_count DESC, k.average_rating DESC'
            : 'k.sold_count DESC, k.average_rating DESC';
      }
    };

    const executeSearch = async (useFulltext: boolean) => {
      const { where, bindings, relevanceExpr } = buildFilterParts(useFulltext);
      const selectBindings: Array<string | number> = [];
      if (useFulltext && queryText) {
        selectBindings.push(`${queryText} ${asciiQuery}`.trim());
      }
      const rows = await this.db.query<KnowledgeMetadataRow>(
        `
          SELECT k.product_id, k.metadata, ${relevanceExpr} AS relevance_score
          FROM ai_product_knowledge k
          WHERE ${where.join(' AND ')}
          ORDER BY ${orderClause(useFulltext)}
          LIMIT ?
        `,
        [...selectBindings, ...bindings, limit],
      );
      return rows
        .map((row) => parseMetadata(row.metadata))
        .filter((item): item is ProductKnowledgeMetadata => Boolean(item));
    };

    let products = await executeSearch(Boolean(queryText));
    if (queryText && products.length === 0) {
      products = await executeSearch(false);
    }

    return {
      totalMatched: products.length,
      products,
    };
  }
}
