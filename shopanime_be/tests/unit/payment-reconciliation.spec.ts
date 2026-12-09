import { describe, expect, test } from '@jest/globals';
import {
  evaluateOrderPaymentReconciliation,
  extractPaymentReference,
} from '../../src/payments/payment-reconciliation.js';

describe('Payment Reconciliation (TDD)', () => {
  describe('extractPaymentReference', () => {
    test('extracts VietQR order ID from bank transfer memo', () => {
      expect(extractPaymentReference('Thanh toan don hang AKB10234 qua QR')).toEqual({
        type: 'ORDER',
        orderId: 10234,
        rawCode: 'AKB10234',
      });
    });

    test('extracts wallet deposit code case-insensitively', () => {
      expect(extractPaymentReference('SEVQR dep20261209001 akibacore')).toEqual({
        type: 'DEPOSIT',
        depositCode: 'DEP20261209001',
        rawCode: 'DEP20261209001',
      });
    });

    test('returns null when transfer content contains no valid reference', () => {
      expect(extractPaymentReference('Chuyen tien an trua')).toBeNull();
      expect(extractPaymentReference('')).toBeNull();
    });
  });

  describe('evaluateOrderPaymentReconciliation', () => {
    const nowMs = Date.UTC(2026, 11, 9, 12, 0, 0);
    const futureExpiry = new Date(nowMs + 15 * 60 * 1000);
    const pastExpiry = new Date(nowMs - 5 * 60 * 1000);

    test('returns MATCHED and PAID/PROCESSING when cumulative amount equals required amount', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'PENDING_PAYMENT',
        orderPaymentStatus: 'UNPAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 150000,
        nowMs,
      });

      expect(decision).toEqual({
        transactionStatus: 'MATCHED',
        nextOrderStatus: 'PROCESSING',
        nextPaymentStatus: 'PAID',
        shouldUpdateOrder: true,
        shouldExtendExpiry: false,
        totalAccumulatedVnd: 150000,
        note: null,
      });
    });

    test('returns UNDERPAID and PARTIALLY_PAID with expiry extension when transfer is short', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'PENDING_PAYMENT',
        orderPaymentStatus: 'UNPAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 200000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 100000,
        nowMs,
      });

      expect(decision.transactionStatus).toBe('UNDERPAID');
      expect(decision.nextOrderStatus).toBe('PENDING_PAYMENT');
      expect(decision.nextPaymentStatus).toBe('PARTIALLY_PAID');
      expect(decision.shouldUpdateOrder).toBe(true);
      expect(decision.shouldExtendExpiry).toBe(true);
      expect(decision.totalAccumulatedVnd).toBe(100000);
    });

    test('completes PARTIALLY_PAID order when second transfer reaches required amount', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'PENDING_PAYMENT',
        orderPaymentStatus: 'PARTIALLY_PAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 200000,
        accumulatedPriorVnd: 100000,
        incomingTransferVnd: 100000,
        nowMs,
      });

      expect(decision.transactionStatus).toBe('MATCHED');
      expect(decision.nextOrderStatus).toBe('PROCESSING');
      expect(decision.nextPaymentStatus).toBe('PAID');
      expect(decision.totalAccumulatedVnd).toBe(200000);
    });

    test('returns OVERPAID while marking order PAID when cumulative transfer exceeds required amount', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'PENDING_PAYMENT',
        orderPaymentStatus: 'UNPAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 180000,
        nowMs,
      });

      expect(decision.transactionStatus).toBe('OVERPAID');
      expect(decision.nextOrderStatus).toBe('PROCESSING');
      expect(decision.nextPaymentStatus).toBe('PAID');
      expect(decision.totalAccumulatedVnd).toBe(180000);
    });

    test('returns EXPIRED_PAYMENT without updating order when order is cancelled or expired', () => {
      const expired = evaluateOrderPaymentReconciliation({
        orderStatus: 'PENDING_PAYMENT',
        orderPaymentStatus: 'UNPAID',
        expiresAt: pastExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 150000,
        nowMs,
      });

      expect(expired.transactionStatus).toBe('EXPIRED_PAYMENT');
      expect(expired.shouldUpdateOrder).toBe(false);

      const cancelled = evaluateOrderPaymentReconciliation({
        orderStatus: 'CANCELLED',
        orderPaymentStatus: 'UNPAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 150000,
        nowMs,
      });

      expect(cancelled.transactionStatus).toBe('EXPIRED_PAYMENT');
      expect(cancelled.shouldUpdateOrder).toBe(false);
    });

    test('returns DUPLICATE_PAYMENT without changing status for already paid/shipped orders', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'SHIPPED',
        orderPaymentStatus: 'PAID',
        expiresAt: futureExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 150000,
        incomingTransferVnd: 150000,
        nowMs,
      });

      expect(decision.transactionStatus).toBe('DUPLICATE_PAYMENT');
      expect(decision.shouldUpdateOrder).toBe(false);
    });

    test('returns ORPHAN_PAYMENT when order is not in a payable state', () => {
      const decision = evaluateOrderPaymentReconciliation({
        orderStatus: 'DRAFT',
        orderPaymentStatus: 'UNKNOWN',
        expiresAt: futureExpiry,
        requiredAmountVnd: 150000,
        accumulatedPriorVnd: 0,
        incomingTransferVnd: 150000,
        nowMs,
      });

      expect(decision.transactionStatus).toBe('ORPHAN_PAYMENT');
      expect(decision.shouldUpdateOrder).toBe(false);
    });
  });
});
