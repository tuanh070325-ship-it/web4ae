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
import { SePayPgClient } from 'sepay-pg-node';
import { getUsdToVndRate, roundUsd, usdToVnd, vndToUsd } from '../common/currency.js';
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

  private async loadAuthorizedOrder(orderId: number, user: RequestUser | null, token?: string): Promise<OrderLookupRow> {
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

    return order;
  }

  private getSePayPgClient(): SePayPgClient {
    const merchantId = process.env.SEPAY_PG_MERCHANT_ID?.trim() || '';
    const secretKey = process.env.SEPAY_PG_SECRET_KEY?.trim() || '';
    if (!merchantId || !secretKey) {
      throw new ServiceUnavailableException('SePay Payment Gateway credentials are not configured');
    }
    const env = process.env.SEPAY_PG_ENV?.trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
    return new SePayPgClient({
      env,
      merchant_id: merchantId,
      secret_key: secretKey,
    });
  }

  private getFrontendOrigin(): string {
    const raw = (process.env.FRONTEND_URL || 'http://localhost:3003').split(',')[0].trim();
    return raw.replace(/\/$/, '') || 'http://localhost:3003';
  }

  async getPaymentInfo(orderId: number, user: RequestUser | null, token?: string) {
    const order = await this.loadAuthorizedOrder(orderId, user, token);
    if (order.payment_method !== 'VIETQR') {
      throw new BadRequestException('This order does not use VietQR payment');
    }

    const finalAmountUsd = roundUsd(Number(order.final_amount));
    const finalAmount = usdToVnd(finalAmountUsd);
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
      final_amount_usd: finalAmountUsd,
      exchange_rate: getUsdToVndRate(),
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
      const requiredAmount = usdToVnd(Number(order.final_amount));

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

  async initSePayPgCheckout(orderId: number, user: RequestUser | null, token?: string) {
    const order = await this.loadAuthorizedOrder(orderId, user, token);
    if (order.payment_method !== 'SEPAY_PG') {
      throw new BadRequestException('This order does not use SePay Payment Gateway');
    }

    const expiryTime = order.expires_at ? new Date(order.expires_at).getTime() : null;
    const canPay =
      order.status === 'PENDING_PAYMENT' &&
      ['UNPAID', 'PARTIALLY_PAID'].includes(order.payment_status) &&
      (expiryTime === null || expiryTime > Date.now());
    if (!canPay) {
      throw new BadRequestException('This order is no longer eligible for payment');
    }

    const amountVnd = usdToVnd(roundUsd(Number(order.final_amount)));
    if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0) {
      throw new BadRequestException('Invalid order amount for SePay Payment Gateway');
    }

    const client = this.getSePayPgClient();
    const frontendOrigin = this.getFrontendOrigin();
    const baseOrderUrl = `${frontendOrigin}/orders/${order.id}`;

    const checkoutUrl = client.checkout.initCheckoutUrl();
    const fields = client.checkout.initOneTimePaymentFields({
      payment_method: 'BANK_TRANSFER',
      order_invoice_number: order.order_code,
      order_amount: amountVnd,
      currency: 'VND',
      order_description: `Thanh toan don hang ${order.order_code}`,
      success_url: `${baseOrderUrl}?payment=success`,
      error_url: `${baseOrderUrl}?payment=error`,
      cancel_url: `${baseOrderUrl}?payment=cancel`,
    });

    return {
      checkout_url: checkoutUrl,
      fields,
      order_id: order.id,
      order_code: order.order_code,
      amount_vnd: amountVnd,
    };
  }

  async syncSePayPgOrder(orderId: number, user: RequestUser | null, token?: string) {
    const order = await this.loadAuthorizedOrder(orderId, user, token);
    if (order.payment_method !== 'SEPAY_PG') {
      throw new BadRequestException('This order does not use SePay Payment Gateway');
    }

    if (order.payment_status === 'PAID' || order.status !== 'PENDING_PAYMENT') {
      return {
        order_id: order.id,
        status: order.status,
        payment_status: order.payment_status,
        synced: false,
      };
    }

    const client = this.getSePayPgClient();
    let pgData: Record<string, unknown> | null = null;
    try {
      const response = await client.order.retrieve(order.order_code);
      const raw = response?.data as Record<string, unknown> | undefined;
      pgData = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) as Record<string, unknown> | null;
    } catch (error) {
      this.logger.warn(`SePay PG retrieve failed for ${order.order_code}: ${error instanceof Error ? error.message : String(error)}`);
      return {
        order_id: order.id,
        status: order.status,
        payment_status: order.payment_status,
        synced: false,
      };
    }

    const pgStatus = String(
      pgData?.order_status ?? pgData?.payment_status ?? pgData?.status ?? '',
    ).toUpperCase();
    const isPaidOnGateway = ['CAPTURED', 'PAID', 'COMPLETED', 'SUCCESS'].includes(pgStatus);

    if (!isPaidOnGateway) {
      return {
        order_id: order.id,
        status: order.status,
        payment_status: order.payment_status,
        gateway_status: pgStatus || 'UNKNOWN',
        synced: false,
      };
    }

    const amountVnd = usdToVnd(roundUsd(Number(order.final_amount)));
    const transactionCode = String(pgData?.id ?? pgData?.transaction_id ?? `SEPAY-PG-${order.order_code}`);

    return this.db.transaction(async (tx) => {
      const locked = await tx.one<OrderLookupRow>(
        'SELECT id, user_id, order_code, final_amount, status, payment_status, payment_method, order_access_token, expires_at FROM orders WHERE id = ? FOR UPDATE',
        [order.id],
      );
      if (!locked || locked.payment_status === 'PAID' || locked.status !== 'PENDING_PAYMENT') {
        return {
          order_id: order.id,
          status: locked?.status ?? order.status,
          payment_status: locked?.payment_status ?? order.payment_status,
          synced: false,
        };
      }

      try {
        await tx.execute(
          `INSERT INTO payment_transactions (
            order_id, gateway, transaction_code, amount, order_paid_total, content,
            bank_account, status, raw_payload
          ) VALUES (?, 'SEPAY_PG', ?, ?, ?, ?, NULL, 'MATCHED', ?)`,
          [
            locked.id,
            transactionCode,
            amountVnd,
            amountVnd,
            `SePay PG ${locked.order_code}`,
            JSON.stringify(pgData ?? {}),
          ],
        );
      } catch (err: unknown) {
        const isDuplicate = typeof err === 'object' && err !== null && 'code' in err && err.code === 'ER_DUP_ENTRY';
        if (!isDuplicate) {
          throw err;
        }
      }

      await tx.execute(
        'UPDATE orders SET payment_status = "PAID", status = "PROCESSING", updated_at = NOW() WHERE id = ?',
        [locked.id],
      );

      return {
        order_id: locked.id,
        status: 'PROCESSING',
        payment_status: 'PAID',
        synced: true,
      };
    });
  }

  initAdminTestSePay(amountInput: unknown, descriptionInput: unknown) {
    const amount = typeof amountInput === 'number' || typeof amountInput === 'string'
      ? Number(amountInput)
      : Number.NaN;
    if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 500_000_000) {
      throw new BadRequestException('Amount must be an integer between 1,000 and 500,000,000 VND');
    }

    const rawDescription = typeof descriptionInput === 'string' ? descriptionInput.trim() : '';
    const invoiceNumber = `ADMIN-TEST-${Date.now()}`;
    const description = (rawDescription || `Test SePay ${invoiceNumber}`).slice(0, 200);

    const client = this.getSePayPgClient();
    const frontendOrigin = this.getFrontendOrigin();
    const baseReturnUrl = `${frontendOrigin}/admin/transactions`;
    const encodedInvoice = encodeURIComponent(invoiceNumber);

    const checkoutUrl = client.checkout.initCheckoutUrl();
    const fields = client.checkout.initOneTimePaymentFields({
      payment_method: 'BANK_TRANSFER',
      order_invoice_number: invoiceNumber,
      order_amount: amount,
      currency: 'VND',
      order_description: description,
      success_url: `${baseReturnUrl}?sepay_test=success&invoice=${encodedInvoice}`,
      error_url: `${baseReturnUrl}?sepay_test=error&invoice=${encodedInvoice}`,
      cancel_url: `${baseReturnUrl}?sepay_test=cancel&invoice=${encodedInvoice}`,
    });

    return {
      checkout_url: checkoutUrl,
      fields,
      invoice_number: invoiceNumber,
      amount,
      description,
    };
  }

  async checkAdminTestSePay(invoiceNumberInput: unknown) {
    const invoiceNumber = typeof invoiceNumberInput === 'string' ? invoiceNumberInput.trim() : '';
    if (!invoiceNumber || invoiceNumber.length > 100) {
      throw new BadRequestException('Valid SePay invoice number is required');
    }

    const client = this.getSePayPgClient();
    try {
      const response = await client.order.retrieve(invoiceNumber);
      const raw = response?.data as Record<string, unknown> | undefined;
      const pgData = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) as Record<string, unknown> | null;
      const gatewayStatus = String(
        pgData?.order_status ?? pgData?.payment_status ?? pgData?.status ?? 'UNKNOWN',
      ).toUpperCase();
      const paid = ['CAPTURED', 'PAID', 'COMPLETED', 'SUCCESS'].includes(gatewayStatus);

      return {
        invoice_number: invoiceNumber,
        paid,
        gateway_status: gatewayStatus,
        amount: pgData?.order_amount ?? null,
      };
    } catch (error) {
      this.logger.warn(
        `Admin SePay test retrieve failed for ${invoiceNumber}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        invoice_number: invoiceNumber,
        paid: false,
        gateway_status: 'NOT_FOUND',
        amount: null,
      };
    }
  }

  async getCustomerWallet(userId: number) {
    const userRow = await this.db.one<RowDataPacket & { wallet_balance_vnd: number | string }>(
      'SELECT wallet_balance_vnd FROM users WHERE id = ?',
      [userId],
    );
    if (!userRow) {
      throw new NotFoundException('User not found');
    }

    const balanceVnd = Math.max(0, Number(userRow.wallet_balance_vnd || 0));
    const deposits = await this.db.query<RowDataPacket>(
      `
        SELECT id, deposit_code, amount_vnd, gateway, gateway_status, status, description, credited_at, created_at
        FROM wallet_deposits
        WHERE user_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 50
      `,
      [userId],
    );

    return {
      balance_vnd: balanceVnd,
      balance_usd: vndToUsd(balanceVnd),
      exchange_rate: getUsdToVndRate(),
      deposits,
    };
  }

  async createWalletDeposit(userId: number, amountInput: unknown, descriptionInput: unknown) {
    const amountVnd = typeof amountInput === 'number' || typeof amountInput === 'string'
      ? Number(amountInput)
      : Number.NaN;
    if (!Number.isSafeInteger(amountVnd) || amountVnd < 2000 || amountVnd > 500_000_000) {
      throw new BadRequestException('Deposit amount must be an integer between 2,000 and 500,000,000 VND');
    }

    const rawDesc = typeof descriptionInput === 'string' ? descriptionInput.trim() : '';
    const depositCode = `DEP-${userId}-${Date.now()}`;
    const description = (rawDesc || `Nap tien vi AkibaCore ${depositCode}`).slice(0, 200);

    const client = this.getSePayPgClient();
    const frontendOrigin = this.getFrontendOrigin();
    const baseWalletUrl = `${frontendOrigin}/wallet`;
    const encodedCode = encodeURIComponent(depositCode);

    await this.db.execute(
      `
        INSERT INTO wallet_deposits (user_id, deposit_code, amount_vnd, gateway, gateway_status, status, description)
        VALUES (?, ?, ?, 'SEPAY_PG', 'PENDING', 'PENDING', ?)
      `,
      [userId, depositCode, amountVnd, description],
    );

    const checkoutUrl = client.checkout.initCheckoutUrl();
    const fields = client.checkout.initOneTimePaymentFields({
      payment_method: 'BANK_TRANSFER',
      order_invoice_number: depositCode,
      order_amount: amountVnd,
      currency: 'VND',
      order_description: description,
      success_url: `${baseWalletUrl}?deposit=success&code=${encodedCode}`,
      error_url: `${baseWalletUrl}?deposit=error&code=${encodedCode}`,
      cancel_url: `${baseWalletUrl}?deposit=cancel&code=${encodedCode}`,
    });

    return {
      checkout_url: checkoutUrl,
      fields,
      deposit_code: depositCode,
      amount_vnd: amountVnd,
      description,
    };
  }

  async syncWalletDeposit(userId: number, depositCodeInput: unknown, callbackHint?: unknown) {
    const depositCode = typeof depositCodeInput === 'string' ? depositCodeInput.trim() : '';
    if (!depositCode || depositCode.length > 64) {
      throw new BadRequestException('Valid deposit code is required');
    }

    const existing = await this.db.one<RowDataPacket & {
      id: number;
      user_id: number;
      amount_vnd: number | string;
      status: string;
      gateway_status: string;
    }>(
      'SELECT id, user_id, amount_vnd, status, gateway_status FROM wallet_deposits WHERE deposit_code = ? AND user_id = ?',
      [depositCode, userId],
    );

    if (!existing) {
      throw new NotFoundException('Deposit record not found');
    }

    if (existing.status === 'COMPLETED') {
      const wallet = await this.getCustomerWallet(userId);
      return { synced: false, already_completed: true, deposit_code: depositCode, status: 'COMPLETED', ...wallet };
    }

    const client = this.getSePayPgClient();
    let pgData: Record<string, unknown> | null = null;
    try {
      const response = await client.order.retrieve(depositCode);
      const raw = response?.data as Record<string, unknown> | undefined;
      pgData = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) as Record<string, unknown> | null;
    } catch (error) {
      this.logger.warn(
        `Wallet deposit retrieve failed for ${depositCode}: ${error instanceof Error ? error.message : String(error)}`,
      );
      if (callbackHint === 'cancel' || callbackHint === 'error') {
        const nextStatus = callbackHint === 'cancel' ? 'CANCELLED' : 'FAILED';
        await this.db.execute(
          'UPDATE wallet_deposits SET status = ?, gateway_status = ? WHERE id = ? AND status = "PENDING"',
          [nextStatus, nextStatus, existing.id],
        );
      }
      const wallet = await this.getCustomerWallet(userId);
      return { synced: false, already_completed: false, deposit_code: depositCode, status: existing.status, ...wallet };
    }

    const gatewayStatus = String(
      pgData?.order_status ?? pgData?.payment_status ?? pgData?.status ?? 'PENDING',
    ).toUpperCase();
    const isPaid = ['CAPTURED', 'PAID', 'COMPLETED', 'SUCCESS'].includes(gatewayStatus);

    if (!isPaid) {
      const nextStatus = ['CANCELLED', 'VOIDED'].includes(gatewayStatus)
        ? 'CANCELLED'
        : ['FAILED', 'DECLINED'].includes(gatewayStatus)
          ? 'FAILED'
          : 'PENDING';
      await this.db.execute(
        'UPDATE wallet_deposits SET gateway_status = ?, status = ?, raw_payload = ? WHERE id = ? AND status = "PENDING"',
        [gatewayStatus, nextStatus, JSON.stringify(pgData ?? {}), existing.id],
      );
      const wallet = await this.getCustomerWallet(userId);
      return { synced: false, already_completed: false, deposit_code: depositCode, status: nextStatus, ...wallet };
    }

    const synced = await this.db.transaction(async (tx) => {
      const locked = await tx.one<RowDataPacket & { id: number; amount_vnd: number | string; status: string }>(
        'SELECT id, amount_vnd, status FROM wallet_deposits WHERE id = ? AND user_id = ? FOR UPDATE',
        [existing.id, userId],
      );
      if (!locked || locked.status === 'COMPLETED') {
        return false;
      }

      const creditAmount = Math.round(Number(locked.amount_vnd));
      await tx.execute(
        `UPDATE wallet_deposits
         SET status = 'COMPLETED', gateway_status = ?, raw_payload = ?, credited_at = NOW()
         WHERE id = ?`,
        [gatewayStatus, JSON.stringify(pgData ?? {}), locked.id],
      );
      await tx.execute(
        'UPDATE users SET wallet_balance_vnd = wallet_balance_vnd + ? WHERE id = ?',
        [creditAmount, userId],
      );
      return true;
    });

    const wallet = await this.getCustomerWallet(userId);
    return {
      synced,
      already_completed: !synced,
      deposit_code: depositCode,
      status: 'COMPLETED',
      ...wallet,
    };
  }

  async getAdminWalletOverview() {
    const deposits = await this.db.query<RowDataPacket>(
      `
        SELECT
          d.id,
          d.user_id,
          d.deposit_code,
          d.amount_vnd,
          d.gateway,
          d.gateway_status,
          d.status,
          d.description,
          d.credited_at,
          d.created_at,
          d.updated_at,
          u.username,
          u.email,
          u.full_name,
          u.wallet_balance_vnd AS user_balance_vnd
        FROM wallet_deposits d
        JOIN users u ON u.id = d.user_id
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT 500
      `,
    );

    const accounts = await this.db.query<RowDataPacket>(
      `
        SELECT
          u.id,
          u.username,
          u.email,
          u.full_name,
          u.role,
          u.status,
          u.wallet_balance_vnd,
          COALESCE(SUM(CASE WHEN d.status = 'COMPLETED' THEN d.amount_vnd ELSE 0 END), 0) AS total_credited_vnd,
          COUNT(d.id) AS total_deposits_count,
          COALESCE(SUM(CASE WHEN d.status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_count,
          COALESCE(SUM(CASE WHEN d.status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_count,
          MAX(d.created_at) AS last_deposit_at,
          MAX(d.credited_at) AS last_credited_at
        FROM users u
        LEFT JOIN wallet_deposits d ON d.user_id = u.id
        WHERE u.role = 'CUSTOMER' OR u.wallet_balance_vnd > 0 OR d.id IS NOT NULL
        GROUP BY u.id, u.username, u.email, u.full_name, u.role, u.status, u.wallet_balance_vnd
        ORDER BY u.wallet_balance_vnd DESC, last_deposit_at DESC, u.id DESC
      `,
    );

    const summaryRow = await this.db.one<RowDataPacket & {
      total_credited_vnd: number | string;
      completed_count: number | string;
      pending_count: number | string;
      failed_or_cancelled_count: number | string;
    }>(
      `
        SELECT
          COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN amount_vnd ELSE 0 END), 0) AS total_credited_vnd,
          COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_count,
          COALESCE(SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_count,
          COALESCE(SUM(CASE WHEN status IN ('FAILED', 'CANCELLED') THEN 1 ELSE 0 END), 0) AS failed_or_cancelled_count
        FROM wallet_deposits
      `,
    );

    const totalBalanceRow = await this.db.one<RowDataPacket & { total_wallet_balance_vnd: number | string }>(
      'SELECT COALESCE(SUM(wallet_balance_vnd), 0) AS total_wallet_balance_vnd FROM users',
    );

    const totalCreditedVnd = Math.max(0, Number(summaryRow?.total_credited_vnd || 0));
    const totalWalletBalanceVnd = Math.max(0, Number(totalBalanceRow?.total_wallet_balance_vnd || 0));

    return {
      summary: {
        total_credited_vnd: totalCreditedVnd,
        total_credited_usd: vndToUsd(totalCreditedVnd),
        total_wallet_balance_vnd: totalWalletBalanceVnd,
        total_wallet_balance_usd: vndToUsd(totalWalletBalanceVnd),
        completed_count: Number(summaryRow?.completed_count || 0),
        pending_count: Number(summaryRow?.pending_count || 0),
        failed_or_cancelled_count: Number(summaryRow?.failed_or_cancelled_count || 0),
        exchange_rate: getUsdToVndRate(),
      },
      deposits,
      accounts,
    };
  }

  async adminSyncWalletDeposit(depositId: number) {
    if (!Number.isSafeInteger(depositId) || depositId <= 0) {
      throw new BadRequestException('Valid deposit ID is required');
    }
    const row = await this.db.one<RowDataPacket & { id: number; user_id: number; deposit_code: string }>(
      'SELECT id, user_id, deposit_code FROM wallet_deposits WHERE id = ?',
      [depositId],
    );
    if (!row) {
      throw new NotFoundException('Deposit record not found');
    }
    return this.syncWalletDeposit(Number(row.user_id), row.deposit_code);
  }
}