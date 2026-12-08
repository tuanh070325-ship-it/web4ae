import { Injectable, Logger } from '@nestjs/common';
import type { CalculateShippingFeeDto, IShippingCarrier, ShippingFeeResult } from './shipping-carrier.interface.js';

@Injectable()
export class ViettelPostService implements IShippingCarrier {
  private readonly logger = new Logger(ViettelPostService.name);

  async calculateFee(dto: CalculateShippingFeeDto): Promise<ShippingFeeResult> {
    const isFeatureEnabled = process.env.SHIPPING_FEATURE_VIETTELPOST === 'true';
    const isMappingVerified = process.env.VIETTELPOST_MAPPING_VERIFIED === 'true';
    const token = process.env.VIETTELPOST_TOKEN;

    if (!isFeatureEnabled || !isMappingVerified || !token || token === 'placeholder-token') {
      throw new Error('ViettelPost integration disabled or token unconfigured');
    }

    const apiBase = process.env.VIETTELPOST_API_BASE || 'https://partner.viettelpost.vn/v2';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(`${apiBase}/order/getPrice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Token: token,
        },
        body: JSON.stringify({
          SENDER_PROVINCE: dto.senderProvinceCode,
          SENDER_DISTRICT: dto.senderDistrictCode,
          RECEIVER_PROVINCE: dto.receiverProvinceCode,
          RECEIVER_DISTRICT: dto.receiverDistrictCode,
          PRODUCT_WEIGHT: dto.weightGram,
          PRODUCT_PRICE: dto.orderValue,
          MONEY_COLLECTION: dto.paymentMethod?.toUpperCase() === 'COD' ? dto.orderValue : 0,
          TYPE: 1,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`ViettelPost API error: HTTP ${response.status}`);
      }

      const json: unknown = await response.json();
      if (!json || typeof json !== 'object' || !('data' in json)) {
        throw new Error('ViettelPost returned an invalid price response');
      }
      const responseData = json.data;
      if (!responseData || typeof responseData !== 'object') {
        throw new Error('ViettelPost returned an invalid price response');
      }
      const feeData = responseData as { MONEY_TOTAL?: unknown; PRICE?: unknown };
      const rawFee = feeData.MONEY_TOTAL ?? feeData.PRICE;
      const totalFee = typeof rawFee === 'number' || typeof rawFee === 'string' ? Number(rawFee) : Number.NaN;
      if (!Number.isSafeInteger(totalFee) || totalFee <= 0) {
        throw new Error('ViettelPost did not return a valid shipping fee');
      }

      return {
        carrier: 'VIETTELPOST',
        serviceName: 'ViettelPost Chuyển Phát Tiết Kiệm',
        fee: totalFee,
        estimatedDeliveryDays: '2-3 ngày',
        isFallback: false,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}