import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(backendDir, '..');

dotenv.config({ path: path.join(backendDir, '.env') });

const PORT = Number(process.env.PORT || 4001);
const API_PREFIX = (process.env.API_PREFIX || 'api').replace(/^\/+|\/+$/g, '');
const BASE_URL = `http://localhost:${PORT}/${API_PREFIX}`;

interface PostmanSpecCase {
  folder: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  auth?: 'customer' | 'admin' | 'none';
  body?: Record<string, unknown>;
  expectedStatuses: number[];
  postmanExtractScript?: string[];
  extract?: (json: Record<string, unknown>, vars: Record<string, string>) => void;
}

function unwrapData(json: Record<string, unknown>): Record<string, unknown> {
  if (json.data && typeof json.data === 'object' && !Array.isArray(json.data)) {
    return json.data as Record<string, unknown>;
  }
  return json;
}

function buildTestCases(uniqueTag: string): PostmanSpecCase[] {
  return [
    // 1. OpenAPI & System Settings
    {
      folder: '01. OpenAPI & Settings',
      name: 'GET Live OpenAPI 3.0 JSON (/docs-json)',
      method: 'GET',
      path: '/docs-json',
      expectedStatuses: [200],
    },
    {
      folder: '01. OpenAPI & Settings',
      name: 'GET Public Store Settings',
      method: 'GET',
      path: '/settings',
      expectedStatuses: [200],
    },

    // 2. Auth & Anti-Spam Password Reset
    {
      folder: '02. Auth & Password Reset',
      name: 'POST Register Customer Account',
      method: 'POST',
      path: '/auth/register',
      body: {
        username: `pm_user_${uniqueTag}`,
        email: `pm.user.${uniqueTag}@example.com`,
        password: 'Password123!',
        full_name: 'Postman CLI Customer',
      },
      expectedStatuses: [200, 201],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'const payload = body.data || body;',
        'if (payload.token) pm.collectionVariables.set("customerToken", payload.token);',
        'if (payload.user && payload.user.id) pm.collectionVariables.set("customerId", String(payload.user.id));',
      ],
      extract: (json, vars) => {
        const data = unwrapData(json);
        const user = data.user as Record<string, unknown> | undefined;
        if (typeof data.token === 'string') vars.customerToken = data.token;
        if (user?.id !== undefined) vars.customerId = String(user.id);
      },
    },
    {
      folder: '02. Auth & Password Reset',
      name: 'POST Login Customer Account',
      method: 'POST',
      path: '/auth/login',
      body: {
        email: `pm.user.${uniqueTag}@example.com`,
        password: 'Password123!',
      },
      expectedStatuses: [200, 201],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'const payload = body.data || body;',
        'if (payload.token) pm.collectionVariables.set("customerToken", payload.token);',
      ],
      extract: (json, vars) => {
        const data = unwrapData(json);
        if (typeof data.token === 'string') vars.customerToken = data.token;
      },
    },
    {
      folder: '02. Auth & Password Reset',
      name: 'GET Current User Profile (/auth/me)',
      method: 'GET',
      path: '/auth/me',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '02. Auth & Password Reset',
      name: 'POST Forgot Password (Anti-Enumeration Safe)',
      method: 'POST',
      path: '/auth/forgot-password',
      body: {
        email: `nonexistent.${uniqueTag}@example.com`,
      },
      expectedStatuses: [200, 201],
    },

    // 3. Catalog (Products, Categories, Authors)
    {
      folder: '03. Catalog',
      name: 'GET Products List (Paginated & Filtered)',
      method: 'GET',
      path: '/products?page=1&limit=8&sort=newest',
      expectedStatuses: [200],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'const list = Array.isArray(body.data) ? body.data : [];',
        'const item = list.find(p => Number(p.stock_quantity || 0) > 2) || list[0];',
        'if (item) {',
        '  pm.collectionVariables.set("productId", String(item.id));',
        '  pm.collectionVariables.set("productSlug", String(item.slug || item.id));',
        '}',
      ],
      extract: (json, vars) => {
        const list = (Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : []) as Array<
          Record<string, unknown>
        >;
        const inStock = list.find((p) => Number(p.stock_quantity || 0) > 2) || list[0];
        if (inStock) {
          vars.productId = String(inStock.id);
          vars.productSlug = String(inStock.slug || inStock.id);
        }
      },
    },
    {
      folder: '03. Catalog',
      name: 'GET Product Detail by Slug',
      method: 'GET',
      path: '/products/{{productSlug}}',
      expectedStatuses: [200],
    },
    {
      folder: '03. Catalog',
      name: 'GET Categories List',
      method: 'GET',
      path: '/categories',
      expectedStatuses: [200],
    },
    {
      folder: '03. Catalog',
      name: 'GET Authors List',
      method: 'GET',
      path: '/authors',
      expectedStatuses: [200],
    },

    // 4. Locations & Shipping Quotes
    {
      folder: '04. Locations & Shipping',
      name: 'GET Vietnam Provinces List',
      method: 'GET',
      path: '/locations/provinces',
      expectedStatuses: [200],
      extract: (json, vars) => {
        const list = (Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : []) as Array<
          Record<string, unknown>
        >;
        const hcm = list.find((p) => String(p.code) === '79') || list[0];
        if (hcm?.code) vars.provinceCode = String(hcm.code);
      },
    },
    {
      folder: '04. Locations & Shipping',
      name: 'GET Wards by Province Code',
      method: 'GET',
      path: '/locations/wards?province_code={{provinceCode}}',
      expectedStatuses: [200],
      extract: (json, vars) => {
        const list = (Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : []) as Array<
          Record<string, unknown>
        >;
        if (list[0]?.code) vars.wardCode = String(list[0].code);
      },
    },
    {
      folder: '04. Locations & Shipping',
      name: 'POST Calculate Shipping Fee & Sign HMAC Quote Token',
      method: 'POST',
      path: '/shipping/calculate-fee',
      body: {
        receiver_province_code: '{{provinceCode}}',
        receiver_ward_code: '{{wardCode}}',
        payment_method: 'COD',
        items: [{ product_id: '{{productId}}', quantity: 1 }],
      },
      expectedStatuses: [200, 201],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'if (body.data && body.data.quote_token) pm.collectionVariables.set("quoteToken", body.data.quote_token);',
      ],
      extract: (json, vars) => {
        const data = unwrapData(json);
        if (typeof data.quote_token === 'string') {
          vars.quoteToken = data.quote_token;
        }
      },
    },

    // 5. Users, Wishlist & Cart
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'GET User Addresses',
      method: 'GET',
      path: '/users/{{customerId}}/addresses',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'POST Add Product to Wishlist',
      method: 'POST',
      path: '/wishlist',
      auth: 'customer',
      body: { product_id: '{{productId}}' },
      expectedStatuses: [200, 201],
    },
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'GET Customer Wishlist',
      method: 'GET',
      path: '/wishlist',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'POST Move Wishlist Item to Cart',
      method: 'POST',
      path: '/wishlist/{{productId}}/move-to-cart',
      auth: 'customer',
      expectedStatuses: [200, 201],
    },
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'GET Shopping Cart',
      method: 'GET',
      path: '/cart',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '05. Users, Wishlist & Cart',
      name: 'PUT Update Cart Item Quantity',
      method: 'PUT',
      path: '/cart/items/{{productId}}',
      auth: 'customer',
      body: { quantity: 1 },
      expectedStatuses: [200],
    },

    // 6. Orders, SePay PG & Wallet
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'POST Checkout Order (Verified HMAC Shipping Quote)',
      method: 'POST',
      path: '/orders/checkout',
      auth: 'customer',
      body: {
        user_id: '{{customerId}}',
        receiver_name: 'Postman CLI Customer',
        receiver_phone: '0901234567',
        shipping_address_line: '123 Nguyen Hue',
        shipping_province_code: '{{provinceCode}}',
        shipping_ward_code: '{{wardCode}}',
        payment_method: 'COD',
        quote_token: '{{quoteToken}}',
        items: [{ product_id: '{{productId}}', quantity: 1 }],
      },
      expectedStatuses: [200, 201],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'const payload = body.data || body;',
        'if (payload.orderId) pm.collectionVariables.set("orderId", String(payload.orderId));',
      ],
      extract: (json, vars) => {
        const data = unwrapData(json);
        if (data.orderId !== undefined) vars.orderId = String(data.orderId);
      },
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'GET My Orders History (/orders/me/list)',
      method: 'GET',
      path: '/orders/me/list',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'GET Order Detail by ID',
      method: 'GET',
      path: '/orders/{{orderId}}',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'PUT Admin Update Order Status (PROCESSING)',
      method: 'PUT',
      path: '/orders/{{orderId}}/status',
      auth: 'admin',
      body: { status: 'PROCESSING' },
      expectedStatuses: [200],
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'GET Customer Wallet Balance & Deposit History',
      method: 'GET',
      path: '/payments/wallet',
      auth: 'customer',
      expectedStatuses: [200],
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'POST Create SePay PG Wallet Top-Up Deposit',
      method: 'POST',
      path: '/payments/wallet/deposit',
      auth: 'customer',
      body: { amount_vnd: 50000 },
      expectedStatuses: [200, 201],
      extract: (json, vars) => {
        const data = unwrapData(json);
        if (typeof data.deposit_code === 'string') vars.depositCode = data.deposit_code;
      },
    },
    {
      folder: '06. Orders, SePay & Wallet',
      name: 'POST Sync SePay PG Wallet Deposit Status (<= 5s)',
      method: 'POST',
      path: '/payments/wallet/deposit/sync',
      auth: 'customer',
      body: { deposit_code: '{{depositCode}}' },
      expectedStatuses: [200, 201],
    },

    // 7. Community & Product Reviews
    {
      folder: '07. Community & Reviews',
      name: 'GET Community Feed Posts',
      method: 'GET',
      path: '/posts',
      expectedStatuses: [200],
    },
    {
      folder: '07. Community & Reviews',
      name: 'POST Create Community Post',
      method: 'POST',
      path: '/posts',
      auth: 'customer',
      body: {
        content: `Bài viết kiểm thử tự động Postman CLI #${uniqueTag}`,
      },
      expectedStatuses: [200, 201],
      postmanExtractScript: [
        'const body = pm.response.json();',
        'const payload = body.data || body;',
        'if (payload.id) pm.collectionVariables.set("postId", String(payload.id));',
      ],
      extract: (json, vars) => {
        const data = unwrapData(json);
        if (data.id !== undefined) vars.postId = String(data.id);
      },
    },
    {
      folder: '07. Community & Reviews',
      name: 'POST Like Community Post',
      method: 'POST',
      path: '/posts/{{postId}}/like',
      auth: 'customer',
      expectedStatuses: [200, 201],
    },
    {
      folder: '07. Community & Reviews',
      name: 'POST Comment on Community Post',
      method: 'POST',
      path: '/posts/{{postId}}/comments',
      auth: 'customer',
      body: { content: 'Bình luận kiểm thử Postman CLI' },
      expectedStatuses: [200, 201],
    },
    {
      folder: '07. Community & Reviews',
      name: 'GET Product Reviews',
      method: 'GET',
      path: '/reviews/{{productId}}',
      expectedStatuses: [200],
    },

    // 8. Admin Management, SDK-AI Sync & Analytics
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Users List',
      method: 'GET',
      path: '/users',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Products Catalog',
      method: 'GET',
      path: '/admin/products',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Orders List',
      method: 'GET',
      path: '/orders',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Payment Transactions Log',
      method: 'GET',
      path: '/admin/payments/transactions',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Wallet Deposits Log',
      method: 'GET',
      path: '/admin/payments/deposits',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'POST Trigger SDK-AI Product JSON Metadata Sync',
      method: 'POST',
      path: '/chatbot/admin/sync-knowledge',
      auth: 'admin',
      expectedStatuses: [200, 201],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'POST Record Storefront Analytics Event',
      method: 'POST',
      path: '/analytics/events',
      body: {
        session_id: `sess_${uniqueTag}`,
        event_name: 'page_view',
        page_path: '/shop',
      },
      expectedStatuses: [200, 201],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Analytics Summary',
      method: 'GET',
      path: '/admin/analytics/summary',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Analytics Funnel',
      method: 'GET',
      path: '/admin/analytics/funnel',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin System Settings',
      method: 'GET',
      path: '/settings/admin',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'GET Admin Settings Audit Logs',
      method: 'GET',
      path: '/settings/audit-logs',
      auth: 'admin',
      expectedStatuses: [200],
    },
    {
      folder: '08. Admin, SDK-AI & Analytics',
      name: 'POST Logout Customer Session',
      method: 'POST',
      path: '/auth/logout',
      auth: 'customer',
      expectedStatuses: [200, 201],
    },
  ];
}

function interpolateValue(value: unknown, vars: Record<string, string>): unknown {
  if (typeof value === 'string') {
    const exactMatch = value.match(/^\{\{(\w+)\}\}$/);
    if (exactMatch) {
      const replacement = vars[exactMatch[1]] ?? '';
      if (/^\d+$/.test(replacement) && ['productId', 'customerId', 'orderId'].includes(exactMatch[1])) {
        return Number(replacement);
      }
      return replacement;
    }
    return value.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? '');
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateValue(item, vars));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolateValue(v, vars);
    }
    return out;
  }
  return value;
}

function exportPostmanCollectionJson(cases: PostmanSpecCase[], outPath: string) {
  const folders = new Map<string, Array<Record<string, unknown>>>();

  for (const tc of cases) {
    if (!folders.has(tc.folder)) {
      folders.set(tc.folder, []);
    }
    const headers: Array<Record<string, string>> = [];
    if (tc.body) {
      headers.push({ key: 'Content-Type', value: 'application/json' });
    }
    if (tc.auth === 'customer') {
      headers.push({ key: 'Authorization', value: 'Bearer {{customerToken}}' });
    } else if (tc.auth === 'admin') {
      headers.push({ key: 'Authorization', value: 'Bearer {{adminToken}}' });
    }

    const rawUrl = `{{baseUrl}}${tc.path}`;
    const [pathOnly, queryStr] = tc.path.split('?');
    const pathSegments = pathOnly.split('/').filter(Boolean);
    const queryItems = queryStr
      ? queryStr.split('&').map((pair) => {
          const [k, v = ''] = pair.split('=');
          return { key: k, value: v };
        })
      : [];

    const testExec = [
      `pm.test("Status code is expected (${tc.expectedStatuses.join('/')})", function () {`,
      `  pm.expect([${tc.expectedStatuses.join(', ')}]).to.include(pm.response.code);`,
      '});',
      'pm.test("Response time is under 5000ms", function () {',
      '  pm.expect(pm.response.responseTime).to.be.below(5000);',
      '});',
      ...(tc.postmanExtractScript ?? []),
    ];

    const item: Record<string, unknown> = {
      name: tc.name,
      event: [
        {
          listen: 'test',
          script: {
            type: 'text/javascript',
            exec: testExec,
          },
        },
      ],
      request: {
        method: tc.method,
        header: headers,
        ...(tc.body
          ? {
              body: {
                mode: 'raw',
                raw: JSON.stringify(tc.body, null, 2),
                options: { raw: { language: 'json' } },
              },
            }
          : {}),
        url: {
          raw: rawUrl,
          host: ['{{baseUrl}}'],
          path: pathSegments,
          ...(queryItems.length > 0 ? { query: queryItems } : {}),
        },
      },
    };

    folders.get(tc.folder)!.push(item);
  }

  const collection = {
    info: {
      name: 'AkibaCore Full RESTful API Test Suite',
      description:
        'Complete Postman Collection v2.1 for AkibaCore Manga & Anime E-Commerce Platform (OpenAPI, Auth, Anti-Spam Reset, Catalog, Locations, Shipping HMAC, Wishlist, Cart, Orders, SePay PG & Wallet, Community, SDK-AI Knowledge Sync, Analytics, Settings).',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [
      { key: 'baseUrl', value: BASE_URL },
      { key: 'customerToken', value: '' },
      { key: 'adminToken', value: '' },
      { key: 'customerId', value: '1' },
      { key: 'productId', value: '1' },
      { key: 'productSlug', value: '' },
      { key: 'provinceCode', value: '79' },
      { key: 'wardCode', value: '25636' },
      { key: 'quoteToken', value: '' },
      { key: 'orderId', value: '' },
      { key: 'depositCode', value: '' },
      { key: 'postId', value: '1' },
    ],
    item: [...folders.entries()].map(([folderName, items]) => ({
      name: folderName,
      item: items,
    })),
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(collection, null, 2), 'utf-8');
}

async function main() {
  const uniqueTag = `${Date.now().toString().slice(-6)}`;
  const cases = buildTestCases(uniqueTag);
  const collectionPath = path.join(repoRoot, 'docs', 'AkibaCore.postman_collection.json');
  exportPostmanCollectionJson(cases, collectionPath);
  console.log(`Generated Postman Collection v2.1 -> ${collectionPath} (${cases.length} requests)`);

  const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'shopanime',
    connectionLimit: 3,
  });

  const adminEmail = `pm.admin.${uniqueTag}@example.com`;
  const adminUsername = `pm_admin_${uniqueTag}`;
  let tempAdminId: number | null = null;
  const vars: Record<string, string> = {
    baseUrl: BASE_URL,
    provinceCode: '79',
    wardCode: '25636',
    productId: '1',
    productSlug: '1',
  };

  try {
    const regAdminRes = await fetch(`${BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: adminUsername,
        email: adminEmail,
        password: 'AdminPassword123!',
        full_name: 'Postman Temp Admin',
      }),
    });
    const regAdminJson = unwrapData((await regAdminRes.json()) as Record<string, unknown>);
    const adminUser = regAdminJson.user as Record<string, unknown> | undefined;
    tempAdminId = Number(adminUser?.id || 0) || null;
    if (tempAdminId) {
      await pool.execute("UPDATE users SET role = 'ADMIN' WHERE id = ?", [tempAdminId]);
      const loginAdminRes = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: 'AdminPassword123!' }),
      });
      const loginAdminJson = unwrapData((await loginAdminRes.json()) as Record<string, unknown>);
      if (typeof loginAdminJson.token === 'string') {
        vars.adminToken = loginAdminJson.token;
      }
    }

    let passed = 0;
    let failed = 0;
    console.log('\n=== AKIBACORE POSTMAN CLI VERIFICATION ===');
    console.log(`Target Base URL: ${BASE_URL}\n`);

    for (let i = 0; i < cases.length; i++) {
      const tc = cases[i];
      const resolvedPath = String(interpolateValue(tc.path, vars));
      const url = `${BASE_URL}${resolvedPath}`;
      const headers: Record<string, string> = {};
      if (tc.body) headers['Content-Type'] = 'application/json';
      if (tc.auth === 'customer') headers['Authorization'] = `Bearer ${vars.customerToken}`;
      if (tc.auth === 'admin') headers['Authorization'] = `Bearer ${vars.adminToken}`;

      const bodyPayload = tc.body ? JSON.stringify(interpolateValue(tc.body, vars)) : undefined;
      const started = Date.now();
      const res = await fetch(url, { method: tc.method, headers, body: bodyPayload });
      const elapsed = Date.now() - started;
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { raw: text.slice(0, 200) };
      }

      const ok = tc.expectedStatuses.includes(res.status);
      if (ok && tc.extract) {
        tc.extract(parsed, vars);
      }

      const badge = ok ? 'PASS' : 'FAIL';
      console.log(
        `[${String(i + 1).padStart(2, '0')}/${cases.length}] ${badge} | ${tc.method.padEnd(6)} ${resolvedPath.padEnd(42)} | HTTP ${res.status} (${elapsed}ms)`,
      );

      if (!ok) {
        failed++;
        console.error(`   -> Error Payload: ${text.slice(0, 300)}`);
      } else {
        passed++;
      }
    }

    console.log(`\n=== SUMMARY: ${passed}/${cases.length} PASSED, ${failed} FAILED ===`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    try {
      if (vars.postId) {
        await pool.execute('DELETE FROM post_comments WHERE post_id = ?', [Number(vars.postId)]);
        await pool.execute('DELETE FROM post_likes WHERE post_id = ?', [Number(vars.postId)]);
        await pool.execute('DELETE FROM posts WHERE id = ?', [Number(vars.postId)]);
      }
      if (vars.depositCode) {
        await pool.execute('DELETE FROM wallet_deposits WHERE deposit_code = ?', [vars.depositCode]);
      }
      if (vars.orderId) {
        await pool.execute('DELETE FROM order_items WHERE order_id = ?', [Number(vars.orderId)]);
        await pool.execute('DELETE FROM orders WHERE id = ?', [Number(vars.orderId)]);
        await pool.execute('UPDATE products SET stock_quantity = stock_quantity + 1 WHERE id = ?', [
          Number(vars.productId),
        ]);
      }
      if (vars.customerId) {
        await pool.execute('DELETE FROM carts WHERE user_id = ?', [Number(vars.customerId)]);
        await pool.execute('DELETE FROM wishlists WHERE user_id = ?', [Number(vars.customerId)]);
        await pool.execute('DELETE FROM user_sessions WHERE user_id = ?', [Number(vars.customerId)]);
        await pool.execute('DELETE FROM users WHERE id = ?', [Number(vars.customerId)]);
      }
      if (tempAdminId) {
        await pool.execute('DELETE FROM user_sessions WHERE user_id = ?', [tempAdminId]);
        await pool.execute('DELETE FROM users WHERE id = ?', [tempAdminId]);
      }
    } catch (cleanupErr) {
      console.warn('Cleanup warning:', cleanupErr);
    }
    await pool.end();
  }
}

void main();
