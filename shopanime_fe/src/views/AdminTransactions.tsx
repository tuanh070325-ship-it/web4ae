import { useEffect, useState, useMemo } from 'react';
import { ShieldCheck, RefreshCw, Search } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import type { ApiResponse, PaymentTransaction } from '../lib/types';

export function AdminTransactions() {
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [resolvingId, setResolvingId] = useState<number | null>(null);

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

  const handleResolve = async (id: number) => {
    const note = prompt('Nhập ghi chú xử lý đối soát:');
    if (!note) {
      return;
    }

    setResolvingId(id);
    try {
      await apiPost(`/admin/payments/transactions/${id}/resolve`, { note });
      await fetchTransactions();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Lỗi khi xử lý giao dịch');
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
            Đối Soát Giao Dịch Ngân Hàng
          </h1>
          <p className="text-sm text-gray-400 mt-1">Lịch sử biến động số dư và dòng tiền nhận qua SePay / VietQR</p>
        </div>
        <button
          onClick={fetchTransactions}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#24262f] hover:bg-[#2e333d] border border-[#2e333d] text-white rounded-lg text-sm transition-all"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 items-center justify-between bg-[#1a1b22] p-4 rounded-xl border border-[#2e333d]">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã GD, nội dung, mã đơn..."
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
          <div className="p-12 text-center text-gray-400">Đang tải dữ liệu giao dịch...</div>
        ) : error ? (
          <div className="p-8 text-center text-red-400">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-gray-400">Không tìm thấy giao dịch nào phù hợp.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-300">
              <thead className="bg-[#20222a] text-xs uppercase text-gray-400 border-b border-[#2e333d]">
                <tr>
                  <th className="py-3 px-4">Mã GD</th>
                  <th className="py-3 px-4">Đơn hàng</th>
                  <th className="py-3 px-4 text-right">Số tiền</th>
                  <th className="py-3 px-4 text-right">Tích lũy</th>
                  <th className="py-3 px-4">Nội dung chuyển khoản</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4 text-center">Thao tác</th>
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
                        <span className="text-gray-500 italic">Chưa gắn</span>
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
                            Đã xem xét
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-gray-400">{new Date(t.created_at).toLocaleString('vi-VN')}</td>
                    <td className="py-3 px-4 text-center">
                      {['ORPHAN_PAYMENT', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNDERPAID', 'OVERPAID'].includes(t.status) &&
                        t.reconciliation_status !== 'REVIEWED' && (
                        <button
                          onClick={() => handleResolve(t.id)}
                          disabled={resolvingId === t.id}
                          className="px-2.5 py-1 text-xs bg-[#2e333d] hover:bg-emerald-600 text-white rounded transition-colors"
                        >
                          Xử lý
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