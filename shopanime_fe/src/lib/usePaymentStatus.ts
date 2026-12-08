import { useEffect, useRef, useState } from 'react';
import { apiGet } from './api';
import type { ApiResponse, PaymentStatusResponse } from './types';

interface UsePaymentStatusOptions {
  orderId: number | null;
  token?: string | null;
  enabled?: boolean;
  intervalMs?: number;
  onSuccess?: (status: PaymentStatusResponse) => void;
}

export function usePaymentStatus({
  orderId,
  token,
  enabled = true,
  intervalMs = 2000,
  onSuccess,
}: UsePaymentStatusOptions) {
  const [data, setData] = useState<PaymentStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    if (!orderId || !enabled) {
      return;
    }

    let isMounted = true;
    let stopped = false;
    let successNotified = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const startedAt = Date.now();
    const maximumPollingMs = 15 * 60 * 1000;

    const checkStatus = async () => {
      try {
        const query = token ? `?token=${encodeURIComponent(token)}` : '';
        const res = await apiGet<ApiResponse<PaymentStatusResponse>>(`/payments/status/${orderId}${query}`);
        if (!isMounted) {
          return;
        }

        setData(res.data);
        setError(null);

        if (res.data.payment_status === 'PAID') {
          stopped = true;
          if (!successNotified && onSuccessRef.current) {
            successNotified = true;
            onSuccessRef.current(res.data);
          }
        } else if (!res.data.can_pay) {
          stopped = true;
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to check payment status');
        }
      } finally {
        if (isMounted && !stopped && Date.now() - startedAt < maximumPollingMs) {
          timer = setTimeout(() => {
            void checkStatus();
          }, intervalMs);
        } else if (isMounted && !stopped) {
          stopped = true;
          setError('Hết thời gian tự động kiểm tra thanh toán. Hãy tải lại trạng thái đơn hàng.');
        }
      }
    };

    setLoading(true);
    void checkStatus().finally(() => {
      if (isMounted) {
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [orderId, token, enabled, intervalMs]);

  return { data, loading, error };
}