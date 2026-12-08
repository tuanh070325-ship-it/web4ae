import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import dotenv from 'dotenv';
import { DbService } from '../../src/db/db.service.js';
import { SettingsService } from '../../src/settings/settings.service.js';

dotenv.config({ path: '.env' });

describe('Phase 5: Settings & Audit Logs E2E Suite', () => {
  let db: DbService;
  let settingsService: SettingsService;
  let adminUserId: number;
  let originalStoreName: string;

  beforeAll(async () => {
    db = new DbService();
    await db.onModuleInit();
    settingsService = new SettingsService(db);

    const admin = await db.one<RowDataPacket & { id: number }>(
      "SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id ASC LIMIT 1",
    );
    if (!admin) {
      throw new Error('No ADMIN user found in database for settings E2E test');
    }
    adminUserId = admin.id;

    const currentPublic = await settingsService.getPublicSettings();
    originalStoreName = currentPublic.store_name || 'AkibaCore';
  });

  afterAll(async () => {
    // Restore original store_name and clean up synthetic audit entries created by this test
    await db.execute(
      "UPDATE system_settings SET setting_value = ? WHERE setting_key = 'store_name'",
      [originalStoreName],
    );
    await db.execute(
      "DELETE FROM settings_audit_logs WHERE new_value = 'AkibaCore E2E Test' OR old_value = 'AkibaCore E2E Test'",
    );
    await db.onModuleDestroy();
  });

  it('TC1: getPublicSettings returns ONLY is_public=1 keys and never leaks private settings', async () => {
    const publicSettings = await settingsService.getPublicSettings();
    expect(publicSettings.store_name).toBeDefined();
    expect(publicSettings.default_theme).toBeDefined();
    expect(publicSettings.shipping_viettelpost_enabled).toBeUndefined();
    expect(publicSettings.vietqr_order_ttl_minutes).toBeUndefined();
  });

  it('TC2: updateSettings rejects non-whitelisted / bank credential keys (Single Source of Truth)', async () => {
    await expect(
      settingsService.updateSettings(adminUserId, {
        VIETQR_ACCOUNT_NO: '999999999999',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      settingsService.updateSettings(adminUserId, {
        unknown_key: 'malicious',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('TC3: updateSettings validates values, writes audit log with hashed IP, and invalidates cache immediately', async () => {
    // Prime cache first
    const before = await settingsService.getPublicSettings();
    expect(before.store_name).toBe(originalStoreName);

    const result = await settingsService.updateSettings(
      adminUserId,
      { store_name: 'AkibaCore E2E Test' },
      '127.0.0.1',
    );
    expect(result.updated_keys).toEqual(['store_name']);

    // Cache must be invalidated immediately
    const after = await settingsService.getPublicSettings();
    expect(after.store_name).toBe('AkibaCore E2E Test');

    // Audit log must exist and must NOT store raw IP
    const logs = await settingsService.getAuditLogs(10);
    const entry = logs.find((l) => l.setting_key === 'store_name' && l.new_value === 'AkibaCore E2E Test');
    expect(entry).toBeDefined();
    expect(entry?.admin_id).toBe(adminUserId);
    expect(entry?.old_value).toBe(originalStoreName);
    expect(entry?.ip_address).toBeTruthy();
    expect(entry?.ip_address).not.toBe('127.0.0.1');
  });

  it('TC4: getAdminSettings exposes masked bank env status without leaking raw secrets', async () => {
    const prevAccount = process.env.VIETQR_ACCOUNT_NO;
    process.env.VIETQR_ACCOUNT_NO = '09012345678';
    try {
      const adminData = await settingsService.getAdminSettings();
      expect(Array.isArray(adminData.settings)).toBe(true);
      expect(adminData.settings.some((s) => s.setting_key === 'vietqr_order_ttl_minutes')).toBe(true);
      expect(adminData.env_security_status.vietqr_bank_id).toBeTruthy();
      expect(adminData.env_security_status.vietqr_account_masked).toBe('*******5678');
      expect(adminData.env_security_status.vietqr_account_masked).not.toContain('0901234');
    } finally {
      if (prevAccount === undefined) {
        delete process.env.VIETQR_ACCOUNT_NO;
      } else {
        process.env.VIETQR_ACCOUNT_NO = prevAccount;
      }
    }
  });
});
