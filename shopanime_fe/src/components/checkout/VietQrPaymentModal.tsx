import { useEffect, useState, useCallback } from 'react';
import { Copy, Check, Clock, AlertCircle, ShieldCheck, X, AlertTriangle } from 'lucide-react';
import { apiGet } from '../../lib/api';
import type { ApiResponse, PaymentInfo } from '../../lib/types';
import { VietQrCanvas } from './VietQrCanvas';
import { usePaymentStatus } from '../../lib/usePaymentStatus';
import { Toast } from '../ui/Toast';

interface VietQrPaymentModalProps {
  orderId: number;
  orderAccessToken?: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function VietQrPaymentModal({
  orderId,
  orderAccessToken,
  onClose,
  onSuccess,
}: VietQrPaymentModalProps) {
  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState<string>('15:00');
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [showToast, setShowToast] = useState<boolean>(false);

  // Fetch payment info
  useEffect(() => {
    let active = true;
    const query = orderAccessToken ? `?token=${encodeURIComponent(orderAccessToken)}` : '';
    apiGet<ApiResponse<PaymentInfo>>(`/payments/vietqr/${orderId}${query}`)
      .then((res) => {
        if (!active) {
          return;
        }
        setPaymentInfo(res.data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load payment info');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [orderId, orderAccessToken]);

  // Countdown timer
  useEffect(() => {
    if (!paymentInfo?.expires_at) {
      return;
    }

    const targetTime = new Date(paymentInfo.expires_at).getTime();

    const updateTimer = () => {
      const now = Date.now();
      const diff = Math.max(0, targetTime - now);
      const minutes = Math.floor(diff / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [paymentInfo?.expires_at]);

  // Hook polling payment status
  const handlePaymentSuccess = useCallback(() => {
    setIsSuccess(true);
    setShowToast(true);
    setTimeout(() => {
      onSuccess();
    }, 2200);
  }, [onSuccess]);

  const { error: pollingError } = usePaymentStatus({
    orderId,
    token: orderAccessToken,
    enabled: !isSuccess,
    onSuccess: handlePaymentSuccess,
  });

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedField(fieldName);
      setTimeout(() => setCopiedField(null), 2000);
    });
  };

  const formatVnd = (amount: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      {showToast && (
        <Toast
          type="success"
          title="Payment successful!"
          message="Your transfer has been received and your order is now being processed."
          onClose={() => setShowToast(false)}
        />
      )}

      <div className="relative w-full max-w-lg bg-[#181a20] border border-[#2e333d] rounded-2xl shadow-2xl p-6 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#2e333d]">
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold text-white">Bank Transfer Payment</span>
            <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-500/20 text-red-400 border border-red-500/30">
              VietQR
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#24262f] transition-all"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-16 text-center text-gray-400 flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm">Loading VietQR payment code...</p>
          </div>
        ) : error ? (
          <div className="py-12 text-center text-red-400 flex flex-col items-center gap-3">
            <AlertCircle className="w-8 h-8" />
            <p className="text-sm font-medium">{error}</p>
            <button
              onClick={onClose}
              className="mt-2 px-4 py-2 bg-[#24262f] hover:bg-[#2e333d] text-white rounded-lg text-sm"
            >
              Close
            </button>
          </div>
        ) : isSuccess ? (
          <div className="py-14 text-center flex flex-col items-center gap-4 animate-in zoom-in-95 duration-300">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center text-emerald-400 shadow-[0_0_30px_rgba(16,185,129,0.4)]">
              <ShieldCheck className="w-10 h-10" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white">Payment Completed!</h3>
              <p className="text-sm text-gray-400 mt-1">Redirecting to your order details...</p>
            </div>
          </div>
        ) : paymentInfo && !paymentInfo.can_pay ? (
          <div className="py-12 text-center flex flex-col items-center gap-3">
            <AlertCircle className="w-8 h-8 text-amber-400" />
            <p className="text-sm font-semibold text-white">
              {paymentInfo.payment_status === 'PAID'
                ? 'This order has already been paid.'
                : 'This order is no longer within the payment window.'}
            </p>
            <p className="text-xs text-gray-400">
              {paymentInfo.payment_status === 'PAID'
                ? 'You can close this window to view your order details.'
                : 'Please contact store support for payment reconciliation.'}
            </p>
            <button onClick={onClose} className="mt-2 px-4 py-2 bg-[#24262f] text-white rounded-lg text-sm">
              Close
            </button>
          </div>
        ) : paymentInfo?.emvco_payload ? (
          <div className="space-y-5 pt-4">
            {/* Countdown notice */}
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs">
              <div className="flex items-center gap-2 text-red-400 font-medium">
                <Clock className="w-4 h-4 animate-pulse" />
                <span>Order hold time remaining:</span>
              </div>
              <span className="font-mono font-bold text-red-400 text-sm tracking-wider">{timeLeft}</span>
            </div>

            {/* QR Canvas */}
            <div className="flex justify-center">
              <VietQrCanvas payload={paymentInfo.emvco_payload} size={220} />
            </div>

            {/* Account Details Box */}
            <div className="bg-[#20222a] border border-[#2e333d] rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-gray-400">Beneficiary Bank:</span>
                <span className="font-semibold text-white">{paymentInfo.bank_id}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-400">Account Number:</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-white text-sm">{paymentInfo.account_no}</span>
                  <button
                    onClick={() => copyToClipboard(paymentInfo.account_no, 'account_no')}
                    className="p-1 text-gray-400 hover:text-white rounded hover:bg-[#2c2f3a] transition-all"
                    title="Copy account number"
                  >
                    {copiedField === 'account_no' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-400">Account Holder:</span>
                <span className="font-semibold text-white">{paymentInfo.account_name}</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#2e333d]/60">
                <span className="text-gray-400">Amount Due:</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-base text-red-400">{formatVnd(paymentInfo.remaining_amount)}</span>
                  <button
                    onClick={() => copyToClipboard(String(paymentInfo.remaining_amount), 'amount')}
                    className="p-1 text-gray-400 hover:text-white rounded hover:bg-[#2c2f3a] transition-all"
                    title="Copy amount"
                  >
                    {copiedField === 'amount' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#2e333d]/60">
                <span className="text-gray-400">Transfer Memo (Required):</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-yellow-400 px-2 py-0.5 rounded bg-yellow-500/10 border border-yellow-500/20 text-sm">
                    {paymentInfo.memo}
                  </span>
                  <button
                    onClick={() => copyToClipboard(paymentInfo.memo, 'memo')}
                    className="p-1 text-gray-400 hover:text-white rounded hover:bg-[#2c2f3a] transition-all"
                    title="Copy transfer memo"
                  >
                    {copiedField === 'memo' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Warning Notice right below memo */}
              <div className="mt-3 flex items-start gap-2.5 p-3 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <span>
                  <strong>Warning:</strong> Do not make two consecutive transfers before the system confirms your payment, to avoid duplicate charges. Please wait 2–5 seconds after transferring for your order to update automatically.
                </span>
              </div>
            </div>

            <p className="text-[11px] text-gray-400 text-center leading-relaxed">
              Open your banking app and scan the QR code or transfer with the exact memo above. Confirmation takes 2–5 seconds automatically.
            </p>
            {pollingError && (
              <p role="status" className="text-center text-xs text-amber-300">
                Unable to reach the latest status check. Retrying automatically...
              </p>
            )}
          </div>
        ) : paymentInfo ? (
          <div role="alert" className="py-12 text-center text-sm text-red-400">
            Unable to generate a QR code for this order. Please contact store support.
          </div>
        ) : null}
      </div>
    </div>
  );
}