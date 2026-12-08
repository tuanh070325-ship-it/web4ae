import {
  BadRequestException,
  ForbiddenException,
  Inject,
  InternalServerErrorException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { DbService } from '../db/db.service.js';
import type { RequestUser } from '../db/auth.guard.js';
import { VietQrService } from './vietqr.service.js';

export interface SePayWebhookPayload {
  id?: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  subAccount?: string | null;
  code?: string | null;
  content?: string;
  transferType?: string;
  description?: string;
  transferAmount?: number | string;
  amount?: number | string;
  referenceCode?: string;
  accumulated?: number | string;
}

interface OrderLookupRow extends RowDataPacket {
  id: number;
  user_id: number;
  order_code: string;
  final_amount: number | string;
  status: string;
  payment_status: string;
  payment_method: string;
  order_access_token: string | null;
  expires_at: Date | null;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(VietQrService) private readonly vietQrService: VietQrService,
  ) {}

  async getPaymentInfo(orderId: number, user: RequestUser | null, token?: string) {
    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      throw new BadRequestException('Invalid order ID');
    }

    const order = await this.db.one<OrderLookupRow>(
      'SELECT id, user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at FROM orders WHERE id = ?',
      [orderId],
    );

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const isOwner = Boolean(user && Number(order.user_id) === Number(user.id));
    const isAdmin = Boolean(user && user.role?.toUpperCase() === 'ADMIN');
    const isTokenMatch = Boolean(
      token &&
        order.order_access_token &&
        crypto.timingSafeEqual(
          crypto.createHash('sha256').update(token).digest(),
          crypto.createHash('sha256').update(order.order_access_token).digest(),
        ),
    );

    if (!isOwner && !isAdmin && !isTokenMatch) {
      throw new ForbiddenException('Forbidden: Access denied to order payment');
    }
    if (order.payment_method !== 'VIETQR') {
      throw new BadRequestException('This order does not use VietQR payment');
    }

    const finalAmount = Math.round(Number(order.final_amount));
    const paidRow = await this.db.one<RowDataPacket & { total: number }>(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions WHERE order_id = ? AND status IN ("MATCHED", "UNDERPAID", "OVERPAID")',
      [orderId],
    );
    const orderPaidTotal = Math.round(Number(paidRow?.total || 0));
    const remainingAmount = Math.max(0, finalAmount - orderPaidTotal);

    const bankId = process.env.VIETQR_BANK_ID?.trim() || '';
    const accountNo = process.env.VIETQR_ACCOUNT_NO?.trim() || '';
    const accountName = process.env.VIETQR_ACCOUNT_NAME?.trim() || '';
    const memo = `AKB${order.id}`;
    const expiryTime = order.expires_at ? new Date(order.expires_at).getTime() : null;
    const canPay =
      order.status === 'PENDING_PAYMENT' &&
      ['UNPAID', 'PARTIALLY_PAID'].includes(order.payment_status) &&
      remainingAmount > 0 &&
      (expiryTime === null || expiryTime > Date.now());

    if (canPay && (!bankId || !accountNo || !accountName)) {
      throw new ServiceUnavailableException('VietQR recipient details are not configured');
    }

    const emvcoPayload = canPay
      ? this.vietQrService.generateEmvCoPayload({
          bankBinOrCode: bankId,
          accountNumber: accountNo,
          amount: remainingAmount,
          memo,
        })
      : null;

    return {
      order_id: order.id,
      order_code: order.order_code,
      bank_id: bankId,
      account_no: accountNo,
      account_name: accountName,
      final_amount: finalAmount,
      order_paid_total: orderPaidTotal,
      remaining_amount: remainingAmount,
      memo,
      status: order.status,
      payment_status: order.payment_status,
      payment_method: order.payment_method,
      expires_at: order.expires_at,
      emvco_payload: emvcoPayload,
      can_pay: canPay,
    };
  }

  async getPaymentStatus(orderId: number, user: RequestUser | null, token?: string) {
    const info = await this.getPaymentInfo(orderId, user, token);
    return {
      order_id: info.order_id,
      status: info.status,
      payment_status: info.payment_status,
      final_amount: info.final_amount,
      order_paid_total: info.order_paid_total,
      remaining_amount: info.remaining_amount,
      expires_at: info.expires_at,
      can_pay: info.can_pay,
    };
  }

  validateAuthHeader(authHeader?: string): void {
    const expected = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
    if (!expected) {
      throw new UnauthorizedException('Webhook secret is not configured');
    }

    const match = authHeader?.match(/^Apikey\s+(\S+)$/i);
    if (!match) {
      throw new UnauthorizedException('Expected SePay Authorization: Apikey <API_KEY>');
    }
    const incoming = match[1];
    const hashExpected = crypto.createHash('sha256').update(expected).digest();
    const hashIncoming = crypto.createHash('sha256').update(incoming).digest();

    if (!crypto.timingSafeEqual(hashExpected, hashIncoming)) {
      throw new UnauthorizedException('Invalid Webhook Secret');
    }
  }

  async processBankingWebhook(payload: SePayWebhookPayload, authHeader?: string) {
    this.validateAuthHeader(authHeader);

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new BadRequestException('Invalid SePay webhook payload');
    }

    const transferType = typeof payload.transferType === 'string' ? payload.transferType.trim().toLowerCase() : '';
    if (transferType !== 'in') {
      return { success: true, message: 'Ignored outgoing transfer' };
    }

    const configuredAccount = process.env.VIETQR_ACCOUNT_NO?.trim() || '';
    if (!configuredAccount) {
      throw new ServiceUnavailableException('VietQR beneficiary account is not configured');
    }
    if (typeof payload.accountNumber !== 'string' || !payload.accountNumber.trim()) {
      throw new BadRequestException('SePay accountNumber is required');
    }
    if (payload.accountNumber.trim() !== configuredAccount) {
      return { success: true, message: 'Ignored account mismatch' };
    }

    const transactionCodeValue = payload.id ?? payload.referenceCode;
    const transactionCode = transactionCodeValue === undefined || transactionCodeValue === null
      ? ''
      : String(transactionCodeValue).trim();
    if (!transactionCode || transactionCode.length > 120) {
      throw new BadRequestException('A valid SePay transaction ID is required');
    }

    const amountValue = payload.transferAmount ?? payload.amount;
    const transferAmount = typeof amountValue === 'number' || typeof amountValue === 'string'
      ? Number(amountValue)
      : Number.NaN;
    if (!Number.isSafeInteger(transferAmount) || transferAmount <= 0) {
      throw new BadRequestException('SePay transfer amount must be a positive integer in VND');
    }
    const rawContent = payload.content ?? payload.description ?? '';
    if (typeof rawContent !== 'string') {
      throw new BadRequestException('SePay transaction content must be a string');
    }
    const content = rawContent;

    return this.db.transaction(async (tx) => {
      // The unique transaction code is the idempotency lock across concurrent deliveries.
      let transId: number;
      try {
        const insertRes = await tx.execute(
          `
            INSERT INTO payment_transactions (
              order_id, gateway, transaction_code, amount, order_paid_total, content,
              bank_account, status, raw_payload
            ) VALUES (?, ?, ?, ?, 0, ?, ?, 'MATCHED', ?)
          `,
          [
            null,
            'SEPAY',
            transactionCode,
            transferAmount,
            content,
            payload.accountNumber || null,
            JSON.stringify(payload),
          ],
        );
        transId = insertRes.insertId;
      } catch (err: unknown) {
        const isDuplicate =
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          err.code === 'ER_DUP_ENTRY';
        if (isDuplicate) {
          return { success: true, message: 'Already processed transaction' };
        }
        throw err;
      }

      // 2. Parse order ID
      let orderId: number | null = null;
      if (payload.code) {
        if (typeof payload.code !== 'string') {
          throw new BadRequestException('SePay transaction code must be a string');
        }
        orderId = this.vietQrService.parseOrderFromMemo(payload.code);
      }
      if (!orderId) {
        orderId = this.vietQrService.parseOrderFromMemo(content);
      }

      if (!orderId) {
        await tx.execute('UPDATE payment_transactions SET status = "ORPHAN_PAYMENT", note = "Cannot extract order ID from memo" WHERE id = ?', [transId]);
        return { success: true, message: 'Orphan payment recorded' };
      }

      // 3. Lock order row
      const order = await tx.one<OrderLookupRow>(
        'SELECT id, user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at FROM orders WHERE id = ? FOR UPDATE',
        [orderId],
      );

      if (!order || order.payment_method !== 'VIETQR') {
        await tx.execute('UPDATE payment_transactions SET status = "ORPHAN_PAYMENT", note = "Order not found or payment method is not VIETQR" WHERE id = ?', [transId]);
        return { success: true, message: 'Orphan payment recorded' };
      }

      // Associate transaction with order
      await tx.execute('UPDATE payment_transactions SET order_id = ? WHERE id = ?', [order.id, transId]);

      // 4. State-Machine Guard: Protect already-processed orders
      const expiresAt = order.expires_at ? new Date(order.expires_at).getTime() : null;
      if (order.status === 'CANCELLED' || (expiresAt !== null && expiresAt <= Date.now())) {
        await tx.execute('UPDATE payment_transactions SET status = "EXPIRED_PAYMENT", note = "Payment arrived after the order expired or was cancelled" WHERE id = ?', [transId]);
        return { success: true, message: 'Expired order payment recorded' };
      }

      if (['PROCESSING', 'SHIPPED', 'COMPLETED'].includes(order.status) || order.payment_status === 'PAID') {
        await tx.execute(
          'UPDATE payment_transactions SET status = "DUPLICATE_PAYMENT", note = "Received payment after order was already processed" WHERE id = ?',
          [transId],
        );
        // DO NOT change order status
        return { success: true, message: 'Duplicate payment recorded' };
      }

      if (
        order.status !== 'PENDING_PAYMENT' ||
        !['UNPAID', 'PARTIALLY_PAID'].includes(order.payment_status)
      ) {
        await tx.execute(
          'UPDATE payment_transactions SET status = "ORPHAN_PAYMENT", note = "Order is not in a payable state" WHERE id = ?',
          [transId],
        );
        return { success: true, message: 'Payment recorded for manual review' };
      }

      const pastPaidRow = await tx.one<RowDataPacket & { total: number }>(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions WHERE order_id = ? AND status IN ("MATCHED", "UNDERPAID", "OVERPAID") AND id != ?',
        [order.id, transId],
      );
      const accumulatedPrior = Number(pastPaidRow?.total || 0);
      const totalAccumulated = accumulatedPrior + transferAmount;
      const requiredAmount = Math.round(Number(order.final_amount));

      await tx.execute('UPDATE payment_transactions SET order_paid_total = ? WHERE id = ?', [totalAccumulated, transId]);

      if (totalAccumulated >= requiredAmount) {
        // Sufficient payment
        const transStatus = totalAccumulated > requiredAmount ? 'OVERPAID' : 'MATCHED';
        await tx.execute('UPDATE payment_transactions SET status = ? WHERE id = ?', [transStatus, transId]);
        await tx.execute('UPDATE orders SET payment_status = "PAID", status = "PROCESSING" WHERE id = ?', [order.id]);
        return { success: true, message: 'Order fully paid and processing' };
      } else {
        await tx.execute('UPDATE payment_transactions SET status = "UNDERPAID" WHERE id = ?', [transId]);
        const ttlSetting = await tx.one<RowDataPacket & { setting_value: string | null }>(
          "SELECT setting_value FROM system_settings WHERE setting_key = 'vietqr_order_ttl_minutes'",
        );
        const ttlMinutes = Number(ttlSetting?.setting_value);
        if (!Number.isSafeInteger(ttlMinutes) || ttlMinutes < 5 || ttlMinutes > 60) {
          throw new InternalServerErrorException('VietQR order expiry setting is missing or invalid');
        }
        const nextExpiry = new Date(Date.now() + ttlMinutes * 60 * 1000);
        await tx.execute(
          'UPDATE orders SET payment_status = "PARTIALLY_PAID", expires_at = ? WHERE id = ?',
          [nextExpiry, order.id],
        );
        return { success: true, message: 'Partial payment recorded. Order expiry extended.' };
      }
    });
  }

  async getAdminTransactions() {
    return this.db.query('SELECT * FROM payment_transactions ORDER BY created_at DESC, id DESC LIMIT 100');
  }

  async resolveTransaction(id: number, adminId: number, note: string) {
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(adminId) || adminId <= 0) {
      throw new BadRequestException('Valid transaction and admin IDs are required');
    }
    const trimmedNote = note.trim();
    if (!trimmedNote || trimmedNote.length > 1000) {
      throw new BadRequestException('Resolution note must be between 1 and 1000 characters');
    }

    return this.db.transaction(async (tx) => {
      const transaction = await tx.one<RowDataPacket & { id: number; status: string; reconciliation_status: string }>(
        'SELECT id, status, reconciliation_status FROM payment_transactions WHERE id = ? FOR UPDATE',
        [id],
      );
      if (!transaction) {
        throw new NotFoundException('Transaction not found');
      }
      if (!['ORPHAN_PAYMENT', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNDERPAID', 'OVERPAID'].includes(transaction.status)) {
        throw new BadRequestException('This transaction does not require manual reconciliation');
      }
      if (transaction.reconciliation_status === 'REVIEWED') {
        return { success: true, alreadyReviewed: true };
      }

      await tx.execute(
        `UPDATE payment_transactions
         SET reconciliation_status = 'REVIEWED', reconciliation_note = ?, reconciled_by = ?, reconciled_at = NOW()
         WHERE id = ?`,
        [trimmedNote, adminId, id],
      );
      return { success: true, alreadyReviewed: false };
    });
  }
}