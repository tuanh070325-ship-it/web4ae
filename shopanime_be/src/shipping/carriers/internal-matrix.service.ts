import { Injectable } from '@nestjs/common';
import type { CalculateShippingFeeDto, IShippingCarrier, ShippingFeeResult } from './shipping-carrier.interface.js';

@Injectable()
export class InternalMatrixService implements IShippingCarrier {
  async calculateFee(dto: CalculateShippingFeeDto): Promise<ShippingFeeResult> {
    const sender = (dto.senderProvinceCode || '01').padStart(2, '0');
    const receiver = (dto.receiverProvinceCode || '01').padStart(2, '0');
    const weight = Math.max(100, dto.weightGram || 350);

    let baseFee = 38000;
    let days = '3-4 ngày';

    if (sender === receiver) {
      baseFee = 22000;
      days = '1-2 ngày';
    }

    // Weight surcharge: 5,000 VND per 500g above 1,000g
    let weightSurcharge = 0;
    if (weight > 1000) {
      const excess = weight - 1000;
      weightSurcharge = Math.ceil(excess / 500) * 5000;
    }

    // COD surcharge
    const codFee = dto.paymentMethod?.toUpperCase() === 'COD' ? 10000 : 0;

    const totalFee = baseFee + weightSurcharge + codFee;

    return {
      carrier: 'INTERNAL_MATRIX',
      serviceName: 'Giao Hàng Tiêu Chuẩn (Bưu Điện)',
      fee: totalFee,
      estimatedDeliveryDays: days,
      isFallback: true,
    };
  }
}