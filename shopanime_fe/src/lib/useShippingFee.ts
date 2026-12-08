import { useEffect, useState } from 'react';
import { apiPost } from './api';
import type { ApiResponse } from './types';

interface ShippingFeeResponse {
  shipping_fee: number;
  carrier: string;
  service_name: string;
  estimated_delivery: string;
  is_fallback: boolean;
  quote_token: string;
}

interface UseShippingFeeOptions {
  provinceCode: string;
  districtCode?: string;
  wardCode: string;
  paymentMethod: string;
  items?: Array<{ product_id: number; quantity: number }>;
}

export function useShippingFee({
  provinceCode,
  districtCode,
  wardCode,
  paymentMethod,
  items,
}: UseShippingFeeOptions) {
  const [response, setResponse] = useState<{ key: string; data: ShippingFeeResponse } | null>(null);
  const [loading, setLoading] = useState(false);
  const [requestError, setRequestError] = useState<{ key: string; message: string } | null>(null);
  const requestKey = JSON.stringify([provinceCode, districtCode || '', wardCode, paymentMethod, items || []]);

  useEffect(() => {
    if (!provinceCode || !wardCode || !items?.length) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setRequestError(null);
    const timer = setTimeout(() => {
      apiPost<ApiResponse<ShippingFeeResponse>>('/shipping/calculate-fee', {
        receiver_province_code: provinceCode,
        receiver_district_code: districtCode,
        receiver_ward_code: wardCode,
        payment_method: paymentMethod,
        items,
      })
        .then((res) => {
          if (active) {
            setResponse({ key: requestKey, data: res.data });
          }
        })
        .catch((err) => {
          if (active) {
            setRequestError({
              key: requestKey,
              message: err instanceof Error ? err.message : 'Failed to calculate shipping',
            });
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false);
          }
        });
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [provinceCode, districtCode, wardCode, paymentMethod, requestKey]);

  return {
    data: response?.key === requestKey ? response.data : null,
    loading,
    error: requestError?.key === requestKey ? requestError.message : null,
  };
}