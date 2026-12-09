import { BadRequestException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { resolveEffectiveProductPrice, roundUsd } from '../common/currency.js';
import { ProductKnowledgeService } from '../chatbot/product-knowledge.service.js';
import { DbService } from '../db/db.service.js';
import { LocationsService } from '../locations/locations.service.js';
import { ShippingService } from '../shipping/shipping.service.js';

const ORDER_STATUSES = ['PENDING', 'PENDING_PAYMENT', 'PROCESSING', 'SHIPPED', 'COMPLETED', 'CANCELLED'] as const;
const PAYMENT_STATUSES = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'REFUNDED'] as const;

export interface CheckoutInput {
  user_id?: unknown;
  items?: unknown;
  receiver_name?: unknown;
  receiver_phone?: unknown;
  shipping_address_line?: unknown;
  shipping_ward?: unknown;
  shipping_district?: unknown;
  shipping_city?: unknown;
  shipping_province_code?: unknown;
  shipping_province_name?: unknown;
  shipping_district_code?: unknown;
  shipping_district_name?: unknown;
  shipping_ward_code?: unknown;
  shipping_ward_name?: unknown;
  shipping_method?: unknown;
  payment_method?: unknown;
  quote_token?: unknown;
  notes?: unknown;
}

interface CheckoutItemInput {
  product_id?: unknown;
  quantity?: unknown;
}

interface OrderRow extends RowDataPacket {
  id: number;
  user_id: number | string;
}

interface OrderItemRow extends RowDataPacket {
  id: number;
  order_id: number | string;
  product_id: number;
  product_name: string | null;
  product_image: string | null;
  price: number | string;
  quantity: number | string;
  subtotal: number | string;
}

interface CheckoutProductRow extends RowDataPacket {
  id: number;
  name: string;
  original_price: number | string | null;
  price: number | string;
  discount_price: number | string | null;
  stock_quantity: number | string;
  shipping_final_fee: number | string | null;
  weight_gram: number | string | null;
  image: string | null;
  quantity: number;
}

interface ProductLookupRow extends RowDataPacket {
  id: number;
  name: string;
  original_price: number | string | null;
  price: number | string;
  discount_price: number | string | null;
  stock_quantity: number | string;
  shipping_final_fee: number | string | null;
  weight_gram: number | string | null;
  image: string | null;
}

function orderStatus(value: unknown) {
  const status = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!ORDER_STATUSES.includes(status as typeof ORDER_STATUSES[number])) {
    throw new BadRequestException('Invalid order status');
  }
  return status;
}

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ShippingService) private readonly shippingService: ShippingService,
    @Inject(LocationsService) private readonly locationsService: LocationsService,
    @Inject(ProductKnowledgeService) private readonly productKnowledgeService: ProductKnowledgeService,
  ) {}

  async getAllOrders() {
    const orders = await this.db.query<OrderRow>('SELECT * FROM orders ORDER BY created_at DESC');
    return this.attachOrderPreviews(orders);
  }

  async getUserOrders(userId: string) {
    const orders = await this.db.query<OrderRow>('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [userId]);
    return this.attachOrderPreviews(orders);
  }

  private async attachOrderPreviews<T extends OrderRow>(orders: T[]) {
    if (orders.length === 0) {
      return orders;
    }

    const orderIds = orders.map((order) => Number(order.id)).filter((id) => Number.isInteger(id) && id > 0);
    if (orderIds.length === 0) {
      return orders;
    }

    const placeholders = orderIds.map(() => '?').join(', ');
    const items = await this.db.query<OrderItemRow>(
      `
        SELECT id, order_id, product_id, product_name, product_image, price, quantity, subtotal
        FROM order_items
        WHERE order_id IN (${placeholders})
        ORDER BY order_id ASC, id ASC
      `,
      orderIds,
    );

    const statsByOrderId = new Map<number, { itemCount: number; productCount: number; previewItems: OrderItemRow[] }>();
    for (const item of items) {
      const orderId = Number(item.order_id);
      const stats = statsByOrderId.get(orderId) || { itemCount: 0, productCount: 0, previewItems: [] };
      stats.itemCount += Number(item.quantity || 0);
      stats.productCount += 1;
      if (stats.previewItems.length < 4) {
        stats.previewItems.push(item);
      }
      statsByOrderId.set(orderId, stats);
    }

    return orders.map((order) => {
      const stats = statsByOrderId.get(Number(order.id));
      return {
        ...order,
        order_items_count: stats?.itemCount || 0,
        order_product_count: stats?.productCount || 0,
        order_preview_items: stats?.previewItems || [],
      };
    });
  }

  async getOrderDetails(id: string) {
    const order = await this.db.one<OrderRow>('SELECT * FROM orders WHERE id = ?', [id]);
    if (!order) {
      return null;
    }

    const items = await this.db.query('SELECT * FROM order_items WHERE order_id = ?', [id]);
    return { ...order, items };
  }

  checkout(body: CheckoutInput) {
    const syncedProductIds: number[] = [];
    return this.db.transaction(async (tx) => {
      const userId = Number(body.user_id);
      if (!Number.isInteger(userId) || userId <= 0) {
        throw new BadRequestException('Valid user_id is required');
      }

      const user = await tx.one('SELECT id FROM users WHERE id = ?', [userId]);
      if (!user) {
        throw new NotFoundException('User not found');
      }

      const requestedItems = Array.isArray(body.items) ? body.items : [];
      const isBuyNowCheckout = requestedItems.length > 0;
      let cartItems: CheckoutProductRow[] = [];
      const requestedPaymentMethod =
        typeof body.payment_method === 'string' ? body.payment_method.trim().toUpperCase() : 'COD';
      if (!['VIETQR', 'SEPAY_PG', 'COD'].includes(requestedPaymentMethod)) {
        throw new BadRequestException('Unsupported payment method');
      }
      const paymentMethod = requestedPaymentMethod;
      if (
        paymentMethod === 'VIETQR' &&
        (!process.env.VIETQR_BANK_ID?.trim() ||
          !process.env.VIETQR_ACCOUNT_NO?.trim() ||
          !process.env.VIETQR_ACCOUNT_NAME?.trim())
      ) {
        throw new BadRequestException('VietQR recipient details are not configured');
      }
      if (
        paymentMethod === 'SEPAY_PG' &&
        (!process.env.SEPAY_PG_MERCHANT_ID?.trim() || !process.env.SEPAY_PG_SECRET_KEY?.trim())
      ) {
        throw new BadRequestException('SePay Payment Gateway credentials are not configured');
      }

      if (isBuyNowCheckout) {
        const quantitiesByProductId = new Map<number, number>();
        for (const requestedItem of requestedItems as CheckoutItemInput[]) {
          const productId = Number(requestedItem.product_id);
          const quantity = Number(requestedItem.quantity || 1);
          if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
            throw new BadRequestException('Product and positive quantity are required');
          }
          quantitiesByProductId.set(productId, (quantitiesByProductId.get(productId) || 0) + quantity);
        }

        const productIds = [...quantitiesByProductId.keys()];
        const placeholders = productIds.map(() => '?').join(', ');
        const products = await tx.query<ProductLookupRow>(
          `
            SELECT id, name, original_price, price, discount_price, stock_quantity, shipping_final_fee, weight_gram, image_url AS image
            FROM products
            WHERE id IN (${placeholders})
            FOR UPDATE
          `,
          productIds,
        );

        if (products.length !== productIds.length) {
          throw new NotFoundException('Product not found');
        }

        cartItems = products.map((product) => ({
          ...product,
          quantity: quantitiesByProductId.get(Number(product.id)) || 1,
        }));
      } else {
        cartItems = await tx.query<CheckoutProductRow>(
          `
            SELECT c.quantity, p.id, p.name, p.original_price, p.price, p.discount_price, p.stock_quantity, p.shipping_final_fee, p.weight_gram, p.image_url AS image
            FROM carts c
            JOIN products p ON c.product_id = p.id
            WHERE c.user_id = ?
            FOR UPDATE
          `,
          [userId],
        );
      }

      if (cartItems.length === 0) {
        throw new BadRequestException('Cart is empty');
      }

      let subtotal = 0;
      let shippingFee = 0;
      let totalWeight = 0;
      for (const item of cartItems) {
        if (Number(item.stock_quantity) < Number(item.quantity)) {
          throw new BadRequestException(`Product ${item.name} is out of stock`);
        }
        const unitPrice = resolveEffectiveProductPrice(item);
        subtotal = roundUsd(subtotal + roundUsd(unitPrice * Number(item.quantity)));
        totalWeight += Number(item.weight_gram || 350) * Number(item.quantity);
      }

      let carrier: string | null = null;
      let isFallback: number = 0;
      let quoteId: string | null = null;

      if (typeof body.quote_token !== 'string' || !body.quote_token) {
        throw new BadRequestException('A current shipping quote is required before checkout');
      }
      const address = this.locationsService.resolveAddress(
        typeof body.shipping_province_code === 'string' ? body.shipping_province_code : '',
        typeof body.shipping_district_code === 'string' && body.shipping_district_code
          ? body.shipping_district_code
          : null,
        typeof body.shipping_ward_code === 'string' ? body.shipping_ward_code : '',
      );
      if (!address) {
        throw new BadRequestException('Choose a valid province and ward from the location list');
      }

      const quote = this.shippingService.verifyQuoteToken(
        body.quote_token,
        address.province_code,
        address.district_code,
        address.ward_code,
        Math.max(100, totalWeight),
        subtotal,
        paymentMethod,
      );
      shippingFee = roundUsd(quote.shipping_fee);
      carrier = quote.carrier;
      isFallback = quote.is_fallback ? 1 : 0;
      quoteId = quote.quote_id;

      const finalAmount = roundUsd(subtotal + shippingFee);
      const orderCode = `ORD-${Date.now()}`;
      const orderAccessToken = crypto.randomBytes(32).toString('hex');
      const isOnlinePayment = paymentMethod === 'VIETQR' || paymentMethod === 'SEPAY_PG';
      const initialStatus = isOnlinePayment ? 'PENDING_PAYMENT' : 'PENDING';
      let expiresAt: Date | null = null;
      if (isOnlinePayment) {
        const ttlSetting = await tx.one<RowDataPacket & { setting_value: string | null }>(
          "SELECT setting_value FROM system_settings WHERE setting_key = 'vietqr_order_ttl_minutes'",
        );
        const ttlMinutes = Number(ttlSetting?.setting_value);
        if (!Number.isSafeInteger(ttlMinutes) || ttlMinutes < 5 || ttlMinutes > 60) {
          throw new BadRequestException('VietQR order expiry setting is missing or invalid');
        }
        expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
      }

      const orderResult = await tx.execute(
        `
          INSERT INTO orders (
            user_id, order_code, receiver_name, receiver_phone, shipping_address_line,
            shipping_ward, shipping_district, shipping_city,
            shipping_province_code, shipping_province_name, shipping_district_code,
            shipping_district_name, shipping_ward_code, shipping_ward_name,
            subtotal_amount, shipping_fee, total_amount, final_amount, status,
            payment_method, order_access_token, expires_at, shipping_method,
            shipping_carrier, shipping_quote_id, is_shipping_fallback, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          userId,
          orderCode,
          body.receiver_name,
          body.receiver_phone,
          body.shipping_address_line || null,
          address.ward_name,
          address.district_name,
          address.province_name,
          address.province_code,
          address.province_name,
          address.district_code,
          address.district_name,
          address.ward_code,
          address.ward_name,
          subtotal,
          shippingFee,
          finalAmount,
          finalAmount,
          initialStatus,
          paymentMethod,
          orderAccessToken,
          expiresAt,
          body.shipping_method || 'STANDARD',
          carrier,
          quoteId,
          isFallback,
          body.notes || null,
        ],
      );

      for (const item of cartItems) {
        const unitPrice = resolveEffectiveProductPrice(item);
        const itemSubtotal = roundUsd(unitPrice * Number(item.quantity));
        await tx.execute(
          `
            INSERT INTO order_items (order_id, product_id, product_name, product_image, price, quantity, subtotal)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
          [orderResult.insertId, item.id, item.name, item.image, unitPrice, item.quantity, itemSubtotal],
        );

        await tx.execute('UPDATE products SET stock_quantity = stock_quantity - ?, sold_count = sold_count + ? WHERE id = ?', [
          item.quantity,
          item.quantity,
          item.id,
        ]);
        syncedProductIds.push(Number(item.id));

        await tx.execute('INSERT INTO inventory_transactions (product_id, type, quantity, note) VALUES (?, ?, ?, ?)', [
          item.id,
          'ORDER',
          -Number(item.quantity),
          `Order #${orderCode}`,
        ]);
      }

      if (!isBuyNowCheckout) {
        await tx.execute('DELETE FROM carts WHERE user_id = ?', [userId]);
      }

      return { orderId: orderResult.insertId, order_code: orderCode, final_amount: finalAmount, order_access_token: orderAccessToken };
    }).then((createdOrder) => {
      this.productKnowledgeService.syncProductsSafe(syncedProductIds);
      return createdOrder;
    });
  }

  async updateOrderStatus(id: string, status: string) {
    const result = await this.db.execute('UPDATE orders SET status = ? WHERE id = ?', [orderStatus(status), id]);
    if (result.affectedRows === 0) {
      throw new NotFoundException('Order not found');
    }
  }
}
