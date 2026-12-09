import type { FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet as WalletIcon,
} from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { formatOrderDateTime } from '../lib/orderDisplay';
import { formatUsd } from '../lib/format';
import { closeSePayPopup, submitSePayPgCheckoutForm } from '../lib/sepayPg';
import type { ApiResponse, CustomerWalletResponse, WalletDepositInit } from '../lib/types';

const PRESET_AMOUNTS_VND = [2000, 50000, 100000, 200000, 500000, 1000000] as const;
const SEPAY_POLL_INTERVAL_MS = 5000;
const SEPAY_MAX_POLL_DURATION_MS = 15 * 60 * 1000;

function formatVnd(amount: number | string): string {
  const numeric = Math.round(Number(amount || 0));
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(numeric);
}

function getDepositStatusBadge(status: string) {
  switch (status.toUpperCase()) {
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          Completed
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
          <Clock className="h-3 w-3" />
          Pending
        </span>
      );
    case 'CANCELLED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-600/40 bg-zinc-700/30 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
          Cancelled
        </span>
      );
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-red-500/35 bg-red-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-red-300">
          Failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded-full border border-[#2e333d] bg-[#242730] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-300">
          {status}
        </span>
      );
  }
}

export function Wallet() {
  const [searchParams, setSearchParams] = useSearchParams();
  const callbackState = searchParams.get('deposit');
  const callbackCode = searchParams.get('code');

  const [wallet, setWallet] = useState<CustomerWalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [amountInput, setAmountInput] = useState('100000');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [syncingCode, setSyncingCode] = useState<string | null>(null);
  const [pollingCode, setPollingCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const activePopupRef = useRef<Window | null>(null);
  const pollStartedAtRef = useRef<number>(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<ApiResponse<CustomerWalletResponse>>('/payments/wallet');
      setWallet(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wallet information');
    } finally {
      setLoading(false);
    }
  }, []);

  const syncDepositCode = useCallback(
    async (depositCode: string, options?: { hint?: string | null; silentPending?: boolean }) => {
      const hint = options?.hint;
      const silentPending = options?.silentPending ?? false;
      if (!silentPending) {
        setSyncingCode(depositCode);
      }
      try {
        const res = await apiPost<
          ApiResponse<CustomerWalletResponse & { synced: boolean; already_completed: boolean; status: string }>
        >('/payments/wallet/deposit/sync', {
          deposit_code: depositCode,
          callback_hint: hint || undefined,
        });
        setWallet({
          balance_vnd: res.data.balance_vnd,
          balance_usd: res.data.balance_usd,
          exchange_rate: res.data.exchange_rate,
          deposits: res.data.deposits,
        });

        if (res.data.status === 'COMPLETED') {
          setPollingCode((current) => (current === depositCode ? null : current));
          closeSePayPopup(activePopupRef.current);
          activePopupRef.current = null;
          setNotice({
            type: 'success',
            text: res.data.synced
              ? `Deposit ${depositCode} confirmed! Your wallet balance has been credited.`
              : `Deposit ${depositCode} is already completed and credited to your balance.`,
          });
          return 'COMPLETED';
        }

        if (hint === 'cancel' || res.data.status === 'CANCELLED') {
          setPollingCode((current) => (current === depositCode ? null : current));
          closeSePayPopup(activePopupRef.current);
          activePopupRef.current = null;
          setNotice({
            type: 'warning',
            text: `Deposit ${depositCode} was cancelled. No funds were charged.`,
          });
          return 'CANCELLED';
        }

        if (hint === 'error' || res.data.status === 'FAILED') {
          setPollingCode((current) => (current === depositCode ? null : current));
          closeSePayPopup(activePopupRef.current);
          activePopupRef.current = null;
          setNotice({
            type: 'error',
            text: `Deposit ${depositCode} failed on SePay Gateway. Please try again.`,
          });
          return 'FAILED';
        }

        if (!silentPending) {
          setNotice({
            type: 'warning',
            text: `Deposit ${depositCode} is currently ${res.data.status}. Auto-checking SePay every 5 seconds...`,
          });
        }
        return 'PENDING';
      } catch (err) {
        if (!silentPending) {
          setNotice({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to verify deposit status.',
          });
        }
        return 'ERROR';
      } finally {
        if (!silentPending) {
          setSyncingCode(null);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (callbackCode) {
      void syncDepositCode(callbackCode, { hint: callbackState }).finally(() => {
        if (window.opener && !window.opener.closed) {
          window.close();
          return;
        }
        setSearchParams({}, { replace: true });
      });
      setLoading(false);
      return;
    }
    void loadWallet();
  }, [callbackCode, callbackState, loadWallet, setSearchParams, syncDepositCode]);

  // Auto-poll SePay every 5s for the active pending deposit (or latest recent pending deposit)
  const latestPendingCode = useMemo(() => {
    if (pollingCode) {
      return pollingCode;
    }
    const list = wallet?.deposits || [];
    const recentCutoff = Date.now() - SEPAY_MAX_POLL_DURATION_MS;
    const recentPending = list.find(
      (item) => item.status === 'PENDING' && new Date(item.created_at).getTime() >= recentCutoff,
    );
    return recentPending?.deposit_code ?? null;
  }, [pollingCode, wallet?.deposits]);

  useEffect(() => {
    if (!latestPendingCode) {
      return;
    }
    if (!pollStartedAtRef.current) {
      pollStartedAtRef.current = Date.now();
    }

    const timer = window.setInterval(() => {
      if (Date.now() - pollStartedAtRef.current >= SEPAY_MAX_POLL_DURATION_MS) {
        setPollingCode(null);
        window.clearInterval(timer);
        return;
      }
      void syncDepositCode(latestPendingCode, { silentPending: true });
    }, SEPAY_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [latestPendingCode, syncDepositCode]);

  useEffect(() => {
    return () => {
      closeSePayPopup(activePopupRef.current);
    };
  }, []);

  const handleDepositSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    const numericAmount = Number(amountInput);
    if (!Number.isSafeInteger(numericAmount) || numericAmount < 2000 || numericAmount > 500_000_000) {
      setSubmitError('Please enter a whole VND amount between 2,000 and 500,000,000.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiPost<ApiResponse<WalletDepositInit>>('/payments/wallet/deposit', {
        amount_vnd: numericAmount,
        description: descriptionInput.trim() || undefined,
      });
      closeSePayPopup(activePopupRef.current);
      activePopupRef.current = submitSePayPgCheckoutForm(res.data, { openInPopup: true });
      pollStartedAtRef.current = Date.now();
      setPollingCode(res.data.deposit_code);
      setNotice({
        type: 'warning',
        text: `SePay payment window opened for ${res.data.deposit_code}. Auto-checking every 5s and closing popup automatically after payment.`,
      });
      await loadWallet();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to initialize SePay top-up.');
    } finally {
      setSubmitting(false);
    }
  };

  const stats = useMemo(() => {
    const list = wallet?.deposits || [];
    const completed = list.filter((d) => d.status === 'COMPLETED');
    const pendingCount = list.filter((d) => d.status === 'PENDING').length;
    const totalDepositedVnd = completed.reduce((sum, item) => sum + Number(item.amount_vnd || 0), 0);
    return {
      totalDepositedVnd,
      completedCount: completed.length,
      pendingCount,
    };
  }, [wallet?.deposits]);

  const filteredDeposits = useMemo(() => {
    const list = wallet?.deposits || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((item) => {
      const matchStatus = statusFilter === 'ALL' || item.status.toUpperCase() === statusFilter;
      const matchQuery =
        !q ||
        item.deposit_code.toLowerCase().includes(q) ||
        (item.description && item.description.toLowerCase().includes(q));
      return matchStatus && matchQuery;
    });
  }, [wallet?.deposits, searchQuery, statusFilter]);

  const parsedPreviewAmount = Number(amountInput);
  const previewUsd =
    Number.isFinite(parsedPreviewAmount) && parsedPreviewAmount > 0 && wallet?.exchange_rate
      ? parsedPreviewAmount / wallet.exchange_rate
      : 0;

  return (
    <div className="min-h-[calc(100vh-72px)] w-full bg-[#181a1f] px-4 py-8 text-[#a0a5b1] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-[#2e333d] pb-5 sm:flex-row sm:items-center">
          <div>
            <div className="mb-1.5 flex items-center gap-2 text-xs font-black uppercase tracking-[0.22em] text-[#e63946]">
              <WalletIcon className="h-4 w-4" />
              AkibaCore Member Wallet
            </div>
            <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
              Account Top-Up &amp; Deposit History
            </h1>
            <p className="mt-1 text-sm text-[#a0a5b1]">
              Add funds securely via SePay Payment Gateway and track every top-up transaction.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/profile"
              className="inline-flex min-h-[44px] items-center rounded-lg border border-[#2e333d] bg-[#1a1b22] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#242730]"
            >
              Back to Profile
            </Link>
            <button
              type="button"
              onClick={() => void loadWallet()}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#2e333d] bg-[#242730] px-4 text-sm font-semibold text-white transition-colors hover:border-[#e63946]/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Callback / Sync Notice */}
        {notice && (
          <div
            className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm font-medium ${
              notice.type === 'success'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : notice.type === 'warning'
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                  : 'border-red-500/35 bg-red-500/10 text-red-200'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3.5 text-sm text-red-200">
            {error}
          </div>
        )}

        {/* Top Grid: Balance Overview + Top-Up Form */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
          {/* Balance Card */}
          <section className="relative overflow-hidden rounded-xl border border-[#2e333d] bg-[#1a1b22] p-6">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#e63946]" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.2em] text-[#5e6677]">
                  Available Balance
                </p>
                <div className="mt-2 font-mono text-3xl font-black tracking-tight text-white tabular-nums sm:text-4xl">
                  {loading && !wallet ? '---' : formatVnd(wallet?.balance_vnd ?? 0)}
                </div>
                <p className="mt-1.5 text-xs font-semibold text-[#a0a5b1]">
                  Equivalent to{' '}
                  <span className="font-mono text-white">
                    {formatUsd(wallet?.balance_usd ?? 0)}
                  </span>{' '}
                  {wallet?.exchange_rate ? `(1 USD = ${formatVnd(wallet.exchange_rate)})` : ''}
                </p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#e63946]/30 bg-[#e63946]/15 text-[#e63946]">
                <WalletIcon className="h-6 w-6" />
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3 border-t border-[#2e333d] pt-5">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#5e6677]">
                  Total Credited
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                  {formatVnd(stats.totalDepositedVnd)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#5e6677]">
                  Completed
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {stats.completedCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#5e6677]">
                  Pending
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-amber-300 tabular-nums">
                  {stats.pendingCount}
                </div>
              </div>
            </div>

            {latestPendingCode && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-300" />
                  Auto-checking SePay every 5s for <span className="font-mono font-bold text-white">{latestPendingCode}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void syncDepositCode(latestPendingCode)}
                  disabled={syncingCode === latestPendingCode}
                  className="font-bold text-white underline hover:text-amber-200 disabled:opacity-60"
                >
                  Check Now
                </button>
              </div>
            )}

            <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#2e333d] bg-[#111216] p-3.5 text-xs leading-relaxed text-[#a0a5b1]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Deposits are processed via SePay Payment Gateway. Your balance is credited automatically once the transfer is confirmed.
              </span>
            </div>
          </section>

          {/* Top-Up Form */}
          <section className="rounded-xl border border-[#2e333d] bg-[#1a1b22] p-6">
            <div className="mb-5 flex items-center justify-between border-b border-[#2e333d] pb-3.5">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-black text-white">
                  <CreditCard className="h-5 w-5 text-[#e63946]" />
                  Top Up Balance
                </h2>
                <p className="mt-0.5 text-xs text-[#a0a5b1]">
                  Select a quick preset or enter a custom amount in VND (minimum 2,000 ₫).
                </p>
              </div>
            </div>

            <form onSubmit={handleDepositSubmit} className="space-y-5">
              <div>
                <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-[#a0a5b1]">
                  Quick Amount
                </span>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {PRESET_AMOUNTS_VND.map((preset) => {
                    const active = Number(amountInput) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(String(preset))}
                        className={`min-h-[44px] rounded-lg border px-3 font-mono text-sm font-bold transition-colors ${
                          active
                            ? 'border-[#e63946] bg-[#e63946]/15 text-white'
                            : 'border-[#2e333d] bg-[#242730] text-[#a0a5b1] hover:border-zinc-500 hover:text-white'
                        }`}
                      >
                        {formatVnd(preset)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="wallet-deposit-amount"
                    className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#a0a5b1]"
                  >
                    Custom Amount (VND)
                  </label>
                  <input
                    id="wallet-deposit-amount"
                    type="number"
                    min={2000}
                    max={500000000}
                    step={1000}
                    required
                    value={amountInput}
                    onChange={(event) => setAmountInput(event.target.value)}
                    placeholder="100000"
                    className="h-12 w-full rounded-lg border border-[#2e333d] bg-[#111216] px-3.5 font-mono text-sm font-bold text-white placeholder-[#5e6677] outline-none transition-colors focus:border-[#e63946]"
                  />
                  {previewUsd > 0 && (
                    <p className="mt-1 text-[11px] font-medium text-[#5e6677]">
                      Approx. <span className="font-mono text-[#a0a5b1]">{formatUsd(previewUsd)}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="wallet-deposit-note"
                    className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#a0a5b1]"
                  >
                    Note (Optional)
                  </label>
                  <input
                    id="wallet-deposit-note"
                    type="text"
                    maxLength={180}
                    value={descriptionInput}
                    onChange={(event) => setDescriptionInput(event.target.value)}
                    placeholder="e.g. Monthly manga budget"
                    className="h-12 w-full rounded-lg border border-[#2e333d] bg-[#111216] px-3.5 text-sm text-white placeholder-[#5e6677] outline-none transition-colors focus:border-[#e63946]"
                  />
                </div>
              </div>

              {submitError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-300">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e63946] px-5 text-sm font-black uppercase tracking-wide text-white transition-colors hover:bg-[#ff315a] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CreditCard className="h-4 w-4" />
                {submitting ? 'Redirecting to SePay...' : 'Top Up via SePay Gateway'}
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>

        {/* Deposit History Table */}
        <section className="overflow-hidden rounded-xl border border-[#2e333d] bg-[#1a1b22]">
          <div className="flex flex-col justify-between gap-4 border-b border-[#2e333d] p-5 md:flex-row md:items-center">
            <div>
              <h2 className="text-lg font-black text-white">Deposit History</h2>
              <p className="mt-0.5 text-xs text-[#a0a5b1]">
                Showing {filteredDeposits.length} of {wallet?.deposits.length ?? 0} top-up record(s)
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5e6677]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search code or note..."
                  className="h-11 w-full rounded-lg border border-[#2e333d] bg-[#111216] pl-9 pr-3 text-sm text-white placeholder-[#5e6677] outline-none focus:border-[#e63946]"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['ALL', 'COMPLETED', 'PENDING', 'CANCELLED', 'FAILED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`min-h-[36px] rounded-lg px-3 text-xs font-bold transition-colors ${
                      statusFilter === st
                        ? 'bg-[#e63946] text-white'
                        : 'bg-[#242730] text-[#a0a5b1] hover:text-white'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading && !wallet ? (
            <div className="p-10 text-center text-sm text-[#a0a5b1]">Loading deposit history...</div>
          ) : filteredDeposits.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-white">No deposit records found</p>
              <p className="mt-1 text-xs text-[#5e6677]">
                Your top-up transactions will appear here once you create a deposit.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#2e333d] bg-[#111216] text-[11px] font-black uppercase tracking-wider text-[#5e6677]">
                  <tr>
                    <th className="px-5 py-3.5">Deposit Code</th>
                    <th className="px-5 py-3.5">Amount</th>
                    <th className="px-5 py-3.5">Gateway</th>
                    <th className="px-5 py-3.5">Note</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5">Created</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2e333d]">
                  {filteredDeposits.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-[#242730]/50">
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs font-bold text-white">
                        {item.deposit_code}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 font-mono text-sm font-black text-emerald-400 tabular-nums">
                        +{formatVnd(item.amount_vnd)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs font-semibold text-[#a0a5b1]">
                        {item.gateway}
                      </td>
                      <td className="max-w-[220px] truncate px-5 py-3.5 text-xs text-[#a0a5b1]">
                        {item.description || '—'}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5">{getDepositStatusBadge(item.status)}</td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs text-[#a0a5b1]">
                        {formatOrderDateTime(item.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3.5 text-right">
                        {item.status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled={syncingCode === item.deposit_code}
                            onClick={() => void syncDepositCode(item.deposit_code)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#2e333d] bg-[#242730] px-3 text-xs font-bold text-white transition-colors hover:border-[#e63946] disabled:opacity-60"
                          >
                            <RefreshCw className={`h-3 w-3 ${syncingCode === item.deposit_code ? 'animate-spin' : ''}`} />
                            {syncingCode === item.deposit_code ? 'Checking...' : 'Verify'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#5e6677]">
                            {item.credited_at ? formatOrderDateTime(item.credited_at) : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
