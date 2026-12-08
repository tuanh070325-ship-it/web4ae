# BẢN KẾ HOẠCH NÂNG CẤP HỆ THỐNG AKIBACORE (SENIOR PRODUCTION BLUEPRINT v5.0)

> **Dự án**: AkibaCore E-Commerce Platform (NestJS Backend + Next.js 16 Client-Shell SPA / Tailwind CSS)  
> **Phiên bản tài liệu**: 5.0 (Bản đặc tả kỹ thuật hoàn chỉnh cuối cùng - Production Ready)  
> **Tiêu chuẩn kỹ thuật**: Tuân thủ triệt để `CLAUDE.md`, `AGENTS.md`, Clean Architecture, Financial State-Machine Idempotency & Zero Spaghetti Code.

---

## 1. TỔNG QUAN YÊU CẦU & THAY ĐỔI CỐT LÕI (CHANGELOG v5.0)

Bản kế hoạch v5.0 khắc phục toàn bộ các lỗi tiềm tàng được chỉ ra trong Senior Audit:

1. **Sửa Lỗi Ghi Đè Trạng Thái Đơn Hàng Tại Webhook (Payment State-Machine Guard)**:
   - **Guard Điều Kiện Trạng Thái**: Chỉ cho phép chuyển `orders.status = 'PROCESSING'` khi đơn hàng đang ở trạng thái `PENDING_PAYMENT`.
   - **Xử lý Chuyển Trùng / Thừa Tiền Khi Đơn Đã Giao**: Nếu đơn hàng đã ở trạng thái `PROCESSING`, `SHIPPED`, `COMPLETED` hoặc `CANCELLED`, hệ thống **tuyệt đối không kéo ngược trạng thái đơn về PROCESSING**. Giao dịch được ghi nhận là `DUPLICATE_PAYMENT` (hoặc `EXPIRED_PAYMENT`), giữ nguyên trạng thái đơn hàng và đưa vào hàng đợi đối soát hoàn tiền của Admin.
   - **Xác Thực Payload SePay Toàn Diện**:
     - Bỏ qua giao dịch nếu `transferType !== 'in'` (SePay có cả webhook tiền ra).
     - Bắt buộc kiểm tra `accountNumber` trùng khớp với số tài khoản cấu hình của shop (`process.env.VIETQR_ACCOUNT_NO`).
     - Kiểm tra đơn hàng có `payment_method === 'VIETQR'`.
     - **Sửa Lỗi Crash `timingSafeEqual`**: Chuỗi Secret và Header được băm qua SHA-256 (`crypto.createHash('sha256')`) trước khi so sánh, triệt tiêu lỗi ném ngoại lệ `TypeError: Input buffers must have the same length` khi token sai độ dài.
     - Sử dụng đúng định dạng header của SePay: `Authorization: Apikey <API_KEY>`.
2. **Bảo Vệ Đơn Thanh Toán Một Phần Khỏi Bị Cron Hủy Oan (Partial Payment Safety)**:
   - Khi phát sinh giao dịch chuyển thiếu hợp lệ (`UNDERPAID`), đơn chuyển sang `PARTIALLY_PAID` và trường `expires_at` được **tự động gia hạn thêm 15 phút** tính từ thời điểm nhận tiền để khách có thời gian chuyển tiếp phần còn thiếu.
   - **Sửa Lỗi Cron Hủy Hàng Loạt**: Cron Job không chạy update mù mà sử dụng `SELECT id, order_code FROM orders WHERE status = 'PENDING_PAYMENT' AND payment_status = 'UNPAID' AND expires_at < NOW() FOR UPDATE SKIP LOCKED`. Duyệt từng đơn, cập nhật `CANCELLED` và hoàn trả tồn kho chính xác trong cùng transaction. Các đơn `PARTIALLY_PAID` quá hạn gia hạn sẽ được chuyển sang hàng đợi `MANUAL_REVIEW` để nhân viên CSKH liên hệ, không tự động hủy làm mất dấu tiền.
   - **Sinh QR Theo Số Tiền Còn Thiếu**: Endpoint `/payments/vietqr/:id` và giao diện tính toán lại số tiền còn thiếu: `remaining_amount = Math.max(0, final_amount - order_paid_total)` để khách quét mã trả đúng phần còn lại.
3. **Ràng Buộc Chặt Chẽ Signed Quote Với Giỏ Hàng Và Địa Chỉ (Anti-Tampering Quote)**:
   - Token báo giá `quote_token` (ký HMAC-SHA256) chứa đầy đủ: `receiver_province`, `receiver_district`, `total_weight`, `shipping_fee`, `payment_method`, `expires_at`.
   - Khi chốt đơn tại `/orders/checkout`, Backend kiểm tra:
     - `quote.receiver_province === body.shipping_province_code`
     - `quote.receiver_district === body.shipping_district_code`
     - `quote.total_weight === recalculated_cart_weight` (tính lại từ DB)
     - `quote.payment_method === body.payment_method`
   - Nếu có bất kỳ sự thay đổi nào về giỏ hàng, địa chỉ hoặc hình thức thanh toán, Backend từ chối với lỗi `400 Bad Request: Shipping quote invalid or expired`.
4. **Dữ Liệu Hành Chính GSO Chuẩn Hóa & Cơ Chế Mapping ViettelPost**:
   - Sử dụng dataset chuẩn Tổng cục Thống kê (GSO) phiên bản mới nhất, hỗ trợ linh hoạt cả **mô hình 3 cấp (Tỉnh -> Huyện -> Xã)** lẫn **mô hình 2 cấp (Tỉnh -> Xã, bỏ cấp huyện)**. Các trường `shipping_district_*` là nullable.
   - Bảng ánh xạ `viettelpost-gso-mapping.json` được sinh tự động bằng script `scripts/sync-viettelpost-categories.ts` gọi trực tiếp danh mục từ ViettelPost API, có lưu version và checksum. Ghi nhận rủi ro ViettelPost cập nhật danh mục chậm sau các đợt sáp nhập địa giới.
5. **Thống Nhất Cơ Chế Migration Idempotent Toàn Hệ Thống**:
   - Xóa bỏ toàn bộ các câu lệnh DDL rời rạc. 100% thay đổi cấu trúc bảng được đặt trong `src/db/migrations/` và quản lý qua bảng `schema_migrations`.
   - Sử dụng khóa phân tán `SELECT GET_LOCK('akibacore_migration_lock', 10)` để đảm bảo nhiều instance khởi động cùng lúc không bao giờ chạy đúp migration.
   - Bổ sung đầy đủ các cột nền: `products.weight_gram` (mặc định 350g), `products.length_cm`, `products.width_cm`, `products.height_cm`, `orders.cancel_reason`, các giá trị enum `PENDING_PAYMENT`, `PARTIALLY_PAID`. Dùng nháy đơn chuẩn SQL `'COD'`.
6. **Bảo Mật Thực Thụ & Loại Bỏ Hai Nguồn Chân Lý**:
   - Tài khoản nhận tiền VietQR (`VIETQR_BANK_ID`, `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME`) chỉ nằm trong `.env`. Bỏ tính năng ghi đè trong DB để triệt tiêu bề mặt tấn công.
   - Khóa ngoại `settings_audit_logs.admin_id` sử dụng `ON DELETE RESTRICT` (không xóa nhật ký kiểm toán).
   - Đổi tên cột `accumulated` thành **`order_paid_total`** để tránh nhầm lẫn với số dư tài khoản của SePay.
   - Ứng dụng **Fail-Fast** khi khởi động: Nếu `NODE_ENV=production` mà secret vẫn mang giá trị mặc định thì dừng tiến trình ngay lập tức. Cờ `SHIPPING_FEATURE_VIETTELPOST` mặc định là `false`.
7. **Kiểm Thử Tự Động Thực Thụ & Khử FOUC**:
   - Chuyển `mock-webhook.ts` thành bộ kiểm thử E2E Jest chạy trên MySQL thật (`tests/e2e/payments-webhook.spec.ts`).
   - Ghi rõ: Baseline Phase 0 chỉ đối chiếu Dark mode (trạng thái hiện tại). Light mode sẽ được nghiệm thu thủ công và tạo baseline mới khi hoàn thành Phase 6. Thêm `suppressHydrationWarning` trên thẻ `<html>`.

---

## 2. BẢNG MA TRẬN RỦI RO & GIẢI PHÁP KỸ THUẬT (PRODUCTION RISK REGISTER)

| Rủi ro Kỹ thuật / Nghiệp vụ | Mức độ | Hậu quả nếu không xử lý | Giải pháp Kiến trúc chuẩn Senior |
| :--- | :---: | :--- | :--- |
| **Ghi đè trạng thái đơn đã SHIPPED/DELIVERED** | 🔴 Nghiêm trọng | Khách chuyển trùng tiền kéo ngược đơn hàng đã giao về `PROCESSING`, gây giao trùng đơn. | State-Machine Guard: Chỉ chuyển `PROCESSING` nếu đơn đang `PENDING_PAYMENT`. Các trạng thái khác ghi `DUPLICATE_PAYMENT` và đưa vào hàng đợi hoàn tiền. |
| **Đơn trả một phần bị Cron hủy oan** | 🔴 Nghiêm trọng | Khách đã chuyển 100k/150k nhưng sau 15 phút đơn bị hủy, mất dấu tiền của khách. | Khi nhận tiền thiếu (`UNDERPAID`), tự động gia hạn `expires_at` thêm 15 phút. Cron chỉ quét đơn `payment_status = 'UNPAID'`. Đơn `PARTIALLY_PAID` chuyển cho CSKH xử lý. |
| **Hacker đổi giỏ hàng hoặc địa chỉ giữ nguyên phí ship cũ** | 🔴 Nghiêm trọng | Khách lấy cước 1 cuốn đi Hà Nội (22k), đổi sang 10 cuốn đi Cà Mau vẫn được tính 22k. | Bắt buộc verify `quote_token`: So khớp `receiver_province`, `receiver_district`, và `total_weight` (tính lại từ DB). Bất kỳ sai lệch nào đều từ chối đơn hàng. |
| **Crash 500 do `timingSafeEqual` lệch độ dài** | 🔴 Nghiêm trọng | Token gửi lên sai độ dài làm crash unhandled exception thay vì trả 401 Unauthorized. | Băm cả 2 chuỗi bằng SHA-256 trước khi so sánh bằng `crypto.timingSafeEqual` (đảm bảo luôn cùng 32 bytes). |
| **SePay bắn webhook tiền ra (out) hoặc sai số tài khoản** | 🔴 Nghiêm trọng | Xử lý nhầm giao dịch chuyển tiền đi của shop hoặc tiền chuyển vào tài khoản cá nhân khác. | Guard nghiêm ngặt: `transferType === 'in'` và `accountNumber === process.env.VIETQR_ACCOUNT_NO`. Bỏ qua mọi giao dịch không thỏa mãn. |
| **API ViettelPost nghẽn làm chậm Checkout** | 🟠 Cao | Màn hình Checkout chờ lâu làm khách bỏ đơn. | Áp dụng **Circuit Breaker** (ngắt sau 3 lỗi liên tiếp) + **Timeout 2500ms** + **Fallback Zone Matrix nội bộ**. Thời gian chốt đơn luôn < 50ms nhờ Signed Quote. |
| **Nhiều instance chạy Migration đồng thời** | 🟠 Cao | Xung đột DDL làm hỏng cấu trúc database khi auto-scale. | Khóa toàn cục MySQL: `SELECT GET_LOCK('akibacore_migration_lock', 10)` trước khi chạy migration và giải phóng sau khi hoàn tất. |

---

## 3. BẢNG TIẾN ĐỘ, ƯỚC LƯỢNG THỜI GIAN & THỜI GIAN CHỜ BÊN THỨ 3 (ESTIMATES & LEAD TIME)

| Giai đoạn (Phase) | Ước lượng Dev | Phụ thuộc bên ngoài & Thời gian chờ (Lead Time) |
| :--- | :---: | :--- |
| **Phase 0: Baseline Visual & Test Env** | 1 ngày | Không phụ thuộc. |
| **Phase 1: Migration Engine & Env Setup** | 1 ngày | Không phụ thuộc. |
| **Phase 2: Locations GSO & Address Snapshot** | 2 ngày | Thu thập dataset GSO chính thức (sẵn có). |
| **Phase 3: VietQR EMVCo & SePay Webhook** | 3 ngày | **Lead time SePay**: Đăng ký tài khoản SePay và liên kết ngân hàng (3 - 5 ngày làm việc). Cần thực hiện ngay song song từ đầu. |
| **Phase 4: Shipping Engine & ViettelPost** | 3 ngày | **Lead time ViettelPost**: Đăng ký tài khoản đối tác ViettelPost Partner để lấy App Token (3 - 7 ngày làm việc). Hệ thống chạy Fallback Matrix trước. |
| **Phase 5: Settings & RBAC Audit Log** | 1.5 ngày | Không phụ thuộc. |
| **Phase 6: Dark Mode & Visual Verification** | 2 ngày | Không phụ thuộc. |
| **TỔNG CỘNG** | **13.5 ngày** | **Khuyến nghị**: Đăng ký ngay SePay và ViettelPost Partner ngay khi duyệt plan! |

---

## 4. LỘ TRÌNH 7 BƯỚC TRIỂN KHAI TOÀN DIỆN (ROADMAP OVERVIEW)

```text
+-----------------------------------------------------------------------------------------+
|                              LỘ TRÌNH TRIỂN KHAI NÂNG CẤP                               |
+-----------------------------------------------------------------------------------------+
|  PHASE 0: Khởi tạo Baseline Visual (Dark Mode) & Môi trường Test Chuẩn Hóa              |
|  - Chụp ảnh Baseline trên DB fixture cố định, mask dynamic elements, tắt animations     |
+-----------------------------------------------------------------------------------------+
|  PHASE 1: Nền tảng Di trú Idempotent (GET_LOCK) & Cấu hình Bảo mật (.env Fail-Fast)     |
|  - Bảng schema_migrations, Migration runner, Single Source of Truth cho Bank trong .env  |
+-----------------------------------------------------------------------------------------+
|  PHASE 2: Dữ liệu Đơn vị Hành chính VN GSO & Snapshot Địa chỉ Bất Biến                  |
|  - Dataset GSO 2/3 cấp linh hoạt, API Locations, Snapshot địa chỉ đơn hàng              |
+-----------------------------------------------------------------------------------------+
|  PHASE 3: Thanh toán VietQR EMVCo Sub-tag 08, SePay Webhook & Xử lý Cộng Dồn Tiền       |
|  - SePay Webhook Apikey, Cumulative Underpaid, Gia hạn expires_at, Cron SKIP LOCKED     |
+-----------------------------------------------------------------------------------------+
|  PHASE 4: Động cơ Vận chuyển, ViettelPost Adapter & Signed Quote Token                  |
|  - Kho gửi gốc mặc định, ViettelPost v2 + Circuit Breaker, Fallback Matrix, Quote HMAC   |
+-----------------------------------------------------------------------------------------+
|  PHASE 5: Hệ thống Cấu hình /settings, Phân quyền RBAC & Audit Log                      |
|  - Module Settings bảo mật (is_public=0), RBAC Admin, Audit Log ON DELETE RESTRICT      |
+-----------------------------------------------------------------------------------------+
|  PHASE 6: Dark/Light Mode Không FOUC & Visual Regression Verification                   |
|  - Inline anti-FOUC script, Semantic CSS tokens, Playwright toHaveScreenshot            |
+-----------------------------------------------------------------------------------------+
```
---

### 🟢 GIAI ĐOẠN 0: KHỞI TẠO BASELINE VISUAL (DARK MODE) & MÔI TRƯỜNG TEST CHUẨN HÓA

#### 1. Mục tiêu
Thiết lập bộ ảnh chụp Baseline chuẩn mực của hệ thống hiện tại trên môi trường dữ liệu cố định (Deterministic State) **TRƯỚC KHI** có bất kỳ chỉnh sửa nào.
*Lưu ý rõ ràng: Giai đoạn này chỉ thiết lập baseline cho Dark mode (theme hiện tại của hệ thống). Light mode sẽ được nghiệm thu thủ công và tạo baseline mới khi hoàn thành Phase 6.*

#### 2. Kế hoạch Thực hiện
1. **Chuẩn hóa Fixture Dữ liệu**:
   - Chạy lệnh seed demo xác định: `npm --prefix shopanime_be run db:seed:demo` để cố định IDs, slug `chainsaw-man-vol-1`, và tài khoản admin.
2. **Cài đặt & Cấu hình Playwright**:
   - `npm --prefix shopanime_fe i -D @playwright/test`.
   - Tạo file `playwright.config.ts`:
     - Định cấu hình viewports: Desktop (1440x900) và Mobile (390x844).
     - Thiết lập cờ `testIdAttribute: 'data-testid'`.
3. **Kịch bản Chụp Baseline (`tests/visual/baseline.spec.ts`)**:
   - Đăng nhập tài khoản Admin mẫu để lưu trữ `storageState` phục vụ chụp view `/admin`.
   - Chèn CSS vô hiệu hóa animation toàn cục:
     ```css
     *, *::before, *::after {
       transition: none !important;
       animation: none !important;
     }
     ```
   - Mask các thành phần biến động động: Timestamp, Countdown timer, Carousel ngẫu nhiên.
   - Chụp và lưu trữ vào thư mục: `tests/visual/snapshots/baseline/dark/`.
   - Lệnh thực thi: `npm run test:visual:baseline`.

---

### 🟢 GIAI ĐOẠN 1: NỀN TẢNG DI TRÚ IDEMPOTENT (GET_LOCK) & CẤU HÌNH BẢO MẬT (.ENV FAIL-FAST)

#### 1. Mục tiêu
- Xây dựng cơ chế di trú database an toàn tuyệt đối có khóa phân tán MySQL (`GET_LOCK`).
- Đưa toàn bộ cấu hình tài khoản nhận tiền và kết nối hãng vận chuyển vào `.env` làm chuẩn, triệt tiêu hoàn toàn dependency ngược và bề mặt tấn công tài khoản admin.
- Kiểm tra Fail-Fast khi khởi động ở môi trường Production.

#### 2. Thiết kế Migration Engine (`shopanime_be/src/db/migrations/`)
1. **Tạo bảng quản lý di trú**:
   ```sql
   CREATE TABLE IF NOT EXISTS schema_migrations (
     version VARCHAR(100) NOT NULL PRIMARY KEY,
     applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
   ```
2. **Cơ Chế Khóa Phân Tán MySQL (Distributed Lock)**:
   ```typescript
   export async function runAllMigrations(db: DatabaseExecutor) {
     const lock = await db.one<{ acquired: number }>('SELECT GET_LOCK("akibacore_migration_lock", 10) AS acquired');
     if (!lock?.acquired) {
       throw new Error('Failed to acquire migration lock. Another instance is migrating.');
     }
     try {
       await ensureMigrationTable(db);
       // Áp dụng từng migration theo thứ tự version
       await applyMigration(db, '001_core_order_fields', migration001);
       await applyMigration(db, '002_payment_transactions', migration002);
       await applyMigration(db, '003_shipping_and_quotes', migration003);
       await applyMigration(db, '004_settings_and_audit', migration004);
     } finally {
       await db.execute('SELECT RELEASE_LOCK("akibacore_migration_lock")');
     }
   }
   ```
3. **Nội Dung Migration 001 - Bổ Sung Cột Nền Tảng**:
   - `orders.payment_method`: `VARCHAR(40) NOT NULL DEFAULT 'COD'` (dùng nháy đơn chuẩn).
   - `orders.order_access_token`: `VARCHAR(64) NULL`.
   - `orders.expires_at`: `DATETIME NULL`.
   - `orders.cancel_reason`: `TEXT NULL`.
   - `orders.shipping_carrier`: `VARCHAR(50) NULL`.
   - `orders.shipping_quote_id`: `VARCHAR(128) NULL`.
   - `orders.is_shipping_fallback`: `TINYINT(1) NOT NULL DEFAULT 0`.
   - `products.weight_gram`: `INT NOT NULL DEFAULT 350`.
   - `products.length_cm`, `products.width_cm`, `products.height_cm`: `INT NOT NULL DEFAULT 15`.

#### 3. Bổ Sung Biến Môi Trường & Cơ Chế Fail-Fast (`src/common/env-validation.ts`)
```env
# VIETQR & BANKING CONFIGURATION (Single Source of Truth - Không bị ghi đè bởi DB)
VIETQR_BANK_ID=MB
VIETQR_ACCOUNT_NO=09012345678
VIETQR_ACCOUNT_NAME=AKIBACORE STORE
PAYMENT_WEBHOOK_SECRET=replace-with-complex-secret-min-32-chars

# SHIPPING CONFIGURATION (VIETTELPOST)
SHIPPING_FEATURE_VIETTELPOST=false # Mặc định false, chỉ bật khi có token thật
VIETTELPOST_API_BASE=https://partner.viettelpost.vn/v2
VIETTELPOST_TOKEN=placeholder-token
SHIPPING_SIGNING_KEY=replace-with-64-byte-hmac-key

# DEFAULT WAREHOUSE FULFILLMENT ORIGIN (YAGNI - 1 Kho Mặc Định)
DEFAULT_WAREHOUSE_NAME=Kho Tổng AkibaCore Cầu Giấy
DEFAULT_WAREHOUSE_PROVINCE_CODE=01
DEFAULT_WAREHOUSE_PROVINCE_NAME=Thành phố Hà Nội
DEFAULT_WAREHOUSE_DISTRICT_CODE=005
DEFAULT_WAREHOUSE_DISTRICT_NAME=Quận Cầu Giấy
DEFAULT_WAREHOUSE_WARD_CODE=00169
DEFAULT_WAREHOUSE_WARD_NAME=Phường Dịch Vọng
DEFAULT_WAREHOUSE_ADDRESS=Số 123 Đường Cầu Giấy, Hà Nội
DEFAULT_WAREHOUSE_PHONE=0901234567
```
*Logic Fail-Fast khi khởi động:*
Nếu `NODE_ENV=production` và `PAYMENT_WEBHOOK_SECRET` chứa từ khóa `replace-with` hoặc rỗng, ứng dụng lập tức `process.exit(1)` kèm thông báo lỗi cấu hình nghiêm trọng.

---

### 🟢 GIAI ĐOẠN 2: DỮ LIỆU ĐƠN VỊ HÀNH CHÍNH VN GSO & SNAPSHOT ĐỊA CHỈ BẤT BIẾN

#### 1. Mục tiêu
- Cung cấp dữ liệu Tỉnh/Thành -> Huyện/Xã chuẩn Tổng cục Thống kê (GSO).
- Hỗ trợ linh hoạt cả **mô hình 3 cấp** lẫn **mô hình 2 cấp** (địa phương sáp nhập bỏ cấp huyện, `district_*` là nullable).
- Lưu trữ địa chỉ trên đơn hàng dạng **Snapshot bất biến** đầy đủ mã code và tên text.

#### 2. Dữ liệu & Backend Work (`shopanime_be/src/locations/`)
1. **Dataset Chuẩn Hóa (`src/locations/data/gso-vn-divisions.json`)**:
   - Nguồn dữ liệu: Danh mục mã số các đơn vị hành chính Việt Nam do Tổng cục Thống kê (GSO) ban hành theo Quyết định 124/2004/QĐ-TTg và các Nghị quyết sắp xếp đơn vị hành chính của Ủy ban Thường vụ Quốc hội.
   - Cấu trúc:
     ```json
     [
       {
         "code": "01",
         "name": "Thành phố Hà Nội",
         "has_districts": true,
         "districts": [
           {
             "code": "001",
             "name": "Quận Ba Đình",
             "wards": [{ "code": "00001", "name": "Phường Phúc Xá" }]
           }
         ]
       },
       {
         "code": "34",
         "name": "Tỉnh Mới Tinh Gọn",
         "has_districts": false,
         "wards": [{ "code": "34001", "name": "Phường Trung Tâm" }]
       }
     ]
     ```
2. **Locations Service & Controller (`src/locations/`)**:
   - `GET /api/locations/provinces`: Danh sách Tỉnh/Thành phố.
   - `GET /api/locations/districts?province_code=...`: Danh sách Quận/Huyện (chỉ khi `has_districts = true`).
   - `GET /api/locations/wards?province_code=...&district_code=...`: Danh sách Phường/Xã (nếu không có cấp huyện, chỉ cần `province_code`).
3. **Snapshot Bất Biến Trên Đơn Hàng (`src/orders/orders.service.ts`)**:
   - Migration 002 bổ sung các trường snapshot:
     - `shipping_province_code VARCHAR(20) NULL`
     - `shipping_province_name VARCHAR(120) NULL`
     - `shipping_district_code VARCHAR(20) NULL` (nullable)
     - `shipping_district_name VARCHAR(120) NULL` (nullable)
     - `shipping_ward_code VARCHAR(20) NULL`
     - `shipping_ward_name VARCHAR(120) NULL`
   - Đơn hàng cũ chưa có trường này vẫn đọc bình thường qua trường text `shipping_address_line` và `shipping_city` hiện tại.

#### 3. Frontend Component (`shopanime_fe/src/components/checkout/LocationSelector.tsx`)
- Tự động kiểm tra cờ `has_districts`: Nếu tỉnh không có cấp huyện -> tự động ẩn dropdown Quận/Huyện và load thẳng Phường/Xã.
- Đồng bộ mượt mà dữ liệu đã chọn sang Checkout Form.

---

### 🟢 GIAI ĐOẠN 3: THANH TOÁN VIETQR EMVCO SUB-TAG 08, SEPAY WEBHOOK & XỬ LÝ CỘNG DỒN TIỀN (REVENUE CORE)

#### 1. Mục tiêu
- Sinh chuỗi EMVCo Text chuẩn NAPAS (Nội dung chuyển khoản nằm tại **Sub-tag 08 bên trong Tag 62**).
- Khử IDOR 100% bằng `order_access_token`.
- Xử lý Webhook SePay chuẩn Idempotent, không race condition, **cộng dồn tiền khi khách chuyển nhiều lần**, **bảo vệ trạng thái đơn đã giao không bị ghi đè**.
- Cron job `SKIP LOCKED` tự động hủy đơn hết hạn và nhả tồn kho. Tự động gia hạn 15 phút cho đơn `PARTIALLY_PAID`.

#### 2. Database Schema (`shopanime_be/src/db/migrations/002_payment_transactions.ts`)
```sql
CREATE TABLE IF NOT EXISTS payment_transactions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NULL,
  gateway VARCHAR(50) NOT NULL DEFAULT 'SEPAY',
  transaction_code VARCHAR(120) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  order_paid_total DECIMAL(12,2) NOT NULL DEFAULT 0, -- Đổi tên từ accumulated tránh nhầm số dư SePay
  content TEXT NULL,
  bank_account VARCHAR(50) NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'MATCHED',
  -- Status enum: MATCHED, UNDERPAID, OVERPAID, EXPIRED_PAYMENT, ORPHAN_PAYMENT, DUPLICATE_PAYMENT, MANUAL_RESOLVED
  note TEXT NULL,
  raw_payload JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_transaction_code (transaction_code),
  INDEX idx_payment_status (status),
  INDEX idx_payment_order (order_id),
  CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

#### 3. Chuẩn Hóa Chuỗi EMVCo VietQR (`src/payments/vietqr.service.ts`)
- **Đặc tả Tag 62 & Sub-tag 08 chuẩn EMVCo**:
  ```typescript
  // Tag 62 (Additional Data Field Template) -> Sub-tag 08 (Purpose of Transaction)
  const memo = `AKB${order.id}`;
  const subTag08 = `08${String(memo.length).padStart(2, '0')}${memo}`;
  const tag62 = `62${String(subTag08.length).padStart(2, '0')}${subTag08}`;
  ```
- **Sinh QR Theo Số Tiền Còn Thiếu**:
  - Khi đơn hàng đang ở trạng thái `PARTIALLY_PAID`, API tính toán:
    `const remainingAmount = Math.max(0, Math.round(Number(order.final_amount) - Number(orderPaidTotal)));`
  - Mã QR tự động điền đúng `remainingAmount` để khách chỉ quét trả phần còn thiếu.
- **Thuật toán Checksum CRC16-CCITT**:
  - Đa thức `0x1021`, giá trị khởi tạo `0xFFFF`. Có unit test kiểm tra test vector chuẩn `123456789` -> `0x29B1`.

#### 4. Webhook SePay & Xử Lý Giao Dịch An Toàn Tuyệt Đối (`src/payments/payments.service.ts`)
- **Xác thực Header `Apikey` & Chống Crash `timingSafeEqual`**:
  ```typescript
  const authHeader = req.headers['authorization'] || '';
  const expectedApiKey = process.env.PAYMENT_WEBHOOK_SECRET || '';
  // Băm SHA-256 cả 2 chuỗi trước khi so sánh -> Luôn luôn cùng độ dài 32 bytes!
  const hashActual = crypto.createHash('sha256').update(authHeader).digest();
  const hashExpected = crypto.createHash('sha256').update(`Apikey ${expectedApiKey}`).digest();
  if (!crypto.timingSafeEqual(hashActual, hashExpected)) {
    throw new UnauthorizedException('Invalid Webhook Secret');
  }
  ```
- **Lọc Giao Dịch Hợp Lệ**:
  - Nếu `payload.transferType !== 'in'` -> Bỏ qua, trả HTTP 200 `{ success: true, message: 'Ignored transfer out' }`.
  - Nếu `payload.accountNumber !== process.env.VIETQR_ACCOUNT_NO` -> Bỏ qua, trả HTTP 200 `{ success: true, message: 'Ignored account mismatch' }`.
- **Transaction & Concurrency Guard**:
  ```typescript
  await this.db.transaction(async (tx) => {
    // 1. Ghi log giao dịch ngay để chiếm lock UNIQUE(transaction_code)
    // Nếu trùng mã -> throw DuplicateKey -> Trả HTTP 200 { success: true, message: 'Already processed' }

    // 2. Parse mã đơn từ payload.code hoặc regex /\bAKB(\d+)\b/i từ content
    // Nếu không có orderId -> Cập nhật status = 'ORPHAN_PAYMENT' -> Alert Admin -> Return 200.

    // 3. Khóa bản ghi đơn hàng
    const order = await tx.one('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
    if (!order || order.payment_method !== 'VIETQR') {
      await tx.execute('UPDATE payment_transactions SET status = "ORPHAN_PAYMENT" WHERE id = ?', [transId]);
      return;
    }

    // 4. GUARD TRẠNG THÁI ĐƠN HÀNG ĐÃ XỬ LÝ (CHỐNG GHI ĐÈ TRẠNG THÁI)
    if (order.status === 'CANCELLED') {
      await tx.execute('UPDATE payment_transactions SET status = "EXPIRED_PAYMENT" WHERE id = ?', [transId]);
      return;
    }
    if (['PROCESSING', 'SHIPPED', 'COMPLETED'].includes(order.status)) {
      // Đơn đã thanh toán và đang giao/đã giao -> Khách chuyển thừa/chuyển trùng lần 2
      await tx.execute('UPDATE payment_transactions SET status = "DUPLICATE_PAYMENT", note = "Received payment after order was already processed" WHERE id = ?', [transId]);
      // TUYỆT ĐỐI KHÔNG SỬA order.status, giữ nguyên trạng thái SHIPPED/COMPLETED!
      return;
    }

    // 5. TÍNH CỘNG DỒN TẤT CẢ TIỀN ĐÃ NHẬN
    const pastPaidRow = await tx.one<{ total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions WHERE order_id = ? AND status IN ("MATCHED", "UNDERPAID", "OVERPAID") AND id != ?',
      [orderId, transId]
    );
    const accumulatedPrior = Number(pastPaidRow?.total || 0);
    const currentTransfer = Math.round(Number(payload.transferAmount || payload.amount || 0));
    const totalAccumulated = accumulatedPrior + currentTransfer;
    const requiredAmount = Math.round(Number(order.final_amount));

    await tx.execute('UPDATE payment_transactions SET order_paid_total = ? WHERE id = ?', [totalAccumulated, transId]);

    if (totalAccumulated >= requiredAmount) {
      // Đủ tiền (Khớp hoặc Thừa) -> CHỈ CẬP NHẬT KHI ĐANG PENDING_PAYMENT
      const transStatus = totalAccumulated > requiredAmount ? 'OVERPAID' : 'MATCHED';
      await tx.execute('UPDATE payment_transactions SET status = ? WHERE id = ?', [transStatus, transId]);
      await tx.execute('UPDATE orders SET payment_status = "PAID", status = "PROCESSING" WHERE id = ?', [orderId]);
    } else {
      // Vẫn thiếu tiền -> Cập nhật UNDERPAID và GIA HẠN THÊM 15 PHÚT
      await tx.execute('UPDATE payment_transactions SET status = "UNDERPAID" WHERE id = ?', [transId]);
      await tx.execute(
        'UPDATE orders SET payment_status = "PARTIALLY_PAID", expires_at = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?',
        [orderId]
      );
    }
  });
  ```

#### 5. Cron Job Hủy Đơn SKIP LOCKED (`src/orders/orders-cleanup.service.ts`)
- Chạy mỗi 1 phút:
  ```typescript
  await this.db.transaction(async (tx) => {
    // CHỈ QUÉT ĐƠN UNPAID QUÁ HẠN (Loại trừ PARTIALLY_PAID)
    const expiredOrders = await tx.query<{ id: number; order_code: string }>(
      `SELECT id, order_code FROM orders 
       WHERE status = 'PENDING_PAYMENT' AND payment_status = 'UNPAID' AND expires_at < NOW() 
       FOR UPDATE SKIP LOCKED`
    );
    for (const order of expiredOrders) {
      await tx.execute('UPDATE orders SET status = "CANCELLED", cancel_reason = "Payment timeout (15 mins)" WHERE id = ?', [order.id]);
      // Hoàn trả tồn kho tương ứng cho sản phẩm
      const items = await tx.query<{ product_id: number; quantity: number }>('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of items) {
        await tx.execute('UPDATE products SET stock_quantity = stock_quantity + ?, sold_count = sold_count - ? WHERE id = ?', [item.quantity, item.quantity, item.product_id]);
      }
    }
  });
  ```

#### 6. Frontend VietQR Rendering (100% Offline)
- Thư viện `qrcode`: Component `VietQrCanvas.tsx` vẽ trực tiếp mã QR chuẩn từ chuỗi EMVCo payload lên Canvas/SVG. Hoàn toàn không phụ thuộc dịch vụ ảnh bên ngoài.
- Polling 2s với `order_access_token`. Khi đơn chuyển `PAID`: Bật Global Toast xanh -> Âm thanh chúc mừng -> Tự chuyển trang chi tiết đơn.
- Hỗ trợ nút "Thanh toán lại" tại `OrderDetail.tsx` nếu đơn còn trong hạn `expires_at`.
---

### 🟢 GIAI ĐOẠN 4: ĐỘNG CƠ VẬN CHUYỂN, VIETTELPOST ADAPTER & SIGNED QUOTE TOKEN

#### 1. Mục tiêu
- Cấu hình **1 Kho Hàng Gửi Mặc Định** (YAGNI - Không over-engineer đa kho khi thực tế chỉ có 1 kho).
- Tích hợp API **ViettelPost v2** (`POST /v2/order/getPrice`) có cơ chế **Circuit Breaker** (ngắt sau 3 lỗi liên tiếp trong 60s).
- Cơ chế **Signed Quote Token (HMAC-SHA256)**: Ràng buộc chặt chẽ với trọng lượng giỏ hàng, địa chỉ nhận và phương thức thanh toán. Chốt đơn tức thì không cần gọi lại API ViettelPost lần thứ hai.
- Bảng cước **Fallback Zone Matrix nội bộ**: Đảm bảo 100% khách hàng không bị treo Checkout nếu ViettelPost mất mạng hoặc chưa cấu hình token.

#### 2. Kiến Trúc Adapter & Circuit Breaker (`src/shipping/`)
1. **ViettelPost Mapping Script & Dictionary (`scripts/sync-viettelpost-categories.ts`)**:
   - Tự động sinh `src/shipping/data/viettelpost-gso-mapping.json` bằng script gọi trực tiếp danh mục từ API ViettelPost (`/v2/categories/listProvince`, `/v2/categories/listDistrict`). Ghi rõ version và checksum.
   - Quản lý vòng đời ViettelPost Token: Tự động refresh khi hết hạn.
2. **Circuit Breaker Implementation (`src/shipping/circuit-breaker.ts`)**:
   - Quản lý 3 trạng thái: `CLOSED` (bình thường), `OPEN` (ngắt mạch sau 3 lỗi/timeout liên tiếp > 2.5s), `HALF_OPEN` (thử nghiệm lại sau 60s).
   - Khi trạng thái là `OPEN`: Lập tức trả về kết quả từ **Fallback Zone Matrix nội bộ** (< 2ms), không lãng phí 2.5s chờ timeout.
   - Gửi cảnh báo về kênh Telegram/Structured Error Logger khi tỷ lệ fallback vượt ngưỡng 10%.
3. **Fallback Zone Matrix Nội Bộ (`src/shipping/carriers/internal-matrix.service.ts`)**:
   - Tính toán dựa trên địa giới hành chính GSO:
     - **Nội thành (Cùng Tỉnh/Thành)**: `22.000 đ` (1-2 ngày).
     - **Cùng Miền (Bắc - Bắc hoặc Nam - Nam)**: `30.000 đ` (2-3 ngày).
     - **Liên Miền (Bắc - Nam)**: `38.000 đ` (3-4 ngày).
     - Phụ phí trọng lượng: Mỗi 500g vượt mức 1000g cộng thêm `5.000 đ`.
     - Phụ phí COD: Thu hộ COD cộng thêm `10.000 đ` nếu `payment_method = 'COD'`. Miễn phí phụ phí COD nếu `payment_method = 'VIETQR'`.

#### 3. Cơ Chế Báo Giá Ký Số Ràng Buộc Toàn Diện (Signed Quote Token)
1. **Endpoint Báo Giá (`POST /api/shipping/calculate-fee`)**:
   - Rate limit theo IP (30 req/min) tránh spam.
   - Backend tự truy vấn Database lấy trọng lượng thực của sản phẩm (`products.weight_gram`, mặc định 350g/cuốn nếu null), **tuyệt đối không tin trọng lượng hoặc giá do client gửi lên**.
   - Tính phí qua ViettelPost hoặc Fallback Matrix -> Tạo `quote_token`:
     ```typescript
     const quoteData = {
       warehouse_code: defaultWarehouse.code,
       receiver_province: payload.province_code,
       receiver_district: payload.district_code || null,
       total_weight: calculatedWeight,
       shipping_fee: finalFee,
       payment_method: payload.payment_method || 'COD',
       carrier: selectedCarrier,
       is_fallback: isFallback,
       expires_at: Date.now() + 15 * 60 * 1000 // 15 phút
     };
     const signature = crypto.createHmac('sha256', process.env.SHIPPING_SIGNING_KEY).update(JSON.stringify(quoteData)).digest('hex');
     const quote_token = `${Buffer.from(JSON.stringify(quoteData)).toString('base64url')}.${signature}`;
     ```
2. **Khi Tạo Đơn Hàng (`POST /api/orders/checkout`) - Verify Chống Gian Lận**:
   - Client gửi kèm `quote_token`.
   - Backend giải mã và thẩm định 5 điều kiện bắt buộc:
     1. Chữ ký HMAC khớp 100% với `SHIPPING_SIGNING_KEY`.
     2. `Date.now() < quoteData.expires_at`.
     3. `quoteData.receiver_province === body.shipping_province_code`.
     4. `quoteData.receiver_district === (body.shipping_district_code || null)`.
     5. `quoteData.total_weight === currentCartRecalculatedWeight`.
     6. `quoteData.payment_method === body.payment_method`.
   - Nếu bất kỳ điều kiện nào sai lệch -> Ném `400 Bad Request: Shipping quote invalid or expired`.
   - Nếu hợp lệ: Áp dụng trực tiếp `quoteData.shipping_fee` vào đơn hàng trong < 50ms mà **không gọi lại API ViettelPost lần thứ hai**.
   - Ghi nhận vào đơn hàng: `shipping_carrier = quoteData.carrier`, `is_shipping_fallback = quoteData.is_fallback`, `shipping_quote_id = signature`.

#### 4. Frontend Checkout Integration (`src/views/Checkout.tsx`)
- Hook `useShippingFee`: Debounce 400ms gọi tính cước khi người dùng chọn xong Tỉnh/Thành và Quận/Huyện hoặc đổi phương thức thanh toán.
- Cập nhật số tiền động và thời gian giao hàng dự kiến (`ViettelPost Tiết Kiệm - 2-3 ngày`) lên `OrderSummary.tsx`.

---

### 🟢 GIAI ĐOẠN 5: HỆ THỐNG CẤU HÌNH /SETTINGS, PHÂN QUYỀN RBAC & AUDIT LOG

#### 1. Mục tiêu
- Cung cấp API quản lý cấu hình hệ thống an toàn, kiểm soát phân quyền chặt chẽ.
- Bảo mật tuyệt đối: `is_public` mặc định là `0`. Secret Webhook và Partner Tokens nằm hoàn toàn trong `.env`.
- Bắt buộc Audit Log với khóa ngoại `ON DELETE RESTRICT` đối với các thay đổi cấu hình nhạy cảm.

#### 2. Backend Implementation (`shopanime_be/src/settings/`)
1. **Database Schema (`src/db/migrations/004_settings_and_audit.ts`)**:
   ```sql
   CREATE TABLE IF NOT EXISTS system_settings (
     setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
     setting_value TEXT NULL,
     setting_group VARCHAR(50) NOT NULL DEFAULT 'SYSTEM',
     is_public TINYINT(1) NOT NULL DEFAULT 0,
     description VARCHAR(255) NULL,
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

   CREATE TABLE IF NOT EXISTS settings_audit_logs (
     id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
     admin_id INT UNSIGNED NOT NULL,
     setting_key VARCHAR(100) NOT NULL,
     old_value TEXT NULL,
     new_value TEXT NULL,
     ip_address VARCHAR(80) NULL,
     created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE RESTRICT
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
   ```
2. **Whitelist Danh Mục Public**:
   - Public keys (`is_public = 1`): `store_name`, `store_hotline`, `store_email`, `default_theme`.
   - Cấu hình tài khoản nhận tiền (`VIETQR_ACCOUNT_NO`...) **chỉ nằm trong .env**, không cho phép ghi đè qua DB để đảm bảo an toàn tuyệt đối.
3. **Phân Quyền RBAC & Cache Invalidation**:
   - `GET /api/settings`: Public (chỉ trả về key `is_public = 1`).
   - `GET /api/settings/admin` & `PUT /api/settings`: Bắt buộc role `ADMIN`.
   - Whitelist validation chặn mọi key lạ. Invalidate cache in-memory TTL 60s ngay khi cập nhật.

#### 3. Frontend Work (`shopanime_fe`)
- `src/views/AdminSettings.tsx`: Giao diện quản lý cấu hình cửa hàng, cấu hình bật/tắt tính năng ViettelPost, xem lịch sử Audit Log thay đổi.

---

### 🟢 GIAI ĐOẠN 6: DARK/LIGHT MODE KHÔNG FOUC & VISUAL REGRESSION VERIFICATION

#### 1. Mục tiêu
- Xây dựng hệ thống theme Dark/Light hoàn chỉnh, chuyển đổi mượt mà.
- Ngăn chặn hoàn toàn hiện tượng chớp nháy trắng (FOUC).
- Đối chiếu tự động với ảnh chụp Baseline (Phase 0) bằng Playwright `toHaveScreenshot` có phê duyệt cập nhật mốc Baseline theo từng Phase.

#### 2. Kỹ thuật Ngăn Chặn FOUC & Tokens Màu Semantic
1. **Inline Anti-FOUC Script (`shopanime_fe/src/app/layout.tsx`)**:
   - Thêm `suppressHydrationWarning` trên thẻ `<html>` và `<body>`.
   - Chèn đoạn mã JavaScript thuần tối ưu ngay trước thẻ `<body>`:
     ```html
     <script>
       (function() {
         try {
           var t = localStorage.getItem('akibacore_theme');
           var m = window.matchMedia('(prefers-color-scheme: dark)').matches;
           var isDark = t === 'dark' || (!t && m) || (t === 'system' && m);
           if (isDark) {
             document.documentElement.classList.add('dark');
           } else {
             document.documentElement.classList.remove('dark');
           }
         } catch(e) {}
       })();
     </script>
     ```
   - Nhờ script đồng bộ này, trình duyệt render đúng màu nền ngay khung hình đầu tiên trước khi React kịp hydrate, loại bỏ triệt để FOUC.
2. **Semantic CSS Tokens (`shopanime_fe/src/index.css`)**:
   - Khai báo biến CSS semantic cho `:root` và `.dark` (`--akiba-bg`, `--akiba-card`, `--akiba-text`, `--akiba-border`).
3. **Theme Component (`ThemeProvider.tsx` & `ThemeToggle.tsx`)**:
   - Nút bấm chuyển giao diện tiện lợi trên Navbar và Admin Header.

#### 3. Visual Regression Test Suite & Incremental Baseline Approval
- Tạo kịch bản: `tests/visual/regression.spec.ts`.
- Ngưỡng so sánh: `maxDiffPixelRatio: 0.002` (chính xác đến từng icon/nút bấm).
- Lệnh chạy kiểm thử: `npm run test:visual:regression`.
- **Quy trình Phê duyệt Baseline Hợp Lệ**:
  - Khi Phase 2 hoặc Phase 3 thay đổi giao diện Checkout hoặc Admin một cách hợp lệ, chạy lệnh:
    `npm run test:visual:approve` để cập nhật ảnh chuẩn mới, tránh việc báo động giả (False Positives).

---

## 4. BỘ TEST CASES TỰ ĐỘNG TOÀN DIỆN CHO WEBHOOK & VẬN CHUYỂN (JEST E2E)

Hệ thống bắt buộc vượt qua 10 kịch bản kiểm thử tự động với MySQL thực tế (`tests/e2e/payments-webhook.spec.ts`):

1. **Test Case 1 (Thanh toán Chuẩn Khớp 1 Lần)**:
   - Gửi webhook SePay Apikey đúng `order_id`, đúng tiền 150.000đ, `transferType: in`.
   - Kết quả: Đơn chuyển sang `PAID`, `PROCESSING`.
2. **Test Case 2 (Chuyển Thiếu Tiền - Underpaid Lần 1 & Gia Hạn 15 Phút)**:
   - Đơn 200.000đ, khách chuyển 100.000đ.
   - Kết quả: `payment_transactions.status = 'UNDERPAID'`, `order_paid_total = 100000`, đơn chuyển sang `PARTIALLY_PAID`, `expires_at` được gia hạn thêm 15 phút.
3. **Test Case 3 (Chuyển Bù Đủ Tiền - Cumulative Matched)**:
   - Khách chuyển tiếp 100.000đ cho đơn ở Test Case 2.
   - Kết quả: `payment_transactions.status = 'MATCHED'`, `order_paid_total = 200000`, đơn tự động chuyển sang `PAID` và `PROCESSING`.
4. **Test Case 4 (Đơn Đã SHIPPED Nhận Thêm Tiền Trùng)**:
   - Đơn đã `SHIPPED`, khách chuyển trùng một khoản tiền mới.
   - Kết quả: Ghi nhận `DUPLICATE_PAYMENT`, `orders.status` **vẫn giữ nguyên SHIPPED**, không bị kéo ngược về PROCESSING.
5. **Test Case 5 (Giao Dịch Tiền Ra - TransferType Out)**:
   - Webhook SePay gửi `transferType: 'out'`.
   - Kết quả: Backend bỏ qua ngay lập tức, trả HTTP 200, không ghi nhận thanh toán đơn hàng.
6. **Test Case 6 (Chống Replay Attack / Duplicate Concurrent Webhooks)**:
   - Bắn đồng thời 2 webhook có cùng `transaction_code` trong cùng 1 mili-giây.
   - Kết quả: 1 request thành công, 1 request dính Unique Key DB được bắt êm và trả về HTTP 200 Idempotent, không cập nhật trùng.
7. **Test Case 7 (Đua Lệnh Giữa Cron Hết Hạn và Webhook)**:
   - Webhook và Cron Job cùng gọi tới 1 đơn hàng hết hạn tại cùng thời điểm.
   - Kết quả: Khóa dòng `SELECT ... FOR UPDATE` đảm bảo tính nhất quán: Nếu Cron hủy trước -> Webhook ghi nhận `EXPIRED_PAYMENT`. Nếu Webhook nhận trước -> Cron bỏ qua.
8. **Test Case 8 (Sai Token Khác Độ Dài - TimingSafeEqual Safety)**:
   - Gửi webhook với Bearer token sai độ dài (ví dụ 10 ký tự thay vì 32 ký tự).
   - Kết quả: Trả về HTTP 401 Unauthorized êm thấm, không bị crash 500 do lỗi Buffer length.
9. **Test Case 9 (Gian Lận Sửa Giỏ Hàng Hoặc Địa Chỉ Khi Dùng Quote Token)**:
   - Client lấy quote 1 cuốn (22k), sau đó thêm 5 cuốn vào giỏ hoặc đổi địa chỉ khác nhưng vẫn gửi kèm `quote_token` cũ.
   - Kết quả: Backend phát hiện trọng lượng hoặc địa chỉ không khớp, từ chối tạo đơn với mã lỗi 400.
10. **Test Case 10 (Circuit Breaker ViettelPost & Fallback)**:
    - Giả lập 3 request liên tiếp ViettelPost bị lỗi -> Kích hoạt trạng thái `OPEN`, các request tiếp theo trả ngay kết quả Fallback Matrix trong < 2ms.

---

## 5. BẢNG TỔNG HỢP CÁC FILE TẠO MỚI & THAY ĐỔI

```text
[BACKEND - shopanime_be]
├── src/db/migrations/                             (MỚI: Thư mục chứa các migration versioned độc lập)
│   ├── 001_core_order_fields.ts
│   ├── 002_payment_transactions.ts
│   ├── 003_shipping_and_quotes.ts
│   └── 004_settings_and_audit.ts
├── src/db/migrations.ts                           (MỚI: Migration runner có MySQL GET_LOCK)
├── src/db/schema.ts                               (Sửa đổi: Gọi migration runner thống nhất)
├── src/common/env-validation.ts                   (MỚI: Kiểm tra fail-fast biến môi trường khi start)
├── src/orders/orders.service.ts                   (Sửa đổi: Thẩm định quote_token 6 điều kiện, snapshot GSO, order_token)
├── src/orders/orders-cleanup.service.ts           (MỚI: Cron job SKIP LOCKED hủy đơn UNPAID và nhả tồn kho)
├── src/payments/vietqr.service.ts                 (MỚI: Sinh chuỗi EMVCo Sub-tag 08, tính remainingAmount, CRC16 unit test)
├── src/payments/payments.service.ts               (MỚI: Webhook SePay Apikey, SHA256 timingSafeEqual, cộng dồn SUM, State guard)
├── src/payments/payments.controller.ts             (MỚI: API VietQR bảo mật token, Webhook không throttle, Admin đối soát)
├── src/payments/payments.module.ts                (MỚI: Module payments)
├── src/shipping/circuit-breaker.ts                (MỚI: Circuit breaker ngắt mạch khi API vận chuyển lỗi)
├── src/shipping/carriers/shipping-carrier.interface.ts (MỚI: Interface cổng vận chuyển)
├── src/shipping/carriers/viettelpost.service.ts   (MỚI: Adapter ViettelPost v2 timeout 2.5s & token manager)
├── src/shipping/carriers/internal-matrix.service.ts (MỚI: Bộ tính cước fallback ma trận địa giới nội bộ)
├── src/shipping/shipping.service.ts               (MỚI: Điều phối cước & tạo signed quote token HMAC-SHA256)
├── src/shipping/shipping.controller.ts            (MỚI: API calculate-fee rate-limited)
├── src/shipping/shipping.module.ts                (MỚI: Module shipping)
├── scripts/sync-viettelpost-categories.ts         (MỚI: Script sinh viettelpost-gso-mapping.json tự động từ API hãng)
├── src/shipping/data/viettelpost-gso-mapping.json (MỚI: Bảng mapping mã GSO sang ViettelPost IDs)
├── src/locations/data/gso-vn-divisions.json       (MỚI: Dataset chuẩn GSO hỗ trợ cả 2 cấp và 3 cấp)
├── src/locations/locations.service.ts             (MỚI: Service truy vấn tỉnh thành linh hoạt)
├── src/locations/locations.controller.ts          (MỚI: API locations)
├── src/locations/locations.module.ts              (MỚI: Module locations)
├── src/settings/settings.service.ts               (MỚI: Service đọc/ghi settings, RBAC, audit log ON DELETE RESTRICT, cache TTL)
├── src/settings/settings.controller.ts            (MỚI: API settings)
├── src/settings/settings.module.ts                (MỚI: Module settings)
├── src/app.module.ts                              (Sửa đổi: Đăng ký PaymentsModule, ShippingModule, LocationsModule, SettingsModule)
├── tests/e2e/payments-webhook.spec.ts             (MỚI: Test suite Jest E2E 10 kịch bản kiểm thử tự động)
├── API_DOCS.md                                    (Cập nhật tài liệu API specs đầy đủ)
└── database_schema.md                             (Cập nhật Schema specs)

[FRONTEND - shopanime_fe]
├── src/app/layout.tsx                             (Sửa đổi: Thêm inline anti-FOUC script, suppressHydrationWarning)
├── src/index.css                                  (Sửa đổi: Semantic CSS color tokens Dark & Light)
├── src/lib/types.ts                               (Sửa đổi: Types cho SignedQuote, VietQR, Locations, Settings, PaymentStatus)
├── src/lib/theme.ts                               (MỚI: Quản lý preference theme)
├── src/lib/usePaymentStatus.ts                    (MỚI: Hook polling trạng thái thanh toán an toàn token)
├── src/lib/useShippingFee.ts                      (MỚI: Hook tính cước vận chuyển động debounced)
├── src/components/theme/ThemeProvider.tsx         (MỚI: Context Provider giao diện)
├── src/components/theme/ThemeToggle.tsx           (MỚI: Nút chuyển đổi Dark/Light)
├── src/components/checkout/VietQrCanvas.tsx       (MỚI: Render QR Canvas chuẩn EMVCo không phụ thuộc dịch vụ ngoài)
├── src/components/checkout/VietQrPaymentModal.tsx (MỚI: Modal QR thanh toán, số tiền còn thiếu, đếm ngược, copy STK)
├── src/components/checkout/LocationSelector.tsx   (MỚI: Bộ chọn Tỉnh/Huyện/Xã linh hoạt 2-3 cấp)
├── src/components/ui/Toast.tsx                    (MỚI: Toast notification thành công toàn hệ thống)
├── src/views/Checkout.tsx                         (Sửa đổi: Tích hợp LocationSelector, Signed quote fee, VietQR checkout)
├── src/views/OrderDetail.tsx                      (Sửa đổi: Nút thanh toán lại nếu đơn đang PENDING_PAYMENT)
├── src/views/AdminSettings.tsx                    (MỚI: Trang cấu hình hệ thống & Audit Logs dành riêng cho Admin)
└── src/views/AdminTransactions.tsx                (MỚI: Màn hình đối soát ngân hàng cho kế toán/admin)

[TESTING & SCRIPTS - Root]
├── playwright.config.ts                           (MỚI: Cấu hình Playwright Visual Regression)
├── tests/visual/baseline.spec.ts                  (MỚI: Kịch bản chụp ảnh Baseline Phase 0)
└── tests/visual/regression.spec.ts                (MỚI: Kịch bản so sánh đối chiếu diff ảnh tự động)
```

---

## 6. TIÊU CHÍ NGHIỆM THU TỪNG GIAI ĐOẠN (ACCEPTANCE CRITERIA)

| Giai đoạn | Tiêu chí nghiệm thu (Acceptance Criteria) |
| :--- | :--- |
| **Phase 0** | Toàn bộ ảnh Baseline Dark Mode (Desktop & Mobile) của 6 view chính được lưu thành công vào `tests/visual/snapshots/baseline/dark/` trên môi trường DB fixture cố định. |
| **Phase 1** | Bảng `schema_migrations` hoạt động với khóa phân tán `GET_LOCK`, chạy lại script migration nhiều lần không có lỗi trùng cột hay index. Ứng dụng fail-fast nếu production thiếu secret. |
| **Phase 2** | • Dropdown Tỉnh/Thành -> Huyện/Xã chuẩn GSO phản hồi < 5ms.<br>• Tự động thích ứng cả mô hình 3 cấp lẫn 2 cấp bỏ cấp huyện.<br>• Đơn hàng lưu đầy đủ snapshot mã và tên tiếng Việt của địa chỉ giao nhận. |
| **Phase 3** | • Chuỗi EMVCo chứa đúng Sub-tag 08 trong Tag 62, vẽ QR trên Canvas offline 100%, quét thử thành công trên ít nhất 3 app ngân hàng.<br>• Chạy bộ test Jest E2E vượt qua toàn bộ các test case thanh toán: Xử lý cộng dồn chuyển thiếu nhiều lần, gia hạn 15 phút, bảo vệ đơn đã SHIPPED không bị ghi đè, chống crash `timingSafeEqual`, cron `SKIP LOCKED`.<br>• Chặn IDOR: Trả về 403 nếu cố tình xem đơn của người khác không có token. |
| **Phase 4** | • Báo giá trả về `quote_token` có chữ ký HMAC-SHA256 thời hạn 15 phút, ràng buộc chặt chẽ với giỏ hàng và địa chỉ.<br>• Chốt đơn không gọi lại ViettelPost lần 2, thời gian tạo đơn < 50ms.<br>• Circuit breaker tự động ngắt sau 3 lỗi liên tiếp và chuyển sang Fallback Matrix trong < 2ms, không treo trang Checkout.<br>• Chặn client gian lận giỏ hàng/địa chỉ bằng kiểm tra chữ ký token. |
| **Phase 5** | • `GET /api/settings` chỉ trả về key public (`is_public = 1`).<br>• Chỉ Admin mới sửa được settings. Mọi thay đổi cấu hình nhạy cảm được ghi vào `settings_audit_logs` với `ON DELETE RESTRICT`.<br>• Cập nhật settings lập tức xóa cache in-memory. |
| **Phase 6** | • F5 tải lại trang ở Dark Mode không xuất hiện chớp nháy trắng (Zero FOUC).<br>• Lệnh `npm run test:visual:regression` đạt sai khác < 0.2% trên toàn bộ các view.<br>• Lệnh `npm run verify` (Typecheck + Lint) hoàn tất 0 lỗi. |

---

## 7. CHIẾN LƯỢC ROLLBACK & FEATURE FLAGS

1. **Feature Flags Trong `.env`**:
   - `FEATURE_VIETQR=true|false`: Nếu tắt, form Checkout chỉ hiển thị phương thức COD truyền thống.
   - `SHIPPING_FEATURE_VIETTELPOST=true|false`: Nếu tắt, hệ thống sử dụng 100% Ma trận cước nội bộ Fallback Matrix, hoàn toàn không gọi API bên ngoài.
2. **Chiến Lược Rollback Database**:
   - Mỗi file migration trong `src/db/migrations/` đều có cặp hàm `up(db)` và `down(db)`. Khi cần rollback phiên bản, script di trú tự động hoàn tác cấu trúc bảng tương ứng mà không làm gián đoạn các bảng khác.
3. **Chính Sách Lưu Trữ Dữ Liệu Ngân Hàng (Data Retention)**:
   - Dữ liệu `raw_payload` trong bảng `payment_transactions` được che mờ (masking) thông tin nhạy cảm của khách sau 90 ngày thông qua một job định kỳ, đảm bảo tuân thủ tiêu chuẩn bảo vệ dữ liệu cá nhân.
