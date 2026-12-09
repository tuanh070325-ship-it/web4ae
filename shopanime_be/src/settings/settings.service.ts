import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { DbService } from '../db/db.service.js';

export interface SystemSettingRow extends RowDataPacket {
  setting_key: string;
  setting_value: string | null;
  setting_group: string;
  is_public: number;
  description: string | null;
  updated_at: string;
}

export interface SettingsAuditLogRow extends RowDataPacket {
  id: number;
  admin_id: number;
  admin_username: string | null;
  setting_key: string;
  old_value: string | null;
  new_value: string | null;
  ip_address: string | null;
  created_at: string;
}

interface SettingValidator {
  validate: (value: string) => string;
}

const ALLOWED_SETTINGS: Record<string, SettingValidator> = {
  store_name: {
    validate: (val) => {
      const trimmed = val.trim();
      if (!trimmed || trimmed.length > 120) {
        throw new BadRequestException('store_name must be between 1 and 120 characters');
      }
      return trimmed;
    },
  },
  store_hotline: {
    validate: (val) => {
      const trimmed = val.trim();
      if (trimmed.length > 40) {
        throw new BadRequestException('store_hotline must be at most 40 characters');
      }
      return trimmed;
    },
  },
  store_email: {
    validate: (val) => {
      const trimmed = val.trim();
      if (trimmed && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) || trimmed.length > 120)) {
        throw new BadRequestException('store_email must be a valid email address');
      }
      return trimmed;
    },
  },
  store_address: {
    validate: (val) => {
      const trimmed = val.trim();
      if (trimmed.length > 255) {
        throw new BadRequestException('store_address must be at most 255 characters');
      }
      return trimmed;
    },
  },
  default_theme: {
    validate: (val) => {
      const normalized = val.trim().toLowerCase();
      if (!['dark', 'light', 'system'].includes(normalized)) {
        throw new BadRequestException('default_theme must be one of: dark, light, system');
      }
      return normalized;
    },
  },
  vietqr_order_ttl_minutes: {
    validate: (val) => {
      const trimmed = val.trim();
      const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
      if (!Number.isSafeInteger(parsed) || parsed < 5 || parsed > 60) {
        throw new BadRequestException('vietqr_order_ttl_minutes must be an integer between 5 and 60');
      }
      return String(parsed);
    },
  },
};

const PUBLIC_SETTING_KEYS = new Set([
  'store_name',
  'store_hotline',
  'store_email',
  'store_address',
  'default_theme',
]);
@Injectable()
export class SettingsService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  private hashIp(ipAddress?: string): string | null {
    if (!ipAddress) {
      return null;
    }
    const salt = process.env.ANALYTICS_IP_SALT || process.env.JWT_SECRET;
    if (!salt) {
      return null;
    }
    return crypto.createHash('sha256').update(`${salt}:${ipAddress}`).digest('hex').slice(0, 32);
  }

  private maskAccountNo(accountNo?: string): string {
    if (!accountNo) {
      return 'Not configured (.env)';
    }
    if (accountNo.length <= 4) {
      return '****';
    }
    return `${'*'.repeat(Math.max(4, accountNo.length - 4))}${accountNo.slice(-4)}`;
  }

  async getPublicSettings(): Promise<Record<string, string>> {
    const rows = await this.db.query<SystemSettingRow>(
      'SELECT setting_key, setting_value FROM system_settings WHERE is_public = 1 ORDER BY setting_key ASC',
    );

    const result: Record<string, string> = {};
    for (const row of rows) {
      if (PUBLIC_SETTING_KEYS.has(row.setting_key)) {
        result[row.setting_key] = row.setting_value ?? '';
      }
    }

    return { ...result };
  }

  async getAdminSettings() {
    const [settings, auditLogs] = await Promise.all([
      this.db.query<SystemSettingRow>(
        `SELECT setting_key, setting_value, setting_group, is_public, description, updated_at
         FROM system_settings
         ORDER BY FIELD(setting_group, 'STORE', 'APPEARANCE', 'PAYMENT', 'SHIPPING', 'SYSTEM'), setting_key ASC`,
      ),
      this.getAuditLogs(50),
    ]);

    return {
      settings: settings.filter((row) => ALLOWED_SETTINGS[row.setting_key] !== undefined).map((row) => ({
        setting_key: row.setting_key,
        setting_value: row.setting_value ?? '',
        setting_group: row.setting_group,
        is_public: Boolean(row.is_public),
        description: row.description,
        updated_at: row.updated_at,
      })),
      env_security_status: {
        vietqr_bank_id: process.env.VIETQR_BANK_ID || 'MB',
        vietqr_account_masked: this.maskAccountNo(process.env.VIETQR_ACCOUNT_NO),
        vietqr_account_name: process.env.VIETQR_ACCOUNT_NAME || 'AKIBACORE STORE',
        webhook_secret_configured: Boolean(
          process.env.PAYMENT_WEBHOOK_SECRET &&
            process.env.PAYMENT_WEBHOOK_SECRET.length >= 32 &&
            !process.env.PAYMENT_WEBHOOK_SECRET.toLowerCase().includes('replace-with'),
        ),
        viettelpost_env_enabled: process.env.SHIPPING_FEATURE_VIETTELPOST === 'true',
      },
      audit_logs: auditLogs,
    };
  }

  async getAuditLogs(limit = 50): Promise<SettingsAuditLogRow[]> {
    const safeLimit = Math.min(200, Math.max(1, Math.trunc(limit)));
    return this.db.query<SettingsAuditLogRow>(
      `SELECT l.id, l.admin_id, u.username AS admin_username, l.setting_key, l.old_value, l.new_value, l.ip_address, l.created_at
       FROM settings_audit_logs l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ?`,
      [safeLimit],
    );
  }

  async updateSettings(
    adminId: number,
    updates: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<{ updated_keys: string[] }> {
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new BadRequestException('Invalid settings payload');
    }

    const entries = Object.entries(updates);
    if (entries.length === 0) {
      throw new BadRequestException('No settings provided to update');
    }

    const validatedEntries: Array<[string, string]> = [];
    for (const [key, rawValue] of entries) {
      const validator = ALLOWED_SETTINGS[key];
      if (!validator) {
        throw new BadRequestException(`Setting key "${key}" is not allowed or is managed exclusively via .env`);
      }
      if (typeof rawValue !== 'string' && typeof rawValue !== 'number' && typeof rawValue !== 'boolean') {
        throw new BadRequestException(`Invalid value type for setting "${key}"`);
      }
      const normalized = validator.validate(String(rawValue));
      validatedEntries.push([key, normalized]);
    }

    const hashedIp = this.hashIp(ipAddress);
    const updatedKeys: string[] = [];

    await this.db.transaction(async (tx) => {
      for (const [key, newValue] of validatedEntries) {
        const existing = await tx.one<SystemSettingRow>(
          'SELECT setting_key, setting_value FROM system_settings WHERE setting_key = ? FOR UPDATE',
          [key],
        );

        if (!existing) {
          throw new BadRequestException(`Setting "${key}" does not exist`);
        }

        const oldValue = existing.setting_value ?? '';
        if (oldValue === newValue) {
          continue;
        }

        await tx.execute(
          'UPDATE system_settings SET setting_value = ? WHERE setting_key = ?',
          [newValue, key],
        );

        await tx.execute(
          `INSERT INTO settings_audit_logs (admin_id, setting_key, old_value, new_value, ip_address)
           VALUES (?, ?, ?, ?, ?)`,
          [adminId, key, oldValue, newValue, hashedIp],
        );

        updatedKeys.push(key);
      }
    });

    return { updated_keys: updatedKeys };
  }
}
