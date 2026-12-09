import { tool } from 'ai';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import type { DbService } from '../db/db.service.js';
import type { ProductKnowledgeService } from './product-knowledge.service.js';

interface SettingRow extends RowDataPacket {
  setting_key: string;
  setting_value: string | null;
}

interface OrderLookupRow extends RowDataPacket {
  order_code: string | null;
  status: string;
  payment_status: string;
  payment_method: string | null;
  final_amount: number | string | null;
  tracking_code: string | null;
  shipping_provider: string | null;
  created_at: Date | string;
}

export function createChatbotTools(deps: {
  db: DbService;
  productKnowledge: ProductKnowledgeService;
  authenticatedUserId: number | null;
}) {
  return {
    searchProducts: tool({
      description:
        'Tìm kiếm và lọc manga/anime trong kho AkibaCore theo từ khóa, thể loại, tác giả, khoảng giá, khuyến mãi hoặc độ bán chạy.',
      inputSchema: z.object({
        query: z
          .string()
          .max(120)
          .optional()
          .describe('Từ khóa tên truyện, bộ truyện, nội dung hoặc tác giả'),
        category: z
          .string()
          .max(80)
          .optional()
          .describe('Tên thể loại, ví dụ: Action, Adventure, Romance, Horror, Fantasy, Shonen'),
        author: z.string().max(80).optional().describe('Tên tác giả'),
        minPrice: z.number().min(0).optional().describe('Giá tối thiểu (USD)'),
        maxPrice: z.number().min(0).optional().describe('Giá tối đa (USD)'),
        onSaleOnly: z.boolean().optional().describe('Chỉ lấy các sản phẩm đang giảm giá'),
        inStockOnly: z
          .boolean()
          .optional()
          .describe('Mặc định true (chỉ lấy hàng còn kho). Truyền false nếu khách hỏi rõ sản phẩm đã hết hàng'),
        sortBy: z
          .enum(['relevance', 'bestseller', 'rating', 'price_asc', 'price_desc', 'discount'])
          .optional()
          .describe('Tiêu chí sắp xếp kết quả'),
        limit: z.number().int().min(1).max(5).optional().describe('Số sản phẩm trả về (tối đa 5)'),
      }),
      execute: async (input) => {
        const result = await deps.productKnowledge.searchProducts({
          query: input.query,
          category: input.category,
          author: input.author,
          minPrice: input.minPrice,
          maxPrice: input.maxPrice,
          onSaleOnly: input.onSaleOnly,
          inStockOnly: input.inStockOnly ?? true,
          sortBy: input.sortBy ?? (input.onSaleOnly ? 'discount' : 'relevance'),
          limit: input.limit ?? 5,
        });

        return {
          totalMatched: result.totalMatched,
          products: result.products.map((product) => ({
            name: product.name,
            url: product.url,
            author: product.author,
            categories: product.categories,
            series: product.series,
            priceUsd: product.price,
            originalPriceUsd: product.originalPrice,
            discountPercent: product.discountPercent,
            freeShipping: product.shippingFinalFee === 0,
            shippingFeeUsd: product.shippingFinalFee,
            inStock: product.inStock,
            stockQuantity: product.stock,
            rating: product.rating,
            soldCount: product.soldCount,
            summary: product.summary,
          })),
        };
      },
    }),

    getStorePolicies: tool({
      description:
        'Tra cứu thông tin cửa hàng AkibaCore: hotline, email, địa chỉ, chính sách giao hàng, phí ship và phương thức thanh toán.',
      inputSchema: z.object({
        topic: z
          .enum(['all', 'shipping', 'payment', 'contact', 'returns'])
          .optional()
          .describe('Chủ đề chính sách cần xem'),
      }),
      execute: async ({ topic }) => {
        const rows = await deps.db.query<SettingRow>(
          `
            SELECT setting_key, setting_value
            FROM system_settings
            WHERE setting_key IN (
              'store_name', 'store_hotline', 'store_email', 'store_address', 'vietqr_order_ttl_minutes'
            )
          `,
        );

        const settings = Object.fromEntries(
          rows.map((row) => [row.setting_key, row.setting_value || '']),
        );

        return {
          topic: topic || 'all',
          storeName: settings.store_name || 'AkibaCore',
          hotline: settings.store_hotline || '0901 234 567',
          email: settings.store_email || 'support@akibacore.vn',
          address: settings.store_address || 'Số 123 Đường Cầu Giấy, Hà Nội',
          shippingPolicy:
            'Phí vận chuyển được tính tự động theo địa chỉ nhận hàng lúc thanh toán. Nhiều đầu truyện có ưu đãi miễn phí vận chuyển (freeship) hiển thị trực tiếp trên trang sản phẩm.',
          paymentPolicy: `Hỗ trợ thanh toán COD khi nhận hàng, chuyển khoản nhanh VietQR (tự động xác nhận, giữ đơn trong ${settings.vietqr_order_ttl_minutes || '15'} phút) và thanh toán qua Ví AkibaCore.`,
          orderTrackingPolicy:
            'Khách hàng có thể theo dõi trạng thái đơn hàng bất cứ lúc nào tại mục Đơn hàng (/orders) sau khi đăng nhập.',
          returnPolicy:
            'Hỗ trợ đổi trả nếu sách bị rách, in lỗi hoặc giao nhầm tập trong vòng 7 ngày kể từ khi nhận hàng.',
        };
      },
    }),

    getOrderStatus: tool({
      description:
        'Kiểm tra trạng thái đơn hàng của khách hàng đang đăng nhập (theo mã đơn hoặc danh sách đơn gần nhất).',
      inputSchema: z.object({
        orderCode: z
          .string()
          .max(80)
          .optional()
          .describe('Mã đơn hàng nếu khách cung cấp, ví dụ AKB-2026...'),
      }),
      execute: async ({ orderCode }) => {
        if (!deps.authenticatedUserId) {
          return {
            requiresLogin: true,
            message: 'Khách chưa đăng nhập tài khoản nên chưa thể tra cứu đơn hàng cá nhân.',
          };
        }

        const trimmedCode = orderCode?.trim();
        const orders = trimmedCode
          ? await deps.db.query<OrderLookupRow>(
              `
                SELECT order_code, status, payment_status, payment_method, final_amount,
                       tracking_code, shipping_provider, created_at
                FROM orders
                WHERE user_id = ? AND order_code = ?
                LIMIT 1
              `,
              [deps.authenticatedUserId, trimmedCode],
            )
          : await deps.db.query<OrderLookupRow>(
              `
                SELECT order_code, status, payment_status, payment_method, final_amount,
                       tracking_code, shipping_provider, created_at
                FROM orders
                WHERE user_id = ?
                ORDER BY created_at DESC
                LIMIT 3
              `,
              [deps.authenticatedUserId],
            );

        if (orders.length === 0) {
          return {
            requiresLogin: false,
            found: false,
            orders: [],
          };
        }

        return {
          requiresLogin: false,
          found: true,
          orders: orders.map((order) => ({
            orderCode: order.order_code,
            status: order.status,
            paymentStatus: order.payment_status,
            paymentMethod: order.payment_method,
            finalAmountUsd: Number(order.final_amount || 0),
            trackingCode: order.tracking_code,
            shippingProvider: order.shipping_provider,
            createdAt:
              order.created_at instanceof Date
                ? order.created_at.toISOString()
                : String(order.created_at),
          })),
        };
      },
    }),
  };
}
