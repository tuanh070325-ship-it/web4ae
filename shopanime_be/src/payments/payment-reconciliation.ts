export type PaymentReference =
  | { type: 'ORDER'; orderId: number; rawCode: string }
  | { type: 'DEPOSIT'; depositCode: string; rawCode: string };

export type ReconciliationTransactionStatus =
  | 'MATCHED'
  | 'UNDERPAID'
  | 'OVERPAID'
  | 'EXPIRED_PAYMENT'
  | 'DUPLICATE_PAYMENT'
  | 'ORPHAN_PAYMENT';

export interface ReconciliationInput {
  orderStatus: string;
  orderPaymentStatus: string;
  expiresAt: Date | string | null;
  requiredAmountVnd: number;
  accumulatedPriorVnd: number;
  incomingTransferVnd: number;
  nowMs?: number;
}

export interface ReconciliationDecision {
  transactionStatus: ReconciliationTransactionStatus;
  nextOrderStatus: string;
  nextPaymentStatus: string;
  shouldUpdateOrder: boolean;
  shouldExtendExpiry: boolean;
  totalAccumulatedVnd: number;
  note: string | null;
}

const PROCESSED_ORDER_STATUSES = new Set(['PROCESSING', 'SHIPPED', 'COMPLETED']);
const PAYABLE_PAYMENT_STATUSES = new Set(['UNPAID', 'PARTIALLY_PAID']);

function normalizeAmountVnd(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function buildNoOpDecision(
  transactionStatus: ReconciliationTransactionStatus,
  orderStatus: string,
  orderPaymentStatus: string,
  accumulatedPriorVnd: number,
  note: string,
): ReconciliationDecision {
  return {
    transactionStatus,
    nextOrderStatus: orderStatus,
    nextPaymentStatus: orderPaymentStatus,
    shouldUpdateOrder: false,
    shouldExtendExpiry: false,
    totalAccumulatedVnd: accumulatedPriorVnd,
    note,
  };
}

export function extractPaymentReference(memo: string): PaymentReference | null {
  const normalized = typeof memo === 'string' ? memo.trim() : '';
  if (!normalized) return null;

  const orderMatch = normalized.match(/\bAKB(\d+)\b/i);
  if (orderMatch) {
    const orderId = Number(orderMatch[1]);
    if (Number.isSafeInteger(orderId) && orderId > 0) {
      return {
        type: 'ORDER',
        orderId,
        rawCode: `AKB${orderId}`,
      };
    }
  }

  const depositMatch = normalized.match(/\b(DEP[0-9A-Z]+)\b/i);
  if (depositMatch) {
    const depositCode = depositMatch[1].toUpperCase();
    return {
      type: 'DEPOSIT',
      depositCode,
      rawCode: depositCode,
    };
  }

  return null;
}

export function evaluateOrderPaymentReconciliation(
  input: ReconciliationInput,
): ReconciliationDecision {
  const orderStatus = String(input.orderStatus || '').trim().toUpperCase();
  const orderPaymentStatus = String(input.orderPaymentStatus || '').trim().toUpperCase();
  const nowMs = input.nowMs ?? Date.now();
  const parsedExpiry = input.expiresAt ? new Date(input.expiresAt).getTime() : null;
  const expiresAtMs = parsedExpiry !== null && Number.isFinite(parsedExpiry) ? parsedExpiry : null;
  const accumulatedPriorVnd = normalizeAmountVnd(input.accumulatedPriorVnd);
  const incomingTransferVnd = normalizeAmountVnd(input.incomingTransferVnd);
  const requiredAmountVnd = normalizeAmountVnd(input.requiredAmountVnd);

  if (orderStatus === 'CANCELLED' || (expiresAtMs !== null && expiresAtMs <= nowMs)) {
    return buildNoOpDecision(
      'EXPIRED_PAYMENT',
      orderStatus,
      orderPaymentStatus,
      accumulatedPriorVnd,
      'Payment arrived after the order expired or was cancelled',
    );
  }

  if (PROCESSED_ORDER_STATUSES.has(orderStatus) || orderPaymentStatus === 'PAID') {
    return buildNoOpDecision(
      'DUPLICATE_PAYMENT',
      orderStatus,
      orderPaymentStatus,
      accumulatedPriorVnd,
      'Received payment after order was already processed',
    );
  }

  if (orderStatus !== 'PENDING_PAYMENT' || !PAYABLE_PAYMENT_STATUSES.has(orderPaymentStatus)) {
    return buildNoOpDecision(
      'ORPHAN_PAYMENT',
      orderStatus,
      orderPaymentStatus,
      accumulatedPriorVnd,
      'Order is not in a payable state',
    );
  }

  const totalAccumulatedVnd = accumulatedPriorVnd + incomingTransferVnd;

  if (totalAccumulatedVnd >= requiredAmountVnd) {
    return {
      transactionStatus: totalAccumulatedVnd > requiredAmountVnd ? 'OVERPAID' : 'MATCHED',
      nextOrderStatus: 'PROCESSING',
      nextPaymentStatus: 'PAID',
      shouldUpdateOrder: true,
      shouldExtendExpiry: false,
      totalAccumulatedVnd,
      note: null,
    };
  }

  return {
    transactionStatus: 'UNDERPAID',
    nextOrderStatus: 'PENDING_PAYMENT',
    nextPaymentStatus: 'PARTIALLY_PAID',
    shouldUpdateOrder: true,
    shouldExtendExpiry: true,
    totalAccumulatedVnd,
    note: null,
  };
}
