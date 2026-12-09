import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { resolveEffectiveProductPrice, roundUsd, usdToVnd, vndToUsd } from '../common/currency.js';
import { DbService } from '../db/db.service.js';
import { CircuitBreaker } from './circuit-breaker.js';
import { InternalMatrixService } from './carriers/internal-matrix.service.js';
import { ViettelPostService } from './carriers/viettelpost.service.js';

export interface CalculateFeeInput {
  receiver_province_code: string;
  receiver_district_code?: string;
  receiver_ward_code?: string;
  payment_method?: string;
  items?: Array<{ product_id: number; quantity: number }>;
}

export interface QuoteTokenData {
  quote_id: string;
  warehouse_code: string;
  receiver_province: string;
  receiver_district: string | null;
  receiver_ward: string;
  total_weight: number;
  order_value: number;
  shipping_fee: number;
  shipping_fee_vnd?: number;
  payment_method: string;
  carrier: string;
  is_fallback: boolean;
  expires_at: number;
}

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);
  private readonly circuitBreaker = new CircuitBreaker(3, 60000);
  private readonly ephemeralSigningKey = crypto.randomBytes(32).toString('hex');

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(ViettelPostService) private readonly viettelPostService: ViettelPostService,
    @Inject(InternalMatrixService) private readonly internalMatrixService: InternalMatrixService,
  ) {}

  getSigningKey(): string {
    const key = process.env.SHIPPING_SIGNING_KEY?.trim();
    if (key && !key.toLowerCase().includes('replace-with')) {
      return key;
    }
    if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Shipping quote signing key is not configured');
    }
    return this.ephemeralSigningKey;
  }

  private async calculateQuoteMetrics(items: CalculateFeeInput['items']) {
    if (!items || items.length === 0) {
      throw new BadRequestException('At least one product is required to calculate shipping');
    }

    for (const item of items) {
      if (
        !Number.isSafeInteger(Number(item.product_id)) ||
        Number(item.product_id) <= 0 ||
        !Number.isSafeInteger(Number(item.quantity)) ||
        Number(item.quantity) <= 0
      ) {
        throw new BadRequestException('Shipping quote items require valid product IDs and positive integer quantities');
      }
    }

    const productIds = [...new Set(items.map((item) => Number(item.product_id)))];
    const placeholders = productIds.map(() => '?').join(', ');
    const products = await this.db.query<
      RowDataPacket & {
        id: number;
        weight_gram: number | null;
        original_price: number | string | null;
        price: number | string;
        discount_price: number | string | null;
      }
    >(
      `SELECT id, weight_gram, original_price, price, discount_price FROM products WHERE id IN (${placeholders})`,
      productIds,
    );
    if (products.length !== productIds.length) {
      throw new BadRequestException('One or more products are unavailable for shipping');
    }

    const productMap = new Map(products.map((product) => [Number(product.id), product]));
    let totalWeight = 0;
    let orderValueUsd = 0;
    for (const item of items) {
      const product = productMap.get(Number(item.product_id));
      if (!product) {
        throw new BadRequestException('One or more products are unavailable for shipping');
      }
      const unitPrice = resolveEffectiveProductPrice(product);
      const qty = Number(item.quantity);
      totalWeight += Number(product.weight_gram || 350) * qty;
      orderValueUsd = roundUsd(orderValueUsd + roundUsd(unitPrice * qty));
    }

    if (!Number.isSafeInteger(totalWeight) || !Number.isFinite(orderValueUsd) || orderValueUsd <= 0) {
      throw new BadRequestException('Unable to calculate a valid shipping quote');
    }
    return { totalWeight: Math.max(100, totalWeight), orderValueUsd, orderValueVnd: usdToVnd(orderValueUsd) };
  }

  async calculateFee(input: CalculateFeeInput) {
    const senderProvince = process.env.DEFAULT_WAREHOUSE_PROVINCE_CODE || '01';
    const senderDistrict = process.env.DEFAULT_WAREHOUSE_DISTRICT_CODE || '005';
    const receiverProvince = (input.receiver_province_code || '').trim().padStart(2, '0');
    const receiverDistrict = input.receiver_district_code?.trim() || undefined;
    const receiverWard = input.receiver_ward_code?.trim() || '';
    const paymentMethod = (input.payment_method || 'COD').trim().toUpperCase();
    if (!/^\d{2}$/.test(receiverProvince) || !receiverWard || !['COD', 'VIETQR'].includes(paymentMethod)) {
      throw new BadRequestException('A valid destination and payment method are required for shipping');
    }

    const { totalWeight, orderValueUsd, orderValueVnd } = await this.calculateQuoteMetrics(input.items);

    const dto = {
      senderProvinceCode: senderProvince,
      senderDistrictCode: senderDistrict,
      receiverProvinceCode: receiverProvince,
      receiverDistrictCode: receiverDistrict,
      weightGram: totalWeight,
      orderValue: orderValueVnd,
      paymentMethod,
    };

    const hasCarrierConfiguration =
      process.env.SHIPPING_FEATURE_VIETTELPOST === 'true' &&
      process.env.VIETTELPOST_MAPPING_VERIFIED === 'true' &&
      Boolean(process.env.VIETTELPOST_TOKEN && process.env.VIETTELPOST_TOKEN !== 'placeholder-token');
    const { result, isFallback } = hasCarrierConfiguration
      ? await this.circuitBreaker.execute(
          () => this.viettelPostService.calculateFee(dto),
          () => this.internalMatrixService.calculateFee(dto),
        )
      : { result: await this.internalMatrixService.calculateFee(dto), isFallback: true };

    const shippingFeeUsd = vndToUsd(result.fee);

    const quoteData: QuoteTokenData = {
      quote_id: crypto.randomBytes(16).toString('hex'),
      warehouse_code: process.env.DEFAULT_WAREHOUSE_CODE || 'WH-DEFAULT',
      receiver_province: receiverProvince,
      receiver_district: receiverDistrict || null,
      receiver_ward: receiverWard,
      total_weight: totalWeight,
      order_value: orderValueUsd,
      shipping_fee: shippingFeeUsd,
      shipping_fee_vnd: result.fee,
      payment_method: paymentMethod,
      carrier: result.carrier,
      is_fallback: isFallback,
      expires_at: Date.now() + 15 * 60 * 1000, // 15 mins
    };

    const payloadString = JSON.stringify(quoteData);
    const signature = crypto.createHmac('sha256', this.getSigningKey()).update(payloadString).digest('hex');
    const quoteToken = `${Buffer.from(payloadString).toString('base64url')}.${signature}`;

    return {
      success: true,
      data: {
        shipping_fee: shippingFeeUsd,
        shipping_fee_vnd: result.fee,
        carrier: result.carrier,
        service_name: result.serviceName,
        estimated_delivery: result.estimatedDeliveryDays,
        is_fallback: isFallback,
        quote_token: quoteToken,
      },
    };
  }

  verifyQuoteToken(
    token: string,
    expectedProvince: string,
    expectedDistrict: string | null,
    expectedWard: string,
    expectedWeight: number,
    expectedOrderValue: number,
    expectedPaymentMethod: string,
  ): QuoteTokenData {
    if (!token || token.split('.').length !== 2) {
      throw new BadRequestException('Invalid shipping quote token format');
    }

    const [encodedPayload, incomingSignature] = token.split('.');
    let quoteData: QuoteTokenData;

    try {
      const json = Buffer.from(encodedPayload, 'base64url').toString('utf8');
      quoteData = JSON.parse(json);
    } catch {
      throw new BadRequestException('Malformed shipping quote payload');
    }

    if (
      typeof quoteData.quote_id !== 'string' ||
      typeof quoteData.warehouse_code !== 'string' ||
      typeof quoteData.receiver_province !== 'string' ||
      (quoteData.receiver_district !== null && typeof quoteData.receiver_district !== 'string') ||
      typeof quoteData.receiver_ward !== 'string' ||
      !['COD', 'VIETQR', 'SEPAY_PG'].includes(quoteData.payment_method) ||
      !['VIETTELPOST', 'INTERNAL_MATRIX'].includes(quoteData.carrier) ||
      typeof quoteData.is_fallback !== 'boolean' ||
      !Number.isSafeInteger(quoteData.total_weight) ||
      typeof quoteData.order_value !== 'number' ||
      !Number.isFinite(quoteData.order_value) ||
      quoteData.order_value <= 0 ||
      typeof quoteData.shipping_fee !== 'number' ||
      !Number.isFinite(quoteData.shipping_fee) ||
      quoteData.shipping_fee < 0 ||
      !Number.isSafeInteger(quoteData.expires_at)
    ) {
      throw new BadRequestException('Invalid shipping quote payload');
    }

    const expectedSig = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(Buffer.from(encodedPayload, 'base64url').toString('utf8'))
      .digest('hex');

    const hashExpected = Buffer.from(expectedSig, 'hex');
    const hashIncoming = /^[a-f0-9]{64}$/i.test(incomingSignature)
      ? Buffer.from(incomingSignature, 'hex')
      : Buffer.alloc(32);

    if (!crypto.timingSafeEqual(hashExpected, hashIncoming)) {
      throw new BadRequestException('Shipping quote signature mismatch. Please recalculate fee.');
    }

    if (quoteData.expires_at <= Date.now()) {
      throw new BadRequestException('Shipping quote has expired (15m). Please recalculate fee.');
    }

    if (quoteData.receiver_province !== expectedProvince.trim().padStart(2, '0')) {
      throw new BadRequestException('Shipping quote destination province does not match order.');
    }

    if (quoteData.receiver_district !== (expectedDistrict?.trim() || null)) {
      throw new BadRequestException('Shipping quote destination district does not match order.');
    }

    if (quoteData.receiver_ward !== expectedWard.trim()) {
      throw new BadRequestException('Shipping quote destination ward does not match order.');
    }

    if (quoteData.total_weight !== expectedWeight) {
      throw new BadRequestException('Cart items or weight changed since shipping quote was calculated.');
    }

    if (roundUsd(quoteData.order_value) !== roundUsd(expectedOrderValue)) {
      throw new BadRequestException('Cart value changed since shipping quote was calculated.');
    }

    if (quoteData.payment_method !== expectedPaymentMethod.toUpperCase()) {
      throw new BadRequestException('Payment method changed since shipping quote was calculated.');
    }

    return quoteData;
  }
}