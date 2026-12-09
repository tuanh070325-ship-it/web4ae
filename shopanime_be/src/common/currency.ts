export const DEFAULT_USD_TO_VND_RATE = 25000;

export function getUsdToVndRate(): number {
  const raw = process.env.USD_TO_VND_RATE?.trim();
  if (!raw) {
    return DEFAULT_USD_TO_VND_RATE;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1000) {
    return DEFAULT_USD_TO_VND_RATE;
  }
  return parsed;
}

export function roundUsd(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function usdToVnd(usdAmount: number | string): number {
  const numeric = Number(usdAmount);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return Math.round(numeric * getUsdToVndRate());
}

export function vndToUsd(vndAmount: number | string): number {
  const numeric = Number(vndAmount);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return roundUsd(numeric / getUsdToVndRate());
}

export function resolveEffectiveProductPrice(product: {
  price: number | string;
  original_price?: number | string | null;
  discount_price?: number | string | null;
}): number {
  const price = Number(product.price || 0);
  const rawOriginal = product.original_price;
  const hasOriginal =
    rawOriginal !== null &&
    rawOriginal !== undefined &&
    rawOriginal !== '' &&
    Number.isFinite(Number(rawOriginal)) &&
    Number(rawOriginal) > 0;
  const rawDiscount = product.discount_price;
  const legacyDiscount =
    rawDiscount !== null && rawDiscount !== undefined && rawDiscount !== ''
      ? Number(rawDiscount)
      : Number.NaN;

  if (!hasOriginal && Number.isFinite(legacyDiscount) && legacyDiscount > 0 && legacyDiscount < price) {
    return roundUsd(legacyDiscount);
  }
  return roundUsd(price);
}
