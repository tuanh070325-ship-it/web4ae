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

export function extractPaymentReference(memo: string): PaymentReference | null {
  if (!memo) return null;

  const orderMatch = memo.match(/\bAKB(\d+)\b/i);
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

  const depositMatch = memo.match(/\b(DEP[0-9A-Z]+)\b/i);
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
  const nowMs = input.nowMs ?? Date.now();
  const expiresAtMs = input.expiresAt ? new Date(input.expiresAt).getTime() : null;

  if (input.orderStatus === 'CANCELLED' || (expiresAtMs !== null && expiresAtMs <= nowMs)) {
    return {
      transactionStatus: 'EXPIRED_PAYMENT',
      nextOrderStatus: input.orderStatus,
      nextPaymentStatus: input.orderPaymentStatus,
      shouldUpdateOrder: false,
      shouldExtendExpiry: false,
      totalAccumulatedVnd: input.accumulatedPriorVnd,
      note: 'Payment arrived after the order expired or was cancelled',
    };
  }

  if (
    ['PROCESSING', 'SHIPPED', 'COMPLETED'].includes(input.orderStatus) ||
    input.orderPaymentStatus === 'PAID'
  ) {
    return {
      transactionStatus: 'DUPLICATE_PAYMENT',
      nextOrderStatus: input.orderStatus,
      nextPaymentStatus: input.orderPaymentStatus,
      shouldUpdateOrder: false,
      shouldExtendExpiry: false,
      totalAccumulatedVnd: input.accumulatedPriorVnd,
      note: 'Received payment after order was already processed',
    };
  }

  if (
    input.orderStatus !== 'PENDING_PAYMENT' ||
    !['UNPAID', 'PARTIALLY_PAID'].includes(input.orderPaymentStatus)
  ) {
    return {
      transactionStatus: 'ORPHAN_PAYMENT',
      nextOrderStatus: input.orderStatus,
      nextPaymentStatus: input.orderPaymentStatus,
      shouldUpdateOrder: false,
      shouldExtendExpiry: false,
      totalAccumulatedVnd: input.accumulatedPriorVnd,
      note: 'Order is not in a payable state',
    };
  }

  const totalAccumulatedVnd = input.accumulatedPriorVnd + input.incomingTransferVnd;

  if (totalAccumulatedVnd >= input.requiredAmountVnd) {
    return {
      transactionStatus: totalAccumulatedVnd > input.requiredAmountVnd ? 'OVERPAID' : 'MATCHED',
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
