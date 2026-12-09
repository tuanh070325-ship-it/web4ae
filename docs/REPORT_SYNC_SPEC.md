# AkibaCore — Tài liệu Đối chiếu API, CSDL & Kiến trúc (Chuẩn 100% theo Code Thật)

> Tài liệu này được trích xuất trực tiếp từ mã nguồn `shopanime_be` và `shopanime_fe` để nhóm cập nhật lại Báo cáo BTL khớp 100% với hệ thống thực tế.

## 1. Tổng hợp các điểm Báo cáo cũ đang lệch so với Code thật

| Hạng mục | Báo cáo Word cũ đang ghi | Code thật trong `d:\akibacore` |
| :--- | :--- | :--- |
| **Port dịch vụ** | Frontend `3000`, Backend `4000` | Frontend **`3003`** (`next dev -p 3003`), Backend **`4000`** (`/api`), Swagger UI `/api/docs` |
| **Đơn vị vận chuyển** | Giao Hàng Nhanh (`GHN`, bảng `ghn_shipments`, `/api/shipping/ghn/*`) | **ViettelPost + InternalMatrix** + **CircuitBreaker** (`POST /api/shipping/calculate-fee`, ký HMAC `quote_token`), danh mục địa giới chuẩn 34 tỉnh/thành tại `/api/locations/*` |
| **Kiến trúc AI & Metadata** | Gói chung `SDK-AI`, bảng `ai_product_metadata`, `ai_knowledge_documents`, `ai_chat_sessions/messages`, API `/api/ai/chat` | **Vercel AI SDK** (`ai` v7 + `@ai-sdk/openai`), module `chatbot` (`POST /api/chatbot/stream`, `POST /api/chatbot/message`, `POST /api/chatbot/admin/sync-knowledge`), module `product-ai` (`/api/admin/product-ai/description/*`), bảng MySQL **`ai_product_knowledge`** (lưu JSON `metadata`, `search_text`, `content_hash`, `embedding_json`) |
| **Thanh toán SePay & Ví** | `/api/payments/sepay/create`, `/api/payments/sepay/webhook`, chỉ thanh toán đơn | Hỗ trợ cả **VietQR EMVCo** (`GET /api/payments/vietqr/:orderId`), **SePay Payment Gateway** (`GET /api/payments/sepay-pg/:orderId`, `POST .../sync`), **Webhook đối soát** (`POST /api/payments/webhook`), và **Ví khách hàng / Nạp tiền SePay** (`/api/payments/wallet*`, bảng `wallet_deposits`) |
| **Quên mật khẩu & Chống spam** | Bảng `password_reset_tokens` + `password_reset_rate_limits`, API `/api/auth/reset-password` | Bảng hợp nhất **`password_reset_sessions`** (lưu `otp_code_hash` HMAC, `link_token_hash` SHA-256, `client_binding_hash`, chống spam lũy tiến **`30s → 60s → 120s → 180s`**), thu hồi toàn bộ phiên đăng nhập (`user_sessions`) sau khi đổi mật khẩu; API `/api/auth/forgot-password`, `/verify-code`, `/validate-link`, `/reset` |
| **Kiểm thử & TDD** | 6 file tên giả định trong `shopanime_be/test/`, chưa có trên repo | **8 bộ Unit Test thực tế** trong `shopanime_be/tests/unit/*.spec.ts` (38 test cases PASS) + **3 bộ E2E Test** trong `shopanime_be/tests/e2e/*.spec.ts` + chức năng TDD `payment-reconciliation.ts` với 3 commit `[TDD-RED]`, `[TDD-GREEN]`, `[TDD-REFACTOR]` |

## 2. Kiến trúc Module / Controller / Service thực tế (Dùng cho Class Diagram & Bảng 3.1, 3.3)

| Module (`shopanime_be/src/*`) | Controller | Service / Helper chính | Trách nhiệm nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `db` | — | `DbService`, `AuthGuard`, `OptionalAuthGuard`, `AdminGuard` | Quản lý MySQL pool (`mysql2/promise`), transaction ACID, xác thực phiên `user_sessions` & phân quyền RBAC |
| `auth` | `AuthController` | `AuthService`, `PasswordResetService`, `EmailWebhookService` | Đăng ký/đăng nhập (`scrypt`), quản lý phiên `user_sessions`, quên mật khẩu OTP/Link qua Google Webhook kèm chống spam `30s-60s-120s-180s` |
| `users` | `UsersController` | `UsersService` | Quản lý hồ sơ người dùng, phân quyền Admin và sổ địa chỉ giao hàng (`user_addresses`) |
| `catalog` | `CatalogController` | `CatalogService` | Danh sách/tìm kiếm/lọc/sắp xếp sản phẩm, chi tiết theo `slug`, CRUD sản phẩm/danh mục/tác giả (tự động đồng bộ `ai_product_knowledge`) |
| `cart` | `CartController` | `CartService` | Quản lý giỏ hàng theo người dùng, kiểm tra tồn kho |
| `wishlist` | `WishlistController` | `WishlistService` | Quản lý danh sách yêu thích và chuyển nhanh sang giỏ (`move-to-cart`) |
| `locations` | `LocationsController` | `LocationsService` | Tra cứu địa giới hành chính Việt Nam (`provinces`, `districts`, `wards`) |
| `shipping` | `ShippingController` | `ShippingService`, `ViettelPostService`, `InternalMatrixService`, `CircuitBreaker` | Tính phí vận chuyển thực tế/fallback qua Circuit Breaker và ký xác thực HMAC-SHA256 `quote_token` |
| `orders` | `OrdersController` | `OrdersService`, `OrdersCleanupService` | Đặt hàng ACID (trừ tồn kho, ghi `inventory_transactions`), lịch sử đơn hàng, cập nhật trạng thái và dọn đơn VietQR quá hạn |
| `payments` | `PaymentsController` | `PaymentsService`, `VietQrService`, `payment-reconciliation.ts` | Sinh mã VietQR EMVCo (CRC16), cổng SePay PG, đối soát Webhook tự động, ví khách hàng & nạp tiền (`wallet_deposits`), đối soát Admin |
| `community` | `CommunityController` | `CommunityService` | Bài viết cộng đồng (`posts`), bình luận lồng nhau (`post_comments`), lượt thích (`post_likes`) và đánh giá sản phẩm (`reviews`) |
| `chatbot` | `ChatbotController` | `ChatbotService`, `ProductKnowledgeService`, `chatbot.tools.ts` | Trợ lý tư vấn AI dùng Vercel AI SDK (`streamText`/tools) truy xuất trực tiếp bảng JSON metadata `ai_product_knowledge` |
| `product-ai` | `ProductAiController` | `ProductAiService` | Công cụ AI hỗ trợ Admin sinh mới (`generate`) và biên tập (`revise`) mô tả sản phẩm chuẩn độ dài |
| `analytics` | `AnalyticsController` | `AnalyticsService` | Ghi nhận sự kiện truy cập (ẩn danh IP bằng salted hash) và thống kê phễu chuyển đổi cho Admin |
| `settings` | `SettingsController` | `SettingsService` | Cấu hình hệ thống, giao diện cửa hàng và nhật ký kiểm toán (`settings_audit_logs`) |
| `uploads` | `UploadsController` | — | Tải lên và phục vụ ảnh sản phẩm/người dùng |

## 3. Danh sách đầy đủ 93 Endpoint RESTful API thực tế (Dùng cho Bảng 3.5)

> Toàn bộ API có tiền tố `/api` và tài liệu tương tác trực quan tại **`http://localhost:4000/api/docs`** (Swagger UI) & **`http://localhost:3003/admin/api-docs`**.

| STT | Module | Method | Endpoint | Guard / Bảo vệ | Controller |
| :---: | :--- | :---: | :--- | :--- | :--- |
| 1 | `analytics` | `POST` | `/api/analytics/events` | `Public` | `analytics.controller.ts` |
| 2 | `analytics` | `GET` | `/api/admin/analytics/summary` | `AuthGuard, AdminGuard` | `analytics.controller.ts` |
| 3 | `analytics` | `GET` | `/api/admin/analytics/pages` | `AuthGuard, AdminGuard` | `analytics.controller.ts` |
| 4 | `analytics` | `GET` | `/api/admin/analytics/products` | `AuthGuard, AdminGuard` | `analytics.controller.ts` |
| 5 | `analytics` | `GET` | `/api/admin/analytics/funnel` | `AuthGuard, AdminGuard` | `analytics.controller.ts` |
| 6 | `auth` | `POST` | `/api/auth/register` | `Public` | `auth.controller.ts` |
| 7 | `auth` | `POST` | `/api/auth/login` | `Public` | `auth.controller.ts` |
| 8 | `auth` | `GET` | `/api/auth/me` | `AuthGuard` | `auth.controller.ts` |
| 9 | `auth` | `POST` | `/api/auth/logout` | `AuthGuard` | `auth.controller.ts` |
| 10 | `auth` | `POST` | `/api/auth/forgot-password` | `Public` | `auth.controller.ts` |
| 11 | `auth` | `POST` | `/api/auth/forgot-password/verify-code` | `Public` | `auth.controller.ts` |
| 12 | `auth` | `POST` | `/api/auth/forgot-password/validate-link` | `Public` | `auth.controller.ts` |
| 13 | `auth` | `POST` | `/api/auth/forgot-password/reset` | `Public` | `auth.controller.ts` |
| 14 | `cart` | `GET` | `/api/cart` | `AuthGuard` | `cart.controller.ts` |
| 15 | `cart` | `GET` | `/api/cart/:user_id` | `AuthGuard` | `cart.controller.ts` |
| 16 | `cart` | `POST` | `/api/cart/items` | `AuthGuard` | `cart.controller.ts` |
| 17 | `cart` | `POST` | `/api/cart` | `AuthGuard` | `cart.controller.ts` |
| 18 | `cart` | `PUT` | `/api/cart/items/:product_id` | `AuthGuard` | `cart.controller.ts` |
| 19 | `cart` | `PUT` | `/api/cart/:user_id/:product_id` | `AuthGuard` | `cart.controller.ts` |
| 20 | `cart` | `DELETE` | `/api/cart/items/:product_id` | `AuthGuard` | `cart.controller.ts` |
| 21 | `cart` | `DELETE` | `/api/cart` | `AuthGuard` | `cart.controller.ts` |
| 22 | `cart` | `DELETE` | `/api/cart/:user_id/:product_id` | `AuthGuard` | `cart.controller.ts` |
| 23 | `catalog` | `GET` | `/api/products` | `Public` | `catalog.controller.ts` |
| 24 | `catalog` | `GET` | `/api/admin/products` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 25 | `catalog` | `GET` | `/api/products/:slug` | `Public` | `catalog.controller.ts` |
| 26 | `catalog` | `POST` | `/api/products` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 27 | `catalog` | `PUT` | `/api/products/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 28 | `catalog` | `DELETE` | `/api/products/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 29 | `catalog` | `GET` | `/api/categories` | `Public` | `catalog.controller.ts` |
| 30 | `catalog` | `POST` | `/api/categories` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 31 | `catalog` | `PUT` | `/api/categories/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 32 | `catalog` | `DELETE` | `/api/categories/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 33 | `catalog` | `GET` | `/api/authors` | `Public` | `catalog.controller.ts` |
| 34 | `catalog` | `POST` | `/api/authors` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 35 | `catalog` | `PUT` | `/api/authors/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 36 | `catalog` | `DELETE` | `/api/authors/:id` | `AuthGuard, AdminGuard` | `catalog.controller.ts` |
| 37 | `chatbot` | `POST` | `/api/chatbot/stream` | `Public` | `chatbot.controller.ts` |
| 38 | `chatbot` | `POST` | `/api/chatbot/message` | `Public` | `chatbot.controller.ts` |
| 39 | `chatbot` | `POST` | `/api/chatbot/admin/sync-knowledge` | `AuthGuard, AdminGuard` | `chatbot.controller.ts` |
| 40 | `community` | `GET` | `/api/posts` | `Public` | `community.controller.ts` |
| 41 | `community` | `POST` | `/api/posts` | `AuthGuard` | `community.controller.ts` |
| 42 | `community` | `POST` | `/api/posts/:id/like` | `AuthGuard` | `community.controller.ts` |
| 43 | `community` | `POST` | `/api/posts/:id/comments` | `AuthGuard` | `community.controller.ts` |
| 44 | `community` | `PUT` | `/api/posts/:postId/comments/:commentId` | `AuthGuard` | `community.controller.ts` |
| 45 | `community` | `PUT` | `/api/posts/:postId/comments/:commentId/hide` | `AuthGuard` | `community.controller.ts` |
| 46 | `community` | `DELETE` | `/api/posts/:postId/comments/:commentId` | `AuthGuard` | `community.controller.ts` |
| 47 | `community` | `GET` | `/api/reviews/:productId` | `Public` | `community.controller.ts` |
| 48 | `community` | `POST` | `/api/reviews` | `AuthGuard` | `community.controller.ts` |
| 49 | `locations` | `GET` | `/api/locations/provinces` | `Public` | `locations.controller.ts` |
| 50 | `locations` | `GET` | `/api/locations/districts` | `Public` | `locations.controller.ts` |
| 51 | `locations` | `GET` | `/api/locations/wards` | `Public` | `locations.controller.ts` |
| 52 | `orders` | `GET` | `/api/orders` | `AuthGuard, AdminGuard` | `orders.controller.ts` |
| 53 | `orders` | `GET` | `/api/orders/user/:userId` | `AuthGuard` | `orders.controller.ts` |
| 54 | `orders` | `GET` | `/api/orders/me/list` | `AuthGuard` | `orders.controller.ts` |
| 55 | `orders` | `GET` | `/api/orders/:id` | `AuthGuard` | `orders.controller.ts` |
| 56 | `orders` | `POST` | `/api/orders/checkout` | `AuthGuard` | `orders.controller.ts` |
| 57 | `orders` | `PUT` | `/api/orders/:id/status` | `AuthGuard, AdminGuard` | `orders.controller.ts` |
| 58 | `payments` | `GET` | `/api/payments/vietqr/:orderId` | `OptionalAuthGuard` | `payments.controller.ts` |
| 59 | `payments` | `GET` | `/api/payments/status/:orderId` | `OptionalAuthGuard` | `payments.controller.ts` |
| 60 | `payments` | `GET` | `/api/payments/sepay-pg/:orderId` | `OptionalAuthGuard` | `payments.controller.ts` |
| 61 | `payments` | `POST` | `/api/payments/sepay-pg/:orderId/sync` | `OptionalAuthGuard` | `payments.controller.ts` |
| 62 | `payments` | `POST` | `/api/payments/webhook` | `Public` | `payments.controller.ts` |
| 63 | `payments` | `GET` | `/api/admin/payments/transactions` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 64 | `payments` | `POST` | `/api/admin/payments/test-sepay` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 65 | `payments` | `POST` | `/api/admin/payments/test-sepay/check` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 66 | `payments` | `GET` | `/api/payments/wallet` | `AuthGuard` | `payments.controller.ts` |
| 67 | `payments` | `POST` | `/api/payments/wallet/deposit` | `AuthGuard` | `payments.controller.ts` |
| 68 | `payments` | `POST` | `/api/payments/wallet/deposit/sync` | `AuthGuard` | `payments.controller.ts` |
| 69 | `payments` | `POST` | `/api/admin/payments/transactions/:id/resolve` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 70 | `payments` | `GET` | `/api/admin/payments/deposits` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 71 | `payments` | `POST` | `/api/admin/payments/deposits/:id/sync` | `AuthGuard, AdminGuard` | `payments.controller.ts` |
| 72 | `product-ai` | `POST` | `/api/admin/product-ai/description/generate` | `AuthGuard, AdminGuard` | `product-ai.controller.ts` |
| 73 | `product-ai` | `POST` | `/api/admin/product-ai/description/revise` | `AuthGuard, AdminGuard` | `product-ai.controller.ts` |
| 74 | `settings` | `GET` | `/api/settings` | `Public` | `settings.controller.ts` |
| 75 | `settings` | `GET` | `/api/settings/admin` | `AuthGuard, AdminGuard` | `settings.controller.ts` |
| 76 | `settings` | `GET` | `/api/settings/audit-logs` | `AuthGuard, AdminGuard` | `settings.controller.ts` |
| 77 | `settings` | `PUT` | `/api/settings` | `AuthGuard, AdminGuard` | `settings.controller.ts` |
| 78 | `shipping` | `POST` | `/api/shipping/calculate-fee` | `Public` | `shipping.controller.ts` |
| 79 | `uploads` | `POST` | `/api/uploads/images/:type` | `AuthGuard, AdminGuard` | `uploads.controller.ts` |
| 80 | `uploads` | `GET` | `/api/uploads/images/:type/:filename` | `Public` | `uploads.controller.ts` |
| 81 | `users` | `GET` | `/api/users` | `AuthGuard, AdminGuard` | `users.controller.ts` |
| 82 | `users` | `POST` | `/api/users` | `AuthGuard, AdminGuard` | `users.controller.ts` |
| 83 | `users` | `GET` | `/api/users/:id` | `AuthGuard` | `users.controller.ts` |
| 84 | `users` | `PUT` | `/api/users/:id` | `AuthGuard` | `users.controller.ts` |
| 85 | `users` | `DELETE` | `/api/users/:id` | `AuthGuard, AdminGuard` | `users.controller.ts` |
| 86 | `users` | `GET` | `/api/users/:id/addresses` | `AuthGuard` | `users.controller.ts` |
| 87 | `users` | `POST` | `/api/users/:id/addresses` | `AuthGuard` | `users.controller.ts` |
| 88 | `users` | `PUT` | `/api/users/:id/addresses/:addressId` | `AuthGuard` | `users.controller.ts` |
| 89 | `users` | `DELETE` | `/api/users/:id/addresses/:addressId` | `AuthGuard` | `users.controller.ts` |
| 90 | `wishlist` | `GET` | `/api/wishlist` | `AuthGuard` | `wishlist.controller.ts` |
| 91 | `wishlist` | `POST` | `/api/wishlist` | `AuthGuard` | `wishlist.controller.ts` |
| 92 | `wishlist` | `DELETE` | `/api/wishlist/:productId` | `AuthGuard` | `wishlist.controller.ts` |
| 93 | `wishlist` | `POST` | `/api/wishlist/:productId/move-to-cart` | `AuthGuard` | `wishlist.controller.ts` |

## 4. Danh sách đầy đủ 30 Bảng Cơ sở dữ liệu MySQL thực tế (Dùng cho Bảng 3.4 & ERD)

| STT | Tên bảng | Nguồn định nghĩa | Số cột | Các cột tiêu biểu | Khóa ngoại / Chỉ mục chính |
| :---: | :--- | :--- | :---: | :--- | :--- |
| 1 | `app_seed_runs` | `schema.ts` | 2 | `seed_key (VARCHAR(120)), executed_at (TIMESTAMP)` | PRIMARY KEY |
| 2 | `users` | `schema.ts` | 17 | `id (INT), username (VARCHAR(120)), email (VARCHAR(190)), password_hash (VARCHAR(255)), full_name (VARCHAR(190)), phone (VARCHAR(50)), avatar_url (TEXT), status (VARCHAR(30)), role (VARCHAR(30)), email_verified_at (DATETIME) ...` | PRIMARY KEY |
| 3 | `user_addresses` | `schema.ts` | 14 | `id (INT), user_id (INT), receiver_name (VARCHAR(190)), receiver_phone (VARCHAR(50)), address_line (TEXT), ward (VARCHAR(120)), district (VARCHAR(120)), city (VARCHAR(120)), country (VARCHAR(120)), postal_code (VARCHAR(30)) ...` | CONSTRAINT fk_user_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE |
| 4 | `authors` | `schema.ts` | 8 | `id (INT), name (VARCHAR(190)), slug (VARCHAR(190)), bio (TEXT), avatar_url (TEXT), country (VARCHAR(120)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | PRIMARY KEY |
| 5 | `publishers` | `schema.ts` | 8 | `id (INT), name (VARCHAR(190)), slug (VARCHAR(190)), description (TEXT), logo_url (TEXT), website (VARCHAR(255)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | PRIMARY KEY |
| 6 | `book_series` | `schema.ts` | 9 | `id (INT), name (VARCHAR(190)), slug (VARCHAR(190)), description (TEXT), cover_url (TEXT), total_volumes (INT), status (VARCHAR(30)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | PRIMARY KEY |
| 7 | `categories` | `schema.ts` | 10 | `id (INT), parent_id (INT), name (VARCHAR(190)), slug (VARCHAR(190)), description (TEXT), image_url (TEXT), sort_order (INT), status (VARCHAR(30)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE SET NULL |
| 8 | `products` | `schema.ts` | 40 | `id (INT), category_id (INT), author_id (INT), publisher_id (INT), series_id (INT), name (VARCHAR(255)), slug (VARCHAR(190)), translator (VARCHAR(190)), isbn (VARCHAR(80)), book_format (VARCHAR(40)) ...` | CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL; CONSTRAINT fk_products_author FOREIGN KEY (author_id) REFERENCES authors(id) ON DELETE SET NULL |
| 9 | `inventory_transactions` | `schema.ts` | 10 | `id (INT), product_id (INT), variant_id (INT), type (VARCHAR(40)), quantity (INT), before_quantity (INT), after_quantity (INT), note (TEXT), created_by (INT), created_at (TIMESTAMP)` | CONSTRAINT fk_inventory_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; CONSTRAINT fk_inventory_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL |
| 10 | `product_categories` | `schema.ts` | 2 | `product_id (INT), category_id (INT)` | CONSTRAINT fk_product_categories_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; CONSTRAINT fk_product_categories_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE; PRIMARY KEY (product_id, category_id) |
| 11 | `carts` | `schema.ts` | 6 | `id (INT), user_id (INT), product_id (INT), quantity (INT), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | CONSTRAINT fk_carts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; CONSTRAINT fk_carts_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; UNIQUE KEY uq_carts_user_product (user_id, product_id) |
| 12 | `wishlists` | `schema.ts` | 4 | `id (INT), user_id (INT), product_id (INT), created_at (TIMESTAMP)` | CONSTRAINT fk_wishlists_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; CONSTRAINT fk_wishlists_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; UNIQUE KEY uq_wishlists_user_product (user_id, product_id) |
| 13 | `orders` | `schema.ts` | 29 | `id (INT), user_id (INT), order_code (VARCHAR(80)), receiver_name (VARCHAR(190)), receiver_phone (VARCHAR(50)), shipping_address_line (TEXT), shipping_ward (VARCHAR(120)), shipping_district (VARCHAR(120)), shipping_city (VARCHAR(120)), shipping_address_id (INT) ...` | CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT |
| 14 | `order_items` | `schema.ts` | 11 | `id (INT), order_id (INT), product_id (INT), product_name (VARCHAR(255)), product_sku (VARCHAR(120)), product_image (TEXT), price (DECIMAL(12), discount_amount (DECIMAL(12), final_price (DECIMAL(12), quantity (INT) ...` | CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE; CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT |
| 15 | `analytics_events` | `schema.ts` | 18 | `id (BIGINT), event_name (VARCHAR(80)), event_type (VARCHAR(40)), session_id (VARCHAR(80)), user_id (INT), product_id (INT), order_id (INT), path (VARCHAR(500)), referrer (VARCHAR(500)), utm_source (VARCHAR(120)) ...` | CONSTRAINT fk_analytics_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL; CONSTRAINT fk_analytics_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL; INDEX idx_analytics_created_at (created_at); INDEX idx_analytics_event_name (event_name) |
| 16 | `analytics_daily_stats` | `schema.ts` | 9 | `date_key (DATE), pageviews (INT), visitors (INT), product_views (INT), product_clicks (INT), add_to_cart (INT), checkout_starts (INT), orders_completed (INT), revenue (DECIMAL(12)` | PRIMARY KEY |
| 17 | `analytics_product_stats` | `schema.ts` | 8 | `product_id (INT), impressions (INT), clicks (INT), detail_views (INT), add_to_cart (INT), purchases (INT), revenue (DECIMAL(12), updated_at (TIMESTAMP)` | CONSTRAINT fk_analytics_product_stats_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE |
| 18 | `reviews` | `schema.ts` | 11 | `id (INT), user_id (INT), product_id (INT), order_id (INT), rating (INT), comment (TEXT), status (VARCHAR(40)), admin_reply (TEXT), replied_at (DATETIME), created_at (TIMESTAMP) ...` | CONSTRAINT fk_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; UNIQUE KEY uq_reviews_user_product_order (user_id, product_id, order_id) |
| 19 | `posts` | `schema.ts` | 8 | `id (INT), user_id (INT), content (TEXT), status (VARCHAR(40)), like_count (INT), comment_count (INT), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | CONSTRAINT fk_posts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE |
| 20 | `post_comments` | `schema.ts` | 8 | `id (INT), post_id (INT), user_id (INT), parent_id (INT), content (TEXT), status (VARCHAR(40)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | CONSTRAINT fk_post_comments_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE; CONSTRAINT fk_post_comments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE |
| 21 | `post_likes` | `schema.ts` | 4 | `id (INT), post_id (INT), user_id (INT), created_at (TIMESTAMP)` | CONSTRAINT fk_post_likes_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE; CONSTRAINT fk_post_likes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; UNIQUE KEY uq_post_likes_post_user (post_id, user_id) |
| 22 | `banners` | `schema.ts` | 8 | `id (INT), image_url (TEXT), link_url (TEXT), title (VARCHAR(255)), sort_order (INT), status (VARCHAR(40)), created_at (TIMESTAMP), updated_at (TIMESTAMP)` | PRIMARY KEY |
| 23 | `ai_product_knowledge` | `migrations.ts` | 18 | `product_id (INT), slug (VARCHAR(190)), status (VARCHAR(30)), in_stock (TINYINT(1)), on_sale (TINYINT(1)), effective_price (DECIMAL(12), discount_percent (DECIMAL(5), average_rating (DECIMAL(3), sold_count (INT), category_names (VARCHAR(500)) ...` | CONSTRAINT fk_ai_knowledge_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE; FULLTEXT KEY ft_ai_knowledge_search (search_text); INDEX idx_ai_knowledge_filter (status, in_stock, on_sale, effective_price) |
| 24 | `schema_migrations` | `migrations.ts` | 2 | `version (VARCHAR(100)), applied_at (TIMESTAMP)` | PRIMARY KEY |
| 25 | `payment_transactions` | `migrations.ts` | 12 | `id (INT), order_id (INT), gateway (VARCHAR(50)), transaction_code (VARCHAR(120)), amount (DECIMAL(12), order_paid_total (DECIMAL(12), content (TEXT), bank_account (VARCHAR(50)), status (VARCHAR(40)), note (TEXT) ...` | CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT; UNIQUE KEY uq_transaction_code (transaction_code); INDEX idx_payment_status (status) |
| 26 | `system_settings` | `migrations.ts` | 6 | `setting_key (VARCHAR(100)), setting_value (TEXT), setting_group (VARCHAR(50)), is_public (TINYINT(1)), description (VARCHAR(255)), updated_at (TIMESTAMP)` | PRIMARY KEY |
| 27 | `settings_audit_logs` | `migrations.ts` | 7 | `id (INT), admin_id (INT), setting_key (VARCHAR(100)), old_value (TEXT), new_value (TEXT), ip_address (VARCHAR(80)), created_at (TIMESTAMP)` | CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE RESTRICT; INDEX idx_settings_audit_key (setting_key); INDEX idx_settings_audit_created (created_at) |
| 28 | `user_sessions` | `migrations.ts` | 7 | `id (BIGINT), session_id (VARCHAR(64)), user_id (INT), ip_hash (VARCHAR(128)), user_agent (VARCHAR(255)), expires_at (DATETIME), created_at (TIMESTAMP)` | CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; UNIQUE KEY uq_user_sessions_sid (session_id); INDEX idx_user_sessions_user (user_id, expires_at) |
| 29 | `password_reset_sessions` | `migrations.ts` | 15 | `id (BIGINT), public_session_id (VARCHAR(64)), user_id (INT), client_binding_hash (VARCHAR(128)), link_token_hash (VARCHAR(128)), otp_code_hash (VARCHAR(128)), grant_token_hash (VARCHAR(128)), status (VARCHAR(24)), attempt_count (INT), ip_hash (VARCHAR(128)) ...` | CONSTRAINT fk_pwd_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; UNIQUE KEY uq_pwd_reset_public_sid (public_session_id); INDEX idx_pwd_reset_user_status (user_id, status, created_at) |
| 30 | `wallet_deposits` | `migrations.ts` | 12 | `id (BIGINT), user_id (INT), deposit_code (VARCHAR(64)), amount_vnd (BIGINT), gateway (VARCHAR(32)), gateway_status (VARCHAR(32)), status (VARCHAR(24)), description (VARCHAR(255)), raw_payload (LONGTEXT), credited_at (DATETIME) ...` | CONSTRAINT fk_wallet_deposits_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE; UNIQUE KEY uq_wallet_deposits_code (deposit_code); INDEX idx_wallet_deposits_user_created (user_id, created_at) |
