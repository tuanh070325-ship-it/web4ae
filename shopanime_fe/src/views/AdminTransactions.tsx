import type { FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldCheck, RefreshCw, Search, CreditCard, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { closeSePayPopup, submitSePayPgCheckoutForm } from '../lib/sepayPg';
import type { AdminTestSePayInit, AdminTestSePayStatus, ApiResponse, PaymentTransaction } from '../lib/types';

const ADMIN_SEPAY_POLL_INTERVAL_MS = 5000;
const ADMIN_SEPAY_MAX_POLL_MS = 15 * 60 * 1000;

export function AdminTransactions() {
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchParams] = useSearchParams();
  const sepayTestCallback = searchParams.get('sepay_test');
  const sepayTestInvoice = searchParams.get('invoice');

  const [resolvingId, setResolvingId] = useState<number | null>(null);
  const [showTestSePay, setShowTestSePay] = useState(false);
  const [testAmount, setTestAmount] = useState('10000');
  const [testDescription, setTestDescription] = useState('Test thanh toan SePay Admin');
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [checkInvoiceInput, setCheckInvoiceInput] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [pollingInvoice, setPollingInvoice] = useState<string | null>(null);
  const [testStatusResult, setTestStatusResult] = useState<AdminTestSePayStatus | null>(null);
  const activeSePayPopupRef = useRef<Window | null>(null);
  const pollStartRef = useRef<number>(0);

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const res = await apiGet<ApiResponse<PaymentTransaction[]>>('/admin/payments/transactions');
      setTransactions(res.data || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transactions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchTransactions();
  }, []);

  useEffect(() => {
    if (!sepayTestInvoice) {
      return;
    }
    setShowTestSePay(true);
    setCheckInvoiceInput(sepayTestInvoice);
    if (sepayTestCallback === 'success') {
      setCheckingStatus(true);
      apiPost<ApiResponse<AdminTestSePayStatus>>('/admin/payments/test-sepay/check', {
        invoice_number: sepayTestInvoice,
      })
        .then((res) => setTestStatusResult(res.data))
        .catch((err) => setTestError(err instanceof Error ? err.message : 'Unable to verify SePay status'))
        .finally(() => setCheckingStatus(false));
    }
  }, [sepayTestCallback, sepayTestInvoice]);

  const handleResolve = async (id: number) => {
    const note = prompt('Enter reconciliation note:');
    if (!note) {
      return;
    }

    setResolvingId(id);
    try {
      await apiPost(`/admin/payments/transactions/${id}/resolve`, { note });
      await fetchTransactions();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to resolve transaction');
    } finally {
      setResolvingId(null);
    }
  };

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      const matchStatus = statusFilter === 'ALL' || t.status === statusFilter;
      const matchSearch =
        !search ||
        t.transaction_code.toLowerCase().includes(search.toLowerCase()) ||
        (t.content && t.content.toLowerCase().includes(search.toLowerCase())) ||
        (t.order_id && String(t.order_id).includes(search));
      return matchStatus && matchSearch;
    });
  }, [transactions, statusFilter, search]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'MATCHED':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">MATCHED</span>;
      case 'UNDERPAID':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">UNDERPAID</span>;
      case 'OVERPAID':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30">OVERPAID</span>;
      case 'DUPLICATE_PAYMENT':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/30">DUPLICATE</span>;
      case 'EXPIRED_PAYMENT':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-500/20 text-red-400 border border-red-500/30">EXPIRED</span>;
      case 'ORPHAN_PAYMENT':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">ORPHAN</span>;
      default:
        return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-gray-600 text-white">{status}</span>;
    }
  };

  const pollSePayInvoice = useCallback(async (invoiceNumber: string, silent = false) => {
    if (!silent) {
      setCheckingStatus(true);
    }
    try {
      const res = await apiPost<ApiResponse<AdminTestSePayStatus>>('/admin/payments/test-sepay/check', {
        invoice_number: invoiceNumber,
      });
      setTestStatusResult(res.data);
      if (res.data.paid) {
        setPollingInvoice(null);
        closeSePayPopup(activeSePayPopupRef.current);
        activeSePayPopupRef.current = null;
      }
      return res.data.paid;
    } catch (err) {
      if (!silent) {
        setTestError(err instanceof Error ? err.message : 'Unable to check SePay invoice status');
      }
      return false;
    } finally {
      if (!silent) {
        setCheckingStatus(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!pollingInvoice) {
      return;
    }
    const timer = window.setInterval(() => {
      if (Date.now() - pollStartRef.current >= ADMIN_SEPAY_MAX_POLL_MS) {
        setPollingInvoice(null);
        window.clearInterval(timer);
        return;
      }
      void pollSePayInvoice(pollingInvoice, true);
    }, ADMIN_SEPAY_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [pollSePayInvoice, pollingInvoice]);

  useEffect(() => {
    return () => {
      closeSePayPopup(activeSePayPopupRef.current);
    };
  }, []);

  const handleStartSePayTest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTestError(null);
    setTestLoading(true);
    try {
      const res = await apiPost<ApiResponse<AdminTestSePayInit>>('/admin/payments/test-sepay', {
        amount: Number(testAmount),
        description: testDescription,
      });
      closeSePayPopup(activeSePayPopupRef.current);
      activeSePayPopupRef.current = submitSePayPgCheckoutForm(res.data, { openInPopup: true });
      setCheckInvoiceInput(res.data.invoice_number);
      setTestStatusResult(null);
      pollStartRef.current = Date.now();
      setPollingInvoice(res.data.invoice_number);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Failed to initialize SePay test payment');
    } finally {
      setTestLoading(false);
    }
  };

  const handleCheckSePayInvoice = async () => {
    const trimmed = checkInvoiceInput.trim();
    if (!trimmed) {
      setTestError('Please enter an invoice number to check');
      return;
    }
    setTestError(null);
    await pollSePayInvoice(trimmed, false);
  };

  const formatVnd = (amount: number | string) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(amount));
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#2e333d]">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <ShieldCheck className="w-7 h-7 text-red-500" />
            Transaction Reconciliation
          </h1>
          <p className="text-sm text-gray-400 mt-1">Bank balance movements and incoming SePay / VietQR transfers</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTestSePay((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-all ${
              showTestSePay
                ? 'bg-[#e63946] border-[#e63946] text-white'
                : 'bg-[#24262f] hover:bg-[#2e333d] border-[#2e333d] text-white'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            Test SePay Gateway
          </button>
          <button
            onClick={fetchTransactions}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#24262f] hover:bg-[#2e333d] border border-[#2e333d] text-white rounded-lg text-sm transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Admin Test SePay Payment Gateway Panel */}
      {showTestSePay && (
        <div className="bg-[#1a1b22] p-5 rounded-xl border border-[#2e333d] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2e333d] pb-3">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-[#e63946]" />
                Test SePay Payment Gateway
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Create a test checkout session with custom VND amount and description via SePay Gateway, then verify payment status directly from SePay.
              </p>
            </div>
          </div>

          {sepayTestCallback === 'error' && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              SePay Gateway returned a payment error for invoice <span className="font-mono font-bold">{sepayTestInvoice}</span>.
            </div>
          )}
          {sepayTestCallback === 'cancel' && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              SePay Gateway checkout was cancelled for invoice <span className="font-mono font-bold">{sepayTestInvoice}</span>.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <form onSubmit={handleStartSePayTest} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="test-sepay-amount" className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                    Amount (VND)
                  </label>
                  <input
                    id="test-sepay-amount"
                    type="number"
                    min={1000}
                    max={500000000}
                    step={1000}
                    required
                    value={testAmount}
                    onChange={(e) => setTestAmount(e.target.value)}
                    placeholder="10000"
                    className="w-full px-3.5 py-2.5 bg-[#24262f] border border-[#2e333d] rounded-lg text-sm font-mono text-white placeholder-gray-500 focus:border-[#e63946] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="test-sepay-desc" className="block text-xs font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                    Description / Memo
                  </label>
                  <input
                    id="test-sepay-desc"
                    type="text"
                    maxLength={200}
                    required
                    value={testDescription}
                    onChange={(e) => setTestDescription(e.target.value)}
                    placeholder="Test thanh toan SePay Admin"
                    className="w-full px-3.5 py-2.5 bg-[#24262f] border border-[#2e333d] rounded-lg text-sm text-white placeholder-gray-500 focus:border-[#e63946] focus:outline-none"
                  />
                </div>
              </div>

              {testError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-300">
                  {testError}
                </div>
              )}

              <button
                type="submit"
                disabled={testLoading}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#e63946] hover:bg-red-600 text-white rounded-lg text-sm font-bold transition-colors disabled:opacity-60"
              >
                <CreditCard className="w-4 h-4" />
                {testLoading ? 'Redirecting to SePay...' : 'Pay with SePay Gateway'}
              </button>
            </form>

            <div className="rounded-xl border border-[#2e333d] bg-[#14151b] p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Verify Test Invoice on SePay
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={checkInvoiceInput}
                  onChange={(e) => setCheckInvoiceInput(e.target.value)}
                  placeholder="ADMIN-TEST-..."
                  className="flex-1 px-3 py-2 bg-[#24262f] border border-[#2e333d] rounded-lg text-xs font-mono text-white placeholder-gray-500 focus:border-[#e63946] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCheckSePayInvoice}
                  disabled={checkingStatus}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#24262f] hover:bg-[#2e333d] border border-[#2e333d] text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                  {checkingStatus ? 'Checking...' : 'Check Status'}
                </button>
              </div>

              {testStatusResult && (
                <div className="rounded-lg border border-[#2e333d] bg-[#1a1b22] p-3 text-xs space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Invoice:</span>
                    <span className="font-mono font-bold text-white">{testStatusResult.invoice_number}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">Gateway Status:</span>
                    <span className={`font-mono font-bold ${testStatusResult.paid ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {testStatusResult.gateway_status}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 pt-1 border-t border-[#2e333d]">
                    <span className="text-gray-400">Result:</span>
                    {testStatusResult.paid ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Payment Received {testStatusResult.amount ? `(${formatVnd(testStatusResult.amount)})` : ''}
                      </span>
                    ) : (
                      <span className="text-gray-300 font-semibold">Not paid yet</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 items-center justify-between bg-[#1a1b22] p-4 rounded-xl border border-[#2e333d]">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by transaction ID, memo, order ID..."
            className="w-full pl-10 pr-4 py-2 bg-[#24262f] border border-[#2e333d] rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          {['ALL', 'MATCHED', 'UNDERPAID', 'OVERPAID', 'DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'ORPHAN_PAYMENT'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === st
                  ? 'bg-red-500 text-white shadow-[0_0_10px_rgba(230,57,70,0.4)]'
                  : 'bg-[#24262f] text-gray-400 hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-[#1a1b22] rounded-xl border border-[#2e333d] overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-gray-400">Loading transaction records...</div>
        ) : error ? (
          <div className="p-8 text-center text-red-400">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-gray-400">No matching transactions found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-300">
              <thead className="bg-[#20222a] text-xs uppercase text-gray-400 border-b border-[#2e333d]">
                <tr>
                  <th className="py-3 px-4">Transaction ID</th>
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Accumulated</th>
                  <th className="py-3 px-4">Transfer Memo</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2e333d]">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-[#24262f]/50 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-white">{t.transaction_code}</td>
                    <td className="py-3 px-4">
                      {t.order_id ? (
                        <a href={`/orders/${t.order_id}`} className="text-red-400 hover:underline font-bold">
                          #{t.order_id}
                        </a>
                      ) : (
                        <span className="text-gray-500 italic">Unmatched</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-white">{formatVnd(t.amount)}</td>
                    <td className="py-3 px-4 text-right font-medium text-gray-400">{formatVnd(t.order_paid_total)}</td>
                    <td className="py-3 px-4 max-w-xs truncate font-mono text-xs" title={t.content || ''}>
                      {t.content || '—'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        {getStatusBadge(t.status)}
                        {t.reconciliation_status === 'REVIEWED' && (
                          <span className="text-[10px] text-gray-400" title={t.reconciliation_note || undefined}>
                            Reviewed
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-gray-400">{new Date(t.created_at).toLocaleString('en-US')}</td>
                    <td className="py-3 px-4 text-center">
                      {['ORPHAN_PAYMENT', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNDERPAID', 'OVERPAID'].includes(t.status) &&
                        t.reconciliation_status !== 'REVIEWED' && (
                        <button
                          onClick={() => handleResolve(t.id)}
                          disabled={resolvingId === t.id}
                          className="px-2.5 py-1 text-xs bg-[#2e333d] hover:bg-emerald-600 text-white rounded transition-colors"
                        >
                          Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}