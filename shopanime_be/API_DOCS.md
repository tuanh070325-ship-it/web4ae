# AkibaCore Backend API

Base URL:

```text
http://localhost:4000/api
```

Most endpoints return JSON wrapped in `data`. Admin endpoints require `Authorization: Bearer <token>`. In local development only, protected endpoints also accept `x-user-id` for quick testing.

Admin list screens use client-side filtering for users, categories, and authors today. Product listing already supports paginated admin queries through `/admin/products`. Orders are currently loaded as a list and filtered in the admin UI.

## Auth

Login with seeded admin:

```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"kaito@example.com","password":"password123"}'
```

Get current user:

```bash
curl http://localhost:4000/api/auth/me \
  -H "Authorization: Bearer <TOKEN>"
```

Register customer:

```bash
curl -X POST http://localhost:4000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username":"newfan","email":"newfan@example.com","password":"password123","full_name":"New Fan"}'
```

## Products

List products:

```bash
curl "http://localhost:4000/api/products?page=1&limit=12&search=chainsaw&sort=newest"
```

Filter products:

```bash
curl "http://localhost:4000/api/products?genres=shounen,action&minPrice=5&maxPrice=50&minRating=4&seriesStatus=ONGOING&sort=price_asc"
```

Get product detail by slug:

```bash
curl "http://localhost:4000/api/products/chainsaw-man-vol-1"
```

Create product as admin:

```bash
curl -X POST http://localhost:4000/api/products \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{
    "name":"Berserk Deluxe Volume 1",
    "slug":"berserk-deluxe-volume-1",
    "author_id":1,
    "category_id":2,
    "publisher_id":1,
    "series_id":1,
    "original_price":49.99,
    "discount_percent":24,
    "shipping_fee":5.99,
    "shipping_discount_percent":100,
    "stock_quantity":21,
    "image_url":"https://example.com/berserk.jpg",
    "description":"Premium dark fantasy manga volume.",
    "status":"ACTIVE"
  }'
```

Update product:

```bash
curl -X PUT http://localhost:4000/api/products/1 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"stock_quantity":40,"discount_percent":10,"status":"ACTIVE"}'
```

Delete product:

```bash
curl -X DELETE http://localhost:4000/api/products/1 \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Product write validation:

- `author_id`, `category_id`, `publisher_id`, and `series_id` must exist when provided.
- `original_price` must be greater than `0`.
- `discount_percent` must be between `0` and `95`.
- `shipping_discount_percent` must be between `0` and `100`.
- `status` must be `ACTIVE`, `INACTIVE`, `DRAFT`, or `OUT_OF_STOCK`.

## Categories And Authors

List categories:

```bash
curl http://localhost:4000/api/categories
```

Create category:

```bash
curl -X POST http://localhost:4000/api/categories \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"name":"Romance","slug":"romance","parent_id":null,"description":"Romance manga"}'
```

Update category:

```bash
curl -X PUT http://localhost:4000/api/categories/1 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"description":"Updated category copy","status":"ACTIVE"}'
```

List authors:

```bash
curl http://localhost:4000/api/authors
```

Create author:

```bash
curl -X POST http://localhost:4000/api/authors \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"name":"Kentaro Miura","slug":"kentaro-miura","country":"Japan","bio":"Creator of Berserk."}'
```

## Users And Addresses

List users as admin:

```bash
curl http://localhost:4000/api/users \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Create user as admin:

```bash
curl -X POST http://localhost:4000/api/users \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"username":"customer01","email":"customer01@example.com","password":"password123","full_name":"Customer 01","role":"CUSTOMER","status":"ACTIVE"}'
```

Get user addresses:

```bash
curl http://localhost:4000/api/users/1/addresses \
  -H "Authorization: Bearer <TOKEN>"
```

Create address:

```bash
curl -X POST http://localhost:4000/api/users/1/addresses \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"receiver_name":"Kaito Tanaka","receiver_phone":"09012345678","address_line":"123 Shibuya","ward":"Shibuya","district":"Shibuya-ku","city":"Tokyo","country":"Japan","is_default":true}'
```

User write validation:

- `role` must be `ADMIN` or `CUSTOMER`.
- `status` must be `ACTIVE`, `INACTIVE`, or `LOCKED`.
- `password`, when creating a user, is hashed by backend and stored as `base64:<Base64 of "scrypt:<salt>:<derived-key>">`.
- Never send an already-hashed password from the frontend. Send the plain password over HTTPS and let the backend hash it.

## Analytics

Record a public analytics event:

```bash
curl -X POST http://localhost:4000/api/analytics/events \
  -H "Content-Type: application/json" \
  -d '{
    "event_name":"product_click",
    "session_id":"demo-session-1",
    "product_id":1,
    "path":"/shop",
    "referrer":"https://google.com",
    "utm_source":"demo",
    "metadata":{"source":"shop_grid","position":1}
  }'
```

Supported event names:

```text
page_view
landing_view
product_impression
product_click
product_view
search_submitted
filter_changed
add_to_cart
checkout_started
order_completed
```

Analytics stores a session id, page path, optional product/order ids, UTM fields, device/browser hints, a hashed IP, and whitelisted metadata. It does not store raw IP addresses.

Admin analytics summary:

```bash
curl "http://localhost:4000/api/admin/analytics/summary?from=2026-05-01&to=2026-05-28" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Top pages:

```bash
curl "http://localhost:4000/api/admin/analytics/pages?from=2026-05-01&to=2026-05-28" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Product performance:

```bash
curl "http://localhost:4000/api/admin/analytics/products?from=2026-05-01&to=2026-05-28" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Conversion funnel:

```bash
curl "http://localhost:4000/api/admin/analytics/funnel?from=2026-05-01&to=2026-05-28" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

The admin dashboard and admin analytics page intentionally serve different use cases:

- `/admin`: operational overview and recent order work queue.
- `/admin/analytics`: visitor behavior, product engagement, and conversion analysis.

## Cart And Wishlist

Get cart:

```bash
curl http://localhost:4000/api/cart/1 \
  -H "Authorization: Bearer <TOKEN>"
```

Add to cart:

```bash
curl -X POST http://localhost:4000/api/cart \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"user_id":1,"product_id":2,"quantity":1}'
```

Update cart item:

```bash
curl -X PUT http://localhost:4000/api/cart/1/2 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"quantity":3}'
```

Get wishlist:

```bash
curl http://localhost:4000/api/wishlist \
  -H "Authorization: Bearer <TOKEN>"
```

Add wishlist item:

```bash
curl -X POST http://localhost:4000/api/wishlist \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"product_id":3}'
```

Remove wishlist item:

```bash
curl -X DELETE http://localhost:4000/api/wishlist/3 \
  -H "Authorization: Bearer <TOKEN>"
```

## Orders

Calculate shipping first:

```bash
curl -X POST http://localhost:4000/api/shipping/calculate-fee \
  -H "Content-Type: application/json" \
  -d '{"receiver_province_code":"01","receiver_district_code":"001","receiver_ward_code":"00001","payment_method":"VIETQR","items":[{"product_id":1,"quantity":1}]}'
```

Pass the returned `data.quote_token` into checkout. Quotes expire after 15 minutes and are bound to the destination, cart weight/value, and payment method.

```bash
curl -X POST http://localhost:4000/api/orders/checkout \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"receiver_name":"Nguyen Van A","receiver_phone":"09012345678","shipping_address_line":"So 1 duong A","shipping_province_code":"01","shipping_district_code":"001","shipping_ward_code":"00001","payment_method":"VIETQR","quote_token":"<SIGNED_QUOTE_TOKEN>"}'
```

For buy-now checkout, include `items: [{"product_id":1,"quantity":1}]`. The backend resolves address names from its location dataset, calculates all prices from the database, and returns `order_access_token` with the new order. Keep that token private; it is required to retrieve a guest-style payment QR.

List all orders as admin:

```bash
curl http://localhost:4000/api/orders \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Update order status:

```bash
curl -X PUT http://localhost:4000/api/orders/10234/status \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"status":"SHIPPED"}'
```

Order statuses include `PENDING`, `PENDING_PAYMENT`, `PROCESSING`, `SHIPPED`, `COMPLETED`, and `CANCELLED`. Payment statuses include `UNPAID`, `PARTIALLY_PAID`, `PAID`, and `REFUNDED`.

## Locations

```text
GET /api/locations/provinces
GET /api/locations/districts?province_code=<code>
GET /api/locations/wards?province_code=<code>&district_code=<optional-code>
```

Checkout stores the selected codes and server-resolved name snapshots. The local dataset must be refreshed from a verified source before it is represented as current administrative data.

## Shipping

`POST /api/shipping/calculate-fee` accepts destination province/district/ward codes, `payment_method` (`COD` or `VIETQR`), and product/quantity items. The backend derives the cart's weight and value from product records and returns a short-lived signed `quote_token`. Checkout rejects missing, expired, tampered, or cart/address/payment-mismatched quotes.

The internal fee matrix is an estimate, not a carrier-guaranteed quote. Live ViettelPost requests remain disabled unless a valid token and verified location mapping are configured.

## Payments

```text
GET /api/payments/vietqr/:orderId?token=<order_access_token>
GET /api/payments/status/:orderId?token=<order_access_token>
POST /api/payments/webhook
```

The payment/status endpoints require either the authenticated order owner/admin or the order's access token. A payable order returns an EMVCo payload, integer VND amount, transfer memo `AKB<orderId>`, and `can_pay: true`; expired, cancelled, or paid orders do not return a payable QR.

The webhook expects SePay's `Authorization: Apikey <API_KEY>` header and an incoming-transfer payload containing `transferType: "in"`, the configured `accountNumber`, a unique `id` (or `referenceCode`), a positive integer `transferAmount`, and content/code containing the generated order memo. Duplicate transaction IDs are idempotent. Partial transfers are accumulated; late, duplicate, or unmatchable funds are retained for review. Configure secrets and recipient bank details only in backend environment variables.

Admins can review transactions at `GET /api/admin/payments/transactions` and mark a review with `POST /api/admin/payments/transactions/:id/resolve` using `{"note":"..."}`. Review status does not change the recorded financial transaction or automatically mark an order paid.

## Settings

```text
GET /api/settings
GET /api/settings/admin
GET /api/settings/audit-logs?limit=50
PUT /api/settings
```

Only `GET /api/settings` is public and returns the explicit public allowlist. Admin routes require an authenticated `ADMIN` role. Updates use `{"settings":{"default_theme":"light","vietqr_order_ttl_minutes":"15"}}`; unknown keys and invalid values are rejected. Webhook secrets and bank credentials are environment-only.

## Community

List posts:

```bash
curl http://localhost:4000/api/posts
```

Create post:

```bash
curl -X POST http://localhost:4000/api/posts \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"user_id":1,"content":"New manga haul arrived."}'
```

Like post:

```bash
curl -X POST http://localhost:4000/api/posts/1/like \
  -H "Authorization: Bearer <TOKEN>"
```

The like endpoint toggles the current user's like and returns the updated state:

```json
{
  "success": true,
  "data": {
    "liked": true,
    "like_count": 12
  }
}
```

Create post comment:

```bash
curl -X POST http://localhost:4000/api/posts/1/comments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"content":"Great haul."}'
```

Update own post comment:

```bash
curl -X PUT http://localhost:4000/api/posts/1/comments/7 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"content":"Updated comment."}'
```

Hide a comment as admin:

```bash
curl -X PUT http://localhost:4000/api/posts/1/comments/7/hide \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

Delete own post comment:

```bash
curl -X DELETE http://localhost:4000/api/posts/1/comments/7 \
  -H "Authorization: Bearer <TOKEN>"
```

Get reviews:

```bash
curl http://localhost:4000/api/reviews/1
```

Create review:

```bash
curl -X POST http://localhost:4000/api/reviews \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"user_id":2,"product_id":1,"order_id":10233,"rating":5,"comment":"Excellent print quality."}'
```

Review validation:

- `user_id` must exist.
- `product_id` must exist.
- `order_id`, when provided, must belong to that user.
- `rating` must be an integer from `1` to `5`.

## Chatbot (Vercel AI SDK)

Customer care AI chatbot powered by Vercel AI SDK (`ai` + `@ai-sdk/openai`) and synced MySQL `ai_product_knowledge` table.

Streaming endpoint for `@ai-sdk/react` `useChat`:
- `POST /api/chatbot/stream`

REST JSON endpoint (compatible with cURL/tests):

```bash
curl -X POST http://localhost:4001/api/chatbot/message \
  -H "Content-Type: application/json" \
  -d '{"message":"Hiện shop có manga nào đang giảm giá?","sessionId":"demo-session","pageUrl":"/"}'
```

Expected successful response:

```json
{
  "data": {
    "reply": "Chào bạn! Hiện AkibaCore đang có một số đầu manga giảm giá hấp dẫn...",
    "suggestions": [
      "Gợi ý thêm manga hành động bán chạy",
      "Có truyện nào dưới $15 không?",
      "Chính sách freeship của shop thế nào?"
    ],
    "handoff": false
  }
}
```

Manual Admin knowledge sync endpoint:
- `POST /api/chatbot/admin/sync-knowledge` (requires `Authorization: Bearer <ADMIN_TOKEN>`)

## Admin Product AI

Generate product description:

```bash
curl -X POST http://localhost:4000/api/admin/product-ai/description/generate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"instruction":"Tạo mô tả cho manga phiêu lưu về công chúa được giải cứu","product":{"name":"Akiba Adventure","category":"Adventure","author":"AkibaCore","price":12.5}}'
```

Revise product description:

```bash
curl -X POST http://localhost:4000/api/admin/product-ai/description/revise \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -d '{"description":"Bản mô tả hiện tại cần chỉnh sửa.","instruction":"Làm cảm xúc hơn nhưng vẫn chuẩn SEO","product":{"name":"Akiba Adventure","category":"Adventure","author":"AkibaCore","price":12.5}}'
```

The product AI response shape is:

```json
{
  "data": {
    "description": "Generated description text",
    "source": "gemini"
  }
}
```
