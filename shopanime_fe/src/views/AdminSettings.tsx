import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  History,
  Lock,
  Palette,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Store,
  Truck,
} from 'lucide-react';
import { apiGet, apiPut } from '../lib/api';
import type {
  AdminSettingsResponse,
  ApiResponse,
  EnvSecurityStatus,
  SettingsAuditLog,
  SystemSettingItem,
} from '../lib/types';
import { Toast } from '../components/ui/Toast';

const SETTING_LABELS: Record<string, string> = {
  store_name: 'Store Name',
  store_hotline: 'Support Hotline',
  store_email: 'Contact Email',
  store_address: 'Store / Warehouse Address',
  default_theme: 'Default Theme (Dark / Light)',
  maintenance_mode: 'Maintenance Mode',
  shipping_viettelpost_enabled: 'Enable ViettelPost API',
  vietqr_order_ttl_minutes: 'VietQR Order Hold Time (Minutes)',
};

const SETTING_DESCRIPTIONS: Record<string, string> = {
  store_name: 'Public display name of the store',
  store_hotline: 'Customer support phone number',
  store_email: 'Official contact email address',
  store_address: 'Storefront and fulfillment warehouse address',
  default_theme: 'Default theme for first-time visitors (dark | light | system)',
  maintenance_mode: 'Toggle store maintenance notice',
  shipping_viettelpost_enabled: 'Enable live ViettelPost API quotes (requires VIETTELPOST_TOKEN in .env)',
  vietqr_order_ttl_minutes: 'Hold duration for unpaid VietQR orders (minutes)',
};

export function AdminSettings() {
  const [settings, setSettings] = useState<SystemSettingItem[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [envStatus, setEnvStatus] = useState<EnvSecurityStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<SettingsAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; title: string; message?: string } | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditKeyFilter, setAuditKeyFilter] = useState('ALL');

  const applyResponse = (data: AdminSettingsResponse) => {
    setSettings(data.settings || []);
    setEnvStatus(data.env_security_status || null);
    setAuditLogs(data.audit_logs || []);
    const nextValues: Record<string, string> = {};
    for (const item of data.settings || []) {
      nextValues[item.setting_key] = item.setting_value ?? '';
    }
    setFormValues(nextValues);
  };

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await apiGet<ApiResponse<AdminSettingsResponse>>('/settings/admin');
      applyResponse(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load system settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const hasChanges = useMemo(() => {
    return settings.some((item) => (formValues[item.setting_key] ?? '') !== (item.setting_value ?? ''));
  }, [settings, formValues]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const changedPayload: Record<string, string> = {};
      for (const item of settings) {
        const nextVal = formValues[item.setting_key] ?? '';
        if (nextVal !== (item.setting_value ?? '')) {
          changedPayload[item.setting_key] = nextVal;
        }
      }

      if (Object.keys(changedPayload).length === 0) {
        setToast({
          type: 'info',
          title: 'No changes detected',
          message: 'All current settings are already up to date.',
        });
        return;
      }

      const res = await apiPut<ApiResponse<AdminSettingsResponse>>('/settings', {
        settings: changedPayload,
      });
      applyResponse(res.data);
      setToast({
        type: 'success',
        title: 'Settings saved successfully!',
        message: `Updated ${res.data.updated_keys?.length ?? Object.keys(changedPayload).length} item(s) and recorded in the Audit Log.`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        title: 'Failed to save settings',
        message: err instanceof Error ? err.message : 'Please check your input values and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetForm = () => {
    const resetValues: Record<string, string> = {};
    for (const item of settings) {
      resetValues[item.setting_key] = item.setting_value ?? '';
    }
    setFormValues(resetValues);
  };

  const groupedSettings = useMemo(() => {
    const groups: Record<string, SystemSettingItem[]> = {};
    for (const item of settings) {
      const group = item.setting_group || 'SYSTEM';
      if (!groups[group]) {
        groups[group] = [];
      }
      groups[group].push(item);
    }
    return groups;
  }, [settings]);

  const auditKeys = useMemo(() => {
    return Array.from(new Set(auditLogs.map((log) => log.setting_key))).sort();
  }, [auditLogs]);

  const filteredLogs = useMemo(() => {
    const keyword = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      const matchKey = auditKeyFilter === 'ALL' || log.setting_key === auditKeyFilter;
      const matchSearch =
        !keyword ||
        log.setting_key.toLowerCase().includes(keyword) ||
        (log.admin_username && log.admin_username.toLowerCase().includes(keyword)) ||
        (log.old_value && log.old_value.toLowerCase().includes(keyword)) ||
        (log.new_value && log.new_value.toLowerCase().includes(keyword));
      return matchKey && matchSearch;
    });
  }, [auditLogs, auditKeyFilter, auditSearch]);

  const renderGroupIcon = (group: string) => {
    switch (group) {
      case 'STORE':
        return <Store className="h-4 w-4 text-red-400" />;
      case 'APPEARANCE':
        return <Palette className="h-4 w-4 text-sky-400" />;
      case 'SHIPPING':
        return <Truck className="h-4 w-4 text-amber-400" />;
      default:
        return <Settings className="h-4 w-4 text-emerald-400" />;
    }
  };

  const renderFieldInput = (item: SystemSettingItem) => {
    const val = formValues[item.setting_key] ?? '';

    if (item.setting_key === 'default_theme') {
      return (
        <select
          value={val}
          onChange={(e) => setFormValues((prev) => ({ ...prev, [item.setting_key]: e.target.value }))}
          className="w-full rounded-lg border border-[#343d43] bg-[#101417] px-3 py-2 text-sm text-white focus:border-[#e63946] focus:outline-none"
        >
          <option value="dark">Dark Mode (AkibaCore Default)</option>
          <option value="light">Light Mode</option>
          <option value="system">System Preference</option>
        </select>
      );
    }

    if (item.setting_key === 'maintenance_mode' || item.setting_key === 'shipping_viettelpost_enabled') {
      return (
        <select
          value={val}
          onChange={(e) => setFormValues((prev) => ({ ...prev, [item.setting_key]: e.target.value }))}
          className="w-full rounded-lg border border-[#343d43] bg-[#101417] px-3 py-2 text-sm text-white focus:border-[#e63946] focus:outline-none"
        >
          <option value="false">Disabled (false)</option>
          <option value="true">Enabled (true)</option>
        </select>
      );
    }

    if (item.setting_key === 'vietqr_order_ttl_minutes') {
      return (
        <input
          type="number"
          min={5}
          max={60}
          value={val}
          onChange={(e) => setFormValues((prev) => ({ ...prev, [item.setting_key]: e.target.value }))}
          className="w-full rounded-lg border border-[#343d43] bg-[#101417] px-3 py-2 text-sm text-white focus:border-[#e63946] focus:outline-none"
        />
      );
    }

    return (
      <input
        type="text"
        value={val}
        onChange={(e) => setFormValues((prev) => ({ ...prev, [item.setting_key]: e.target.value }))}
        className="w-full rounded-lg border border-[#343d43] bg-[#101417] px-3 py-2 text-sm text-white focus:border-[#e63946] focus:outline-none"
      />
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {toast && (
        <Toast
          type={toast.type}
          title={toast.title}
          message={toast.message}
          onClose={() => setToast(null)}
        />
      )}

      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#273037] pb-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-black text-white">
            <Settings className="h-7 w-7 text-[#e63946]" />
            System Settings &amp; Audit Log
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Manage store details, default appearance, and configuration change audit logs (Admin RBAC).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSettings()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#343d43] bg-[#171d21] px-3.5 py-2 text-sm font-bold text-zinc-200 transition-colors hover:border-[#e63946] hover:text-white"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {hasChanges && (
            <button
              type="button"
              onClick={handleResetForm}
              className="inline-flex items-center gap-2 rounded-lg border border-[#343d43] bg-[#101417] px-3.5 py-2 text-sm font-bold text-zinc-300 transition-colors hover:text-white"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !hasChanges}
            className="inline-flex items-center gap-2 rounded-lg bg-[#e63946] px-4 py-2 text-sm font-black text-white shadow-[0_10px_24px_rgba(230,57,70,0.25)] transition-all hover:bg-[#ff4d5a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#273037] bg-[#171d21] p-12 text-center text-zinc-400">
          Loading system settings...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-6 text-center text-red-300">
          {error}
        </div>
      ) : (
        <>
          {/* Env Security Read-Only Card */}
          {envStatus && (
            <div className="rounded-xl border border-amber-500/30 bg-[#171d21] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg bg-amber-500/15 p-2 text-amber-400">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-white">
                      Security &amp; Banking Configuration (Single Source of Truth from .env)
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      VietQR beneficiary details and webhook secrets can only be configured via server environment variables and cannot be overridden in the database.
                    </p>
                  </div>
                </div>
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Read-Only Protected
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#273037] bg-[#101417] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">VietQR Bank</div>
                  <div className="mt-1 font-mono text-sm font-bold text-white">{envStatus.vietqr_bank_id}</div>
                </div>
                <div className="rounded-lg border border-[#273037] bg-[#101417] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Beneficiary Account</div>
                  <div className="mt-1 font-mono text-sm font-bold text-white">{envStatus.vietqr_account_masked}</div>
                </div>
                <div className="rounded-lg border border-[#273037] bg-[#101417] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Webhook Secret</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-bold">
                    {envStatus.webhook_secret_configured ? (
                      <span className="text-emerald-400">Configured</span>
                    ) : (
                      <span className="flex items-center gap-1 text-amber-400">
                        <ShieldAlert className="h-4 w-4" /> Dev/Placeholder Mode
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-[#273037] bg-[#101417] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">ViettelPost Flag (.env)</div>
                  <div className="mt-1 text-sm font-bold text-white">
                    {envStatus.viettelpost_env_enabled ? 'Enabled (Live API)' : 'Disabled (Fallback Matrix)'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Editable Settings Groups */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {Object.entries(groupedSettings).map(([group, items]) => (
              <div key={group} className="rounded-xl border border-[#273037] bg-[#171d21] p-5">
                <div className="mb-4 flex items-center justify-between border-b border-[#273037] pb-3">
                  <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-white">
                    {renderGroupIcon(group)}
                    {group}
                  </h2>
                  <span className="text-xs font-semibold text-zinc-500">{items.length} items</span>
                </div>

                <div className="space-y-4">
                  {items.map((item) => (
                    <div key={item.setting_key} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-sm font-bold text-zinc-200">
                          {SETTING_LABELS[item.setting_key] || item.setting_key}
                        </label>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            item.is_public
                              ? 'border border-sky-500/30 bg-sky-500/10 text-sky-300'
                              : 'border border-zinc-600 bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {item.is_public ? 'Public' : 'Private'}
                        </span>
                      </div>
                      {renderFieldInput(item)}
                      {(SETTING_DESCRIPTIONS[item.setting_key] || item.description) && (
                        <p className="text-xs text-zinc-500">{SETTING_DESCRIPTIONS[item.setting_key] || item.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Audit Logs Section */}
          <div className="rounded-xl border border-[#273037] bg-[#171d21] overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[#273037] p-5 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-black text-white">
                  <History className="h-5 w-5 text-[#e63946]" />
                  Configuration Audit Logs
                </h2>
                <p className="text-xs text-zinc-400">
                  Showing {filteredLogs.length} of {auditLogs.length} recent records (protected by ON DELETE RESTRICT foreign key).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Search key, admin, value..."
                    className="rounded-lg border border-[#343d43] bg-[#101417] py-1.5 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#e63946] focus:outline-none"
                  />
                </div>
                <select
                  value={auditKeyFilter}
                  onChange={(e) => setAuditKeyFilter(e.target.value)}
                  className="rounded-lg border border-[#343d43] bg-[#101417] px-3 py-1.5 text-xs text-white focus:border-[#e63946] focus:outline-none"
                >
                  <option value="ALL">All keys</option>
                  {auditKeys.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                {(auditSearch || auditKeyFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditSearch('');
                      setAuditKeyFilter('ALL');
                    }}
                    className="rounded-lg border border-[#343d43] px-2.5 py-1.5 text-xs font-bold text-zinc-300 hover:text-white"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                No matching audit log records found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-zinc-300">
                  <thead className="border-b border-[#273037] bg-[#101417] uppercase text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Admin</th>
                      <th className="px-4 py-3">Setting Key</th>
                      <th className="px-4 py-3">Old Value</th>
                      <th className="px-4 py-3">New Value</th>
                      <th className="px-4 py-3">IP Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#273037]">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.02]">
                        <td className="whitespace-nowrap px-4 py-3 text-zinc-400">
                          {new Date(log.created_at).toLocaleString('en-US')}
                        </td>
                        <td className="px-4 py-3 font-bold text-white">
                          {log.admin_username || `Admin #${log.admin_id}`}
                        </td>
                        <td className="px-4 py-3 font-mono text-sky-300">{log.setting_key}</td>
                        <td className="max-w-[180px] truncate px-4 py-3 text-zinc-500" title={log.old_value ?? ''}>
                          {log.old_value || '—'}
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3 font-semibold text-emerald-400" title={log.new_value ?? ''}>
                          {log.new_value || '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                          {log.ip_address ? `${log.ip_address.slice(0, 12)}…` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
