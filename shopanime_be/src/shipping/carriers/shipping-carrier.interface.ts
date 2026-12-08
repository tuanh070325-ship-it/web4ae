export interface CalculateShippingFeeDto {
  senderProvinceCode: string;
  senderDistrictCode?: string;
  receiverProvinceCode: string;
  receiverDistrictCode?: string;
  weightGram: number;
  orderValue: number;
  paymentMethod: string;
}

export interface ShippingFeeResult {
  carrier: 'VIETTELPOST' | 'INTERNAL_MATRIX';
  serviceName: string;
  fee: number;
  estimatedDeliveryDays: string;
  isFallback: boolean;
}

export interface IShippingCarrier {
  calculateFee(dto: CalculateShippingFeeDto): Promise<ShippingFeeResult>;
}