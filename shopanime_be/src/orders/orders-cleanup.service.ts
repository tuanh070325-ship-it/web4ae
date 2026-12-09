import { Inject, Injectable, Logger } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { ProductKnowledgeService } from '../chatbot/product-knowledge.service.js';
import { DbService } from '../db/db.service.js';

interface ExpiredOrderRow extends RowDataPacket {
  id: number;
  order_code: string;
}

interface OrderItemRow extends RowDataPacket {
  product_id: number;
  quantity: number;
}

@Injectable()
export class OrdersCleanupService {
  private readonly logger = new Logger(OrdersCleanupService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ProductKnowledgeService) private readonly productKnowledgeService: ProductKnowledgeService,
  ) {}

  startCron(intervalMs: number = 60000) {
    if (this.timer) {
      return;
    }
    this.logger.log(`Starting OrdersCleanupService cron (interval: ${intervalMs}ms)`);
    this.timer = setInterval(() => {
      this.cancelExpiredUnpaidOrders().catch((err) => {
        this.logger.error('Error during expired order cleanup:', err);
      });
    }, intervalMs);
  }

  stopCron() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async cancelExpiredUnpaidOrders(): Promise<number> {
    const restockedProductIds: number[] = [];
    const cancelledCount = await this.db.transaction(async (tx) => {
      // 1. SELECT expired orders with SKIP LOCKED where supported (MySQL 8+ / MariaDB 10.6+)
      // Fallback to FOR UPDATE for MariaDB 10.4
      // EXCLUDE PARTIALLY_PAID orders as mandated by Rule 4
      let expiredOrders: ExpiredOrderRow[];
      try {
        expiredOrders = await tx.query<ExpiredOrderRow>(
          `
            SELECT id, order_code
            FROM orders
            WHERE status = 'PENDING_PAYMENT'
              AND payment_status = 'UNPAID'
              AND expires_at IS NOT NULL
              AND expires_at < NOW()
            FOR UPDATE SKIP LOCKED
          `,
        );
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
        if (code !== 'ER_PARSE_ERROR' && code !== 'ER_NOT_SUPPORTED_YET') {
          throw err;
        }
        expiredOrders = await tx.query<ExpiredOrderRow>(
          `
            SELECT id, order_code
            FROM orders
            WHERE status = 'PENDING_PAYMENT'
              AND payment_status = 'UNPAID'
              AND expires_at IS NOT NULL
              AND expires_at < NOW()
            FOR UPDATE
          `,
        );
      }

      if (expiredOrders.length === 0) {
        return 0;
      }

      this.logger.log(`Found ${expiredOrders.length} expired unpaid orders to cancel.`);

      for (const order of expiredOrders) {
        // 2. Cancel order
        await tx.execute(
          'UPDATE orders SET status = "CANCELLED", cancel_reason = "Payment timeout (15 mins)" WHERE id = ?',
          [order.id],
        );

        // 3. Restock inventory in the same transaction
        const items = await tx.query<OrderItemRow>(
          'SELECT product_id, quantity FROM order_items WHERE order_id = ?',
          [order.id],
        );

        for (const item of items) {
          const qty = Number(item.quantity);
          restockedProductIds.push(Number(item.product_id));
          await tx.execute(
            'UPDATE products SET stock_quantity = stock_quantity + ?, sold_count = GREATEST(0, sold_count - ?) WHERE id = ?',
            [qty, qty, item.product_id],
          );

          await tx.execute(
            'INSERT INTO inventory_transactions (product_id, type, quantity, note) VALUES (?, "RESTOCK_TIMEOUT", ?, ?)',
            [item.product_id, qty, `Order #${order.order_code} expired cancellation`],
          );
        }
      }

      return expiredOrders.length;
    });
    if (restockedProductIds.length > 0) {
      this.productKnowledgeService.syncProductsSafe(restockedProductIds);
    }
    return cancelledCount;
  }
}