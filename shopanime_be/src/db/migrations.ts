import { Logger } from '@nestjs/common';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { DatabaseExecutor } from './db.service.js';

const logger = new Logger('DatabaseMigrations');

export async function ensureMigrationTable(db: DatabaseExecutor): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(100) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

export async function acquireMigrationLock(db: DatabaseExecutor): Promise<boolean> {
  const result = await db.one<RowDataPacket & { acquired: number }>(
    'SELECT GET_LOCK("akibacore_migration_lock", 10) AS acquired'
  );
  return Boolean(result?.acquired === 1);
}

export async function releaseMigrationLock(db: DatabaseExecutor): Promise<void> {
  await db.execute('SELECT RELEASE_LOCK("akibacore_migration_lock")');
}

export async function ensureColumn(
  db: DatabaseExecutor,
  table: string,
  column: string,
  definition: string,
): Promise<boolean> {
  const existing = await db.one<RowDataPacket & { total: number }>(
    `
      SELECT COUNT(*) AS total
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
    `,
    [table, column],
  );

  if (!existing?.total) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    logger.log(`Added column ${table}.${column}`);
    return true;
  }
  return false;
}

export async function ensureIndex(
  db: DatabaseExecutor,
  table: string,
  indexName: string,
  columns: string,
): Promise<boolean> {
  const existing = await db.one<RowDataPacket & { total: number }>(
    `
      SELECT COUNT(*) AS total
      FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND INDEX_NAME = ?
    `,
    [table, indexName],
  );

  if (!existing?.total) {
    await db.execute(`ALTER TABLE ${table} ADD INDEX ${indexName} (${columns})`);
    logger.log(`Added index ${table}.${indexName}`);
    return true;
  }
  return false;
}

export async function applyMigration(
  db: DatabaseExecutor,
  version: string,
  migrationFn: () => Promise<void>,
): Promise<void> {
  const record = await db.one<RowDataPacket & { version: string }>(
    'SELECT version FROM schema_migrations WHERE version = ?',
    [version],
  );

  if (record) {
    return;
  }

  logger.log(`Applying migration: ${version}`);
  await migrationFn();
  await db.execute('INSERT INTO schema_migrations (version) VALUES (?)', [version]);
  logger.log(`Migration ${version} applied successfully.`);
}

export async function runAllMigrations(db: DatabaseExecutor): Promise<void> {
  const locked = await acquireMigrationLock(db);
  if (!locked) {
    throw new Error('Failed to acquire migration lock. Another instance is migrating.');
  }

  try {
    await ensureMigrationTable(db);

    // Migration 001: Core Order & Product Foundation
    await applyMigration(db, '001_core_order_and_product_fields', async () => {
      await ensureColumn(db, 'orders', 'payment_method', "VARCHAR(40) NOT NULL DEFAULT 'COD'");
      await ensureColumn(db, 'orders', 'order_access_token', 'VARCHAR(64) NULL');
      await ensureColumn(db, 'orders', 'expires_at', 'DATETIME NULL');
      await ensureColumn(db, 'orders', 'cancel_reason', 'TEXT NULL');
      await ensureColumn(db, 'orders', 'shipping_carrier', 'VARCHAR(50) NULL');
      await ensureColumn(db, 'orders', 'shipping_quote_id', 'VARCHAR(128) NULL');
      await ensureColumn(db, 'orders', 'is_shipping_fallback', 'TINYINT(1) NOT NULL DEFAULT 0');

      await ensureIndex(db, 'orders', 'idx_orders_status_expires', 'status, expires_at');
      await ensureIndex(db, 'orders', 'idx_orders_access_token', 'order_access_token');

      await ensureColumn(db, 'products', 'weight_gram', 'INT NOT NULL DEFAULT 350');
      await ensureColumn(db, 'products', 'length_cm', 'INT NOT NULL DEFAULT 15');
      await ensureColumn(db, 'products', 'width_cm', 'INT NOT NULL DEFAULT 15');
      await ensureColumn(db, 'products', 'height_cm', 'INT NOT NULL DEFAULT 3');

      const ordersWithoutToken = await db.query<RowDataPacket & { id: number }>(
        'SELECT id FROM orders WHERE order_access_token IS NULL OR order_access_token = ""'
      );
      for (const order of ordersWithoutToken) {
        const token = crypto.randomBytes(32).toString('hex');
        await db.execute('UPDATE orders SET order_access_token = ? WHERE id = ?', [token, order.id]);
      }
      if (ordersWithoutToken.length > 0) {
        logger.log(`Generated secure access tokens for ${ordersWithoutToken.length} legacy orders.`);
      }
    });

    // Migration 002: Locations & Address Snapshot Fields
    await applyMigration(db, '002_add_locations_and_snapshot', async () => {
      await ensureColumn(db, 'orders', 'shipping_province_code', 'VARCHAR(20) NULL');
      await ensureColumn(db, 'orders', 'shipping_province_name', 'VARCHAR(120) NULL');
      await ensureColumn(db, 'orders', 'shipping_district_code', 'VARCHAR(20) NULL');
      await ensureColumn(db, 'orders', 'shipping_district_name', 'VARCHAR(120) NULL');
      await ensureColumn(db, 'orders', 'shipping_ward_code', 'VARCHAR(20) NULL');
      await ensureColumn(db, 'orders', 'shipping_ward_name', 'VARCHAR(120) NULL');

      await ensureColumn(db, 'user_addresses', 'province_code', 'VARCHAR(20) NULL');
      await ensureColumn(db, 'user_addresses', 'district_code', 'VARCHAR(20) NULL');
      await ensureColumn(db, 'user_addresses', 'ward_code', 'VARCHAR(20) NULL');
    });

    // Migration 003: Payment Transactions Table
    await applyMigration(db, '003_payment_transactions', async () => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS payment_transactions (
          id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          order_id INT UNSIGNED NULL,
          gateway VARCHAR(50) NOT NULL DEFAULT 'SEPAY',
          transaction_code VARCHAR(120) NOT NULL,
          amount DECIMAL(12,2) NOT NULL,
          order_paid_total DECIMAL(12,2) NOT NULL DEFAULT 0,
          content TEXT NULL,
          bank_account VARCHAR(50) NULL,
          status VARCHAR(40) NOT NULL DEFAULT 'MATCHED',
          note TEXT NULL,
          raw_payload JSON NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_transaction_code (transaction_code),
          INDEX idx_payment_status (status),
          INDEX idx_payment_order (order_id),
          CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    });

    // Migration 004: System Settings & RBAC Audit Logs
    await applyMigration(db, '004_settings_and_audit', async () => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS system_settings (
          setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
          setting_value TEXT NULL,
          setting_group VARCHAR(50) NOT NULL DEFAULT 'SYSTEM',
          is_public TINYINT(1) NOT NULL DEFAULT 0,
          description VARCHAR(255) NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS settings_audit_logs (
          id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          admin_id INT UNSIGNED NOT NULL,
          setting_key VARCHAR(100) NOT NULL,
          old_value TEXT NULL,
          new_value TEXT NULL,
          ip_address VARCHAR(80) NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_settings_audit_key (setting_key),
          INDEX idx_settings_audit_created (created_at),
          CONSTRAINT fk_audit_admin FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      const defaultSettings: Array<[string, string, string, number, string]> = [
        ['store_name', 'AkibaCore', 'STORE', 1, 'Tên hiển thị của cửa hàng'],
        ['store_hotline', '0901 234 567', 'STORE', 1, 'Số hotline chăm sóc khách hàng'],
        ['store_email', 'support@akibacore.vn', 'STORE', 1, 'Email liên hệ chính thức'],
        ['store_address', 'Số 123 Đường Cầu Giấy, Hà Nội', 'STORE', 1, 'Địa chỉ cửa hàng / kho giao nhận'],
        ['default_theme', 'dark', 'APPEARANCE', 1, 'Giao diện mặc định cho khách truy cập mới (dark | light | system)'],
        ['maintenance_mode', 'false', 'SYSTEM', 1, 'Bật/tắt thông báo bảo trì hệ thống'],
        ['shipping_viettelpost_enabled', 'false', 'SHIPPING', 0, 'Bật/tắt gọi API ViettelPost (cần VIETTELPOST_TOKEN trong .env)'],
        ['vietqr_order_ttl_minutes', '15', 'PAYMENT', 0, 'Thời gian giữ đơn chờ thanh toán VietQR (phút)'],
      ];

      for (const [key, value, group, isPublic, description] of defaultSettings) {
        await db.execute(
          `INSERT IGNORE INTO system_settings (setting_key, setting_value, setting_group, is_public, description)
           VALUES (?, ?, ?, ?, ?)`,
          [key, value, group, isPublic, description],
        );
      }
    });

    await applyMigration(db, '005_payment_reconciliation_review', async () => {
      await ensureColumn(
        db,
        'payment_transactions',
        'reconciliation_status',
        "VARCHAR(24) NOT NULL DEFAULT 'OPEN'",
      );
      await ensureColumn(db, 'payment_transactions', 'reconciliation_note', 'TEXT NULL');
      await ensureColumn(db, 'payment_transactions', 'reconciled_by', 'INT UNSIGNED NULL');
      await ensureColumn(db, 'payment_transactions', 'reconciled_at', 'DATETIME NULL');
      await ensureIndex(db, 'payment_transactions', 'idx_payment_reconciliation', 'reconciliation_status, created_at');

      const foreignKey = await db.one<RowDataPacket & { total: number }>(
        `SELECT COUNT(*) AS total
         FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
         WHERE CONSTRAINT_SCHEMA = DATABASE()
           AND TABLE_NAME = 'payment_transactions'
           AND CONSTRAINT_NAME = 'fk_payment_reconciled_by'`,
      );
      if (!foreignKey?.total) {
        await db.execute(
          `ALTER TABLE payment_transactions
           ADD CONSTRAINT fk_payment_reconciled_by
           FOREIGN KEY (reconciled_by) REFERENCES users(id) ON DELETE RESTRICT`,
        );
      }
    });

    // Migration 006: DB-backed User Sessions & Session-Bound Password Reset
    await applyMigration(db, '006_auth_sessions_and_password_reset', async () => {
      await ensureColumn(db, 'users', 'session_version', 'INT UNSIGNED NOT NULL DEFAULT 1');

      await db.execute(`
        CREATE TABLE IF NOT EXISTS user_sessions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          session_id VARCHAR(64) NOT NULL,
          user_id INT UNSIGNED NOT NULL,
          ip_hash VARCHAR(128) NULL,
          user_agent VARCHAR(255) NULL,
          expires_at DATETIME NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_user_sessions_sid (session_id),
          INDEX idx_user_sessions_user (user_id, expires_at),
          CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS password_reset_sessions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          public_session_id VARCHAR(64) NOT NULL,
          user_id INT UNSIGNED NOT NULL,
          client_binding_hash VARCHAR(128) NOT NULL,
          link_token_hash VARCHAR(128) NOT NULL,
          otp_code_hash VARCHAR(128) NOT NULL,
          grant_token_hash VARCHAR(128) NULL,
          status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
          attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
          ip_hash VARCHAR(128) NULL,
          user_agent VARCHAR(255) NULL,
          expires_at DATETIME NOT NULL,
          verified_at DATETIME NULL,
          consumed_at DATETIME NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_pwd_reset_public_sid (public_session_id),
          INDEX idx_pwd_reset_user_status (user_id, status, created_at),
          INDEX idx_pwd_reset_expires (expires_at),
          CONSTRAINT fk_pwd_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    });

    // Migration 007: Customer Wallet Balance & Deposit History
    await applyMigration(db, '007_customer_wallet_and_deposits', async () => {
      await ensureColumn(db, 'users', 'wallet_balance_vnd', 'BIGINT NOT NULL DEFAULT 0');

      await db.execute(`
        CREATE TABLE IF NOT EXISTS wallet_deposits (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          user_id INT UNSIGNED NOT NULL,
          deposit_code VARCHAR(64) NOT NULL,
          amount_vnd BIGINT UNSIGNED NOT NULL,
          gateway VARCHAR(32) NOT NULL DEFAULT 'SEPAY_PG',
          gateway_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
          status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
          description VARCHAR(255) NULL,
          raw_payload LONGTEXT NULL,
          credited_at DATETIME NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uq_wallet_deposits_code (deposit_code),
          INDEX idx_wallet_deposits_user_created (user_id, created_at),
          CONSTRAINT fk_wallet_deposits_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    });

    // Migration 008: AI Product Knowledge Table (Metadata + FULLTEXT + RAG-ready)
    await applyMigration(db, '008_ai_product_knowledge', async () => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS ai_product_knowledge (
          product_id INT UNSIGNED NOT NULL PRIMARY KEY,
          slug VARCHAR(190) NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
          in_stock TINYINT(1) NOT NULL DEFAULT 1,
          on_sale TINYINT(1) NOT NULL DEFAULT 0,
          effective_price DECIMAL(12,2) NOT NULL DEFAULT 0,
          discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
          average_rating DECIMAL(3,2) NOT NULL DEFAULT 0,
          sold_count INT NOT NULL DEFAULT 0,
          category_names VARCHAR(500) NULL,
          author_name VARCHAR(190) NULL,
          series_name VARCHAR(190) NULL,
          search_text TEXT NOT NULL,
          metadata JSON NOT NULL,
          content_hash CHAR(64) NOT NULL,
          embedding_json JSON NULL,
          embedding_model VARCHAR(80) NULL,
          synced_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FULLTEXT KEY ft_ai_knowledge_search (search_text),
          INDEX idx_ai_knowledge_filter (status, in_stock, on_sale, effective_price),
          INDEX idx_ai_knowledge_rank (status, sold_count, average_rating),
          CONSTRAINT fk_ai_knowledge_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    });
  } finally {
    await releaseMigrationLock(db);
  }
}
