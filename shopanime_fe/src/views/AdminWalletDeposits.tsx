import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, Search, Users, Wallet, X } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { formatUsd } from '../lib/format';
import type {
  AdminWalletAccountRow,
  AdminWalletDepositRow,
  AdminWalletOverviewResponse,
  ApiResponse,
} from '../lib/types';
import {
  AdminEmptyState,
  AdminPage,
  AdminPaginationBar,
  AdminPanel,
  AdminTable,
  AdminToast,
  type AdminToastState,
  AdminToolbar,
  adminInputClass,
  adminSecondaryButtonClass,
  adminTableClass,
  adminTdClass,
  adminThClass,
} from '../components/admin/AdminUI';

function formatVnd(amount: number | string): string {
  const numeric = Math.round(Number(amount || 0));
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(numeric);
}

function formatExactTimestamp(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function toLocalDateKey(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function renderStatusBadge(status: string) {
  switch (status.toUpperCase()) {
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          COMPLETED
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300">
          <Clock className="h-3 w-3" />
          PENDING
        </span>
      );
    case 'CANCELLED':
      return (
        <span className="inline-flex items-center rounded-full border border-zinc-600/40 bg-zinc-700/30 px-2.5 py-0.5 text-xs font-bold text-zinc-300">
          CANCELLED
        </span>
      );
    case 'FAILED':
      return (
        <span className="inline-flex items-center rounded-full border border-red-500/35 bg-red-500/15 px-2.5 py-0.5 text-xs font-bold text-red-300">
          FAILED
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded-full border border-[#343d43] bg-[#101417] px-2.5 py-0.5 text-xs font-bold text-zinc-300">
          {status}
        </span>
      );
  }
}

export function AdminWalletDeposits() {
  const [overview, setOverview] = useState<AdminWalletOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<AdminToastState | null>(null);
  const [syncingId, setSyncingId] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<'logs' | 'accounts'>('logs');

  // Logs toolbar state
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  // Accounts toolbar state
  const [accountQuery, setAccountQuery] = useState('');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [accountSort, setAccountSort] = useState('balance_desc');
  const [accountPage, setAccountPage] = useState(1);
  const [accountLimit, setAccountLimit] = useState(10);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<ApiResponse<AdminWalletOverviewResponse>>('/admin/payments/deposits');
      setOverview(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customer wallet deposits');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSyncDeposit = async (row: AdminWalletDepositRow) => {
    setSyncingId(row.id);
    try {
      const res = await apiPost<ApiResponse<{ synced: boolean; status: string }>>(
        `/admin/payments/deposits/${row.id}/sync`,
        {},
      );
      await loadData();
      if (res.data.status === 'COMPLETED') {
        setToast({
          type: 'success',
          title: 'Deposit Credited',
          description: `${row.deposit_code} (${formatVnd(row.amount_vnd)}) verified on SePay and credited to ${row.email}.`,
        });
      } else {
        setToast({
          type: 'info',
          title: `Status: ${res.data.status}`,
          description: `SePay reported status ${res.data.status} for ${row.deposit_code}.`,
        });
      }
    } catch (err) {
      setToast({
        type: 'error',
        title: 'Verification Failed',
        description: err instanceof Error ? err.message : 'Unable to verify deposit on SePay.',
      });
    } finally {
      setSyncingId(null);
    }
  };

  const filteredDeposits = useMemo(() => {
    const list = overview?.deposits || [];
    const keyword = query.trim().toLowerCase();

    return list
      .filter((item) => {
        const matchesStatus = statusFilter === 'ALL' || item.status.toUpperCase() === statusFilter;
        const createdKey = toLocalDateKey(item.created_at);
        const matchesFrom = !dateFrom || (createdKey && createdKey >= dateFrom);
        const matchesTo = !dateTo || (createdKey && createdKey <= dateTo);
        const matchesKeyword =
          !keyword ||
          [item.deposit_code, item.username, item.email, item.full_name, item.description, item.gateway_status]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(keyword));
        return matchesStatus && matchesFrom && matchesTo && matchesKeyword;
      })
      .sort((a, b) => {
        if (sort === 'oldest') {
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        }
        if (sort === 'credited_newest') {
          const aTime = a.credited_at ? new Date(a.credited_at).getTime() : 0;
          const bTime = b.credited_at ? new Date(b.credited_at).getTime() : 0;
          return bTime - aTime || b.id - a.id;
        }
        if (sort === 'amount_desc') {
          return Number(b.amount_vnd) - Number(a.amount_vnd) || b.id - a.id;
        }
        if (sort === 'amount_asc') {
          return Number(a.amount_vnd) - Number(b.amount_vnd) || b.id - a.id;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime() || b.id - a.id;
      });
  }, [dateFrom, dateTo, overview?.deposits, query, sort, statusFilter]);

  const filteredAccounts = useMemo(() => {
    const list = overview?.accounts || [];
    const keyword = accountQuery.trim().toLowerCase();

    return list
      .filter((acc) => {
        const balance = Number(acc.wallet_balance_vnd || 0);
        const pending = Number(acc.pending_count || 0);
        const totalCount = Number(acc.total_deposits_count || 0);
        const matchesFilter =
          accountFilter === 'ALL' ||
          (accountFilter === 'HAS_BALANCE' && balance > 0) ||
          (accountFilter === 'HAS_DEPOSITS' && totalCount > 0) ||
          (accountFilter === 'HAS_PENDING' && pending > 0);
        const matchesKeyword =
          !keyword ||
          [acc.username, acc.email, acc.full_name]
            .filter(Boolean)
            .some((val) => String(val).toLowerCase().includes(keyword));
        return matchesFilter && matchesKeyword;
      })
      .sort((a, b) => {
        if (accountSort === 'deposited_desc') {
          return Number(b.total_credited_vnd) - Number(a.total_credited_vnd) || b.id - a.id;
        }
        if (accountSort === 'recent_deposit') {
          const aTime = a.last_deposit_at ? new Date(a.last_deposit_at).getTime() : 0;
          const bTime = b.last_deposit_at ? new Date(b.last_deposit_at).getTime() : 0;
          return bTime - aTime || b.id - a.id;
        }
        if (accountSort === 'username') {
          return a.username.localeCompare(b.username);
        }
        return Number(b.wallet_balance_vnd) - Number(a.wallet_balance_vnd) || Number(b.total_credited_vnd) - Number(a.total_credited_vnd);
      });
  }, [accountFilter, accountQuery, accountSort, overview?.accounts]);

  const logTotalPages = Math.max(1, Math.ceil(filteredDeposits.length / limit));
  const currentLogPage = Math.min(page, logTotalPages);
  const visibleDeposits = filteredDeposits.slice((currentLogPage - 1) * limit, currentLogPage * limit);

  const accTotalPages = Math.max(1, Math.ceil(filteredAccounts.length / accountLimit));
  const currentAccPage = Math.min(accountPage, accTotalPages);
  const visibleAccounts = filteredAccounts.slice((currentAccPage - 1) * accountLimit, currentAccPage * accountLimit);

  const resetLogFilters = () => {
    setQuery('');
    setStatusFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSort('newest');
    setPage(1);
  };

  const resetAccountFilters = () => {
    setAccountQuery('');
    setAccountFilter('ALL');
    setAccountSort('balance_desc');
    setAccountPage(1);
  };

  const inspectCustomerLogs = (acc: AdminWalletAccountRow) => {
    setQuery(acc.email);
    setStatusFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
    setActiveTab('logs');
  };

  const summary = overview?.summary;
  const rate = summary?.exchange_rate || 25000;

  return (
    <AdminPage
      title="Customer Wallet & Deposit Logs"
      description="Monitor customer wallet balances, top-up amounts, exact timestamps, and SePay verification for user support."
    >
      <AdminToast toast={toast} onClose={() => setToast(null)} />

      {/* Summary KPI Cards */}
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AdminPanel className="p-4">
          <div className="text-xs font-black uppercase tracking-wider text-zinc-500">Total Credited Top-Ups</div>
          <div className="mt-1.5 font-mono text-2xl font-black text-emerald-400 tabular-nums">
            {formatVnd(summary?.total_credited_vnd ?? 0)}
          </div>
          <div className="mt-1 text-xs font-semibold text-zinc-400">
            ≈ {formatUsd(summary?.total_credited_usd ?? 0)} ({summary?.completed_count ?? 0} completed)
          </div>
        </AdminPanel>

        <AdminPanel className="p-4">
          <div className="text-xs font-black uppercase tracking-wider text-zinc-500">Total Customer Balances</div>
          <div className="mt-1.5 font-mono text-2xl font-black text-white tabular-nums">
            {formatVnd(summary?.total_wallet_balance_vnd ?? 0)}
          </div>
          <div className="mt-1 text-xs font-semibold text-zinc-400">
            ≈ {formatUsd(summary?.total_wallet_balance_usd ?? 0)} across accounts
          </div>
        </AdminPanel>

        <AdminPanel className="p-4">
          <div className="text-xs font-black uppercase tracking-wider text-zinc-500">Pending Top-Ups</div>
          <div className="mt-1.5 font-mono text-2xl font-black text-amber-300 tabular-nums">
            {summary?.pending_count ?? 0}
          </div>
          <div className="mt-1 text-xs font-semibold text-zinc-400">
            Can be verified directly via SePay API
          </div>
        </AdminPanel>

        <AdminPanel className="p-4">
          <div className="text-xs font-black uppercase tracking-wider text-zinc-500">Cancelled / Failed</div>
          <div className="mt-1.5 font-mono text-2xl font-black text-zinc-300 tabular-nums">
            {summary?.failed_or_cancelled_count ?? 0}
          </div>
          <div className="mt-1 text-xs font-semibold text-zinc-400">
            Rate: 1 USD = {formatVnd(rate)}
          </div>
        </AdminPanel>
      </div>

      {/* View Tabs + Refresh */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`inline-flex h-10 items-center gap-2 rounded px-4 text-sm font-bold transition-colors ${
              activeTab === 'logs'
                ? 'bg-[#e63946] text-white'
                : 'border border-[#343d43] bg-[#171d21] text-zinc-300 hover:text-white'
            }`}
          >
            <Clock className="h-4 w-4" />
            Deposit Time Logs ({overview?.deposits.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`inline-flex h-10 items-center gap-2 rounded px-4 text-sm font-bold transition-colors ${
              activeTab === 'accounts'
                ? 'bg-[#e63946] text-white'
                : 'border border-[#343d43] bg-[#171d21] text-zinc-300 hover:text-white'
            }`}
          >
            <Users className="h-4 w-4" />
            Customer Wallet Balances ({overview?.accounts.length ?? 0})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className={adminSecondaryButtonClass}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-200">
          {error}
        </div>
      )}

      {activeTab === 'logs' ? (
        <>
          <AdminToolbar>
            <div className="relative min-w-[240px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search deposit code, email, username, note..."
                className={`${adminInputClass} w-full pl-9`}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
              className={adminInputClass}
            >
              <option value="ALL">All statuses</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="PENDING">PENDING</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="FAILED">FAILED</option>
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(event) => {
                setDateFrom(event.target.value);
                setPage(1);
              }}
              aria-label="From date"
              title="From date"
              className={adminInputClass}
            />

            <input
              type="date"
              value={dateTo}
              onChange={(event) => {
                setDateTo(event.target.value);
                setPage(1);
              }}
              aria-label="To date"
              title="To date"
              className={adminInputClass}
            />

            <select
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
              className={adminInputClass}
            >
              <option value="newest">Created: Newest</option>
              <option value="oldest">Created: Oldest</option>
              <option value="credited_newest">Credited: Newest</option>
              <option value="amount_desc">Amount: High to Low</option>
              <option value="amount_asc">Amount: Low to High</option>
            </select>

            <select
              value={limit}
              onChange={(event) => {
                setLimit(Number(event.target.value));
                setPage(1);
              }}
              className={adminInputClass}
            >
              <option value={10}>10 rows</option>
              <option value={20}>20 rows</option>
              <option value={50}>50 rows</option>
            </select>

            <button type="button" onClick={resetLogFilters} className={adminSecondaryButtonClass}>
              <X className="h-4 w-4" /> Reset
            </button>
          </AdminToolbar>

          {loading && !overview ? (
            <AdminEmptyState message="Loading deposit logs..." />
          ) : visibleDeposits.length === 0 ? (
            <AdminEmptyState message="No customer deposit records match the current filters." />
          ) : (
            <AdminTable>
              <table className={adminTableClass}>
                <thead className="border-b border-[#273037] bg-[#101417]">
                  <tr>
                    <th className={adminThClass}>Deposit Code &amp; Note</th>
                    <th className={adminThClass}>Customer Account</th>
                    <th className={adminThClass}>Top-Up Amount</th>
                    <th className={adminThClass}>Status / Gateway</th>
                    <th className={adminThClass}>Time Logs (YYYY-MM-DD HH:mm:ss)</th>
                    <th className={`${adminThClass} text-right`}>Support Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#273037]">
                  {visibleDeposits.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-white/[0.03]">
                      <td className={adminTdClass}>
                        <div className="font-mono text-xs font-bold text-white">{item.deposit_code}</div>
                        <div className="mt-1 max-w-[220px] truncate text-xs text-zinc-400" title={item.description || ''}>
                          {item.description || '—'}
                        </div>
                      </td>

                      <td className={adminTdClass}>
                        <div className="font-bold text-white">{item.full_name || item.username}</div>
                        <button
                          type="button"
                          onClick={() => {
                            setQuery(item.email);
                            setPage(1);
                          }}
                          className="text-left text-xs text-zinc-400 underline-offset-2 hover:text-red-300 hover:underline"
                          title="Filter logs by this email"
                        >
                          {item.email}
                        </button>
                        <div className="mt-1 font-mono text-[11px] font-semibold text-zinc-400">
                          Current Balance: <span className="text-white">{formatVnd(item.user_balance_vnd)}</span>
                        </div>
                      </td>

                      <td className={adminTdClass}>
                        <div className="font-mono text-sm font-black text-emerald-400 tabular-nums">
                          +{formatVnd(item.amount_vnd)}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-zinc-500">
                          ≈ {formatUsd(Number(item.amount_vnd || 0) / rate)}
                        </div>
                      </td>

                      <td className={adminTdClass}>
                        <div>{renderStatusBadge(item.status)}</div>
                        <div className="mt-1 font-mono text-[11px] text-zinc-500">
                          {item.gateway} · {item.gateway_status}
                        </div>
                      </td>

                      <td className={`${adminTdClass} font-mono text-xs leading-5`}>
                        <div>
                          <span className="text-zinc-500">Created: </span>
                          <span className="text-zinc-200">{formatExactTimestamp(item.created_at)}</span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Credited: </span>
                          <span className={item.credited_at ? 'font-bold text-emerald-400' : 'text-zinc-500'}>
                            {formatExactTimestamp(item.credited_at)}
                          </span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Updated: </span>
                          <span className="text-zinc-400">{formatExactTimestamp(item.updated_at)}</span>
                        </div>
                      </td>

                      <td className={`${adminTdClass} text-right`}>
                        {item.status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled={syncingId === item.id}
                            onClick={() => void handleSyncDeposit(item)}
                            className="inline-flex h-9 items-center gap-1.5 rounded border border-[#343d43] bg-[#101417] px-3 text-xs font-bold text-white transition-colors hover:border-red-500/70 disabled:opacity-60"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${syncingId === item.id ? 'animate-spin' : ''}`} />
                            {syncingId === item.id ? 'Checking...' : 'Verify SePay'}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-500">
                            <Wallet className="h-3.5 w-3.5" />
                            {item.status === 'COMPLETED' ? 'Credited' : 'Closed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTable>
          )}

          <AdminPaginationBar
            meta={{ page: currentLogPage, limit, total: filteredDeposits.length }}
            onPageChange={setPage}
          />
        </>
      ) : (
        <>
          <AdminToolbar>
            <div className="relative min-w-[240px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                value={accountQuery}
                onChange={(event) => {
                  setAccountQuery(event.target.value);
                  setAccountPage(1);
                }}
                placeholder="Search customer username, email, full name..."
                className={`${adminInputClass} w-full pl-9`}
              />
            </div>

            <select
              value={accountFilter}
              onChange={(event) => {
                setAccountFilter(event.target.value);
                setAccountPage(1);
              }}
              className={adminInputClass}
            >
              <option value="ALL">All accounts</option>
              <option value="HAS_BALANCE">Has balance (&gt; 0 ₫)</option>
              <option value="HAS_DEPOSITS">Has deposit history</option>
              <option value="HAS_PENDING">Has pending deposit</option>
            </select>

            <select
              value={accountSort}
              onChange={(event) => {
                setAccountSort(event.target.value);
                setAccountPage(1);
              }}
              className={adminInputClass}
            >
              <option value="balance_desc">Current Balance: High to Low</option>
              <option value="deposited_desc">Total Deposited: High to Low</option>
              <option value="recent_deposit">Latest Deposit Time</option>
              <option value="username">Username A-Z</option>
            </select>

            <select
              value={accountLimit}
              onChange={(event) => {
                setAccountLimit(Number(event.target.value));
                setAccountPage(1);
              }}
              className={adminInputClass}
            >
              <option value={10}>10 rows</option>
              <option value={20}>20 rows</option>
              <option value={50}>50 rows</option>
            </select>

            <button type="button" onClick={resetAccountFilters} className={adminSecondaryButtonClass}>
              <X className="h-4 w-4" /> Reset
            </button>
          </AdminToolbar>

          {loading && !overview ? (
            <AdminEmptyState message="Loading customer balances..." />
          ) : visibleAccounts.length === 0 ? (
            <AdminEmptyState message="No customer accounts match the current filters." />
          ) : (
            <AdminTable>
              <table className={adminTableClass}>
                <thead className="border-b border-[#273037] bg-[#101417]">
                  <tr>
                    <th className={adminThClass}>Customer</th>
                    <th className={adminThClass}>Current Balance</th>
                    <th className={adminThClass}>Total Deposited</th>
                    <th className={adminThClass}>Transactions</th>
                    <th className={adminThClass}>Latest Time Logs</th>
                    <th className={`${adminThClass} text-right`}>Logs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#273037]">
                  {visibleAccounts.map((acc) => (
                    <tr key={acc.id} className="transition-colors hover:bg-white/[0.03]">
                      <td className={adminTdClass}>
                        <div className="font-bold text-white">{acc.full_name || acc.username}</div>
                        <div className="text-xs text-zinc-400">
                          @{acc.username} · {acc.email}
                        </div>
                      </td>

                      <td className={adminTdClass}>
                        <div className="font-mono text-sm font-black text-white tabular-nums">
                          {formatVnd(acc.wallet_balance_vnd)}
                        </div>
                        <div className="font-mono text-xs text-zinc-500">
                          ≈ {formatUsd(Number(acc.wallet_balance_vnd || 0) / rate)}
                        </div>
                      </td>

                      <td className={adminTdClass}>
                        <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                          {formatVnd(acc.total_credited_vnd)}
                        </div>
                      </td>

                      <td className={`${adminTdClass} text-xs`}>
                        <div className="font-semibold text-zinc-200">
                          {Number(acc.completed_count || 0)} completed / {Number(acc.total_deposits_count || 0)} total
                        </div>
                        {Number(acc.pending_count || 0) > 0 && (
                          <div className="mt-0.5 font-bold text-amber-300">
                            {Number(acc.pending_count)} pending
                          </div>
                        )}
                      </td>

                      <td className={`${adminTdClass} font-mono text-xs leading-5`}>
                        <div>
                          <span className="text-zinc-500">Last Deposit: </span>
                          <span className="text-zinc-200">{formatExactTimestamp(acc.last_deposit_at)}</span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Last Credited: </span>
                          <span className={acc.last_credited_at ? 'text-emerald-400' : 'text-zinc-500'}>
                            {formatExactTimestamp(acc.last_credited_at)}
                          </span>
                        </div>
                      </td>

                      <td className={`${adminTdClass} text-right`}>
                        <button
                          type="button"
                          onClick={() => inspectCustomerLogs(acc)}
                          className="inline-flex h-9 items-center gap-1.5 rounded border border-[#343d43] bg-[#101417] px-3 text-xs font-bold text-zinc-200 transition-colors hover:border-red-500/70 hover:text-white"
                        >
                          View Logs
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTable>
          )}

          <AdminPaginationBar
            meta={{ page: currentAccPage, limit: accountLimit, total: filteredAccounts.length }}
            onPageChange={setAccountPage}
          />
        </>
      )}
    </AdminPage>
  );
}
