import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PaymentsService, type SePayWebhookPayload } from './payments.service.js';
import { CurrentUser, type RequestUser, AuthGuard, AdminGuard, OptionalAuthGuard } from '../db/auth.guard.js';

@ApiTags('Payments, SePay, VietQR & Wallet')
@ApiBearerAuth('bearer')
@Controller()
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly paymentsService: PaymentsService) {}

  private parseId(value: string, field: string): number {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new BadRequestException(`${field} must be a positive integer`);
    }
    return id;
  }

  @Get('payments/vietqr/:orderId')
  @UseGuards(OptionalAuthGuard)
  async getPaymentInfo(
    @Param('orderId') orderId: string,
    @CurrentUser() user: RequestUser | null,
    @Query('token') token?: string,
  ) {
    const data = await this.paymentsService.getPaymentInfo(this.parseId(orderId, 'orderId'), user, token);
    return { success: true, data };
  }

  @Get('payments/status/:orderId')
  @UseGuards(OptionalAuthGuard)
  async getPaymentStatus(
    @Param('orderId') orderId: string,
    @CurrentUser() user: RequestUser | null,
    @Query('token') token?: string,
  ) {
    const data = await this.paymentsService.getPaymentStatus(this.parseId(orderId, 'orderId'), user, token);
    return { success: true, data };
  }

  @Get('payments/sepay-pg/:orderId')
  @UseGuards(OptionalAuthGuard)
  async initSePayPgCheckout(
    @Param('orderId') orderId: string,
    @CurrentUser() user: RequestUser | null,
    @Query('token') token?: string,
  ) {
    const data = await this.paymentsService.initSePayPgCheckout(this.parseId(orderId, 'orderId'), user, token);
    return { success: true, data };
  }

  @Post('payments/sepay-pg/:orderId/sync')
  @UseGuards(OptionalAuthGuard)
  async syncSePayPgOrder(
    @Param('orderId') orderId: string,
    @CurrentUser() user: RequestUser | null,
    @Query('token') token?: string,
  ) {
    const data = await this.paymentsService.syncSePayPgOrder(this.parseId(orderId, 'orderId'), user, token);
    return { success: true, data };
  }

  @Post('payments/webhook')
  async handleWebhook(
    @Body() body: SePayWebhookPayload,
    @Headers('authorization') authHeader?: string,
  ) {
    const result = await this.paymentsService.processBankingWebhook(body, authHeader);
    return result;
  }

  @Get('admin/payments/transactions')
  @UseGuards(AuthGuard, AdminGuard)
  async getAdminTransactions() {
    const data = await this.paymentsService.getAdminTransactions();
    return { success: true, data };
  }

  @Post('admin/payments/test-sepay')
  @UseGuards(AuthGuard, AdminGuard)
  async initAdminTestSePay(@Body() body: { amount?: unknown; description?: unknown }) {
    const data = this.paymentsService.initAdminTestSePay(body?.amount, body?.description);
    return { success: true, data };
  }

  @Post('admin/payments/test-sepay/check')
  @UseGuards(AuthGuard, AdminGuard)
  async checkAdminTestSePay(@Body() body: { invoice_number?: unknown }) {
    const data = await this.paymentsService.checkAdminTestSePay(body?.invoice_number);
    return { success: true, data };
  }

  @Get('payments/wallet')
  @UseGuards(AuthGuard)
  async getCustomerWallet(@CurrentUser() user: RequestUser) {
    const data = await this.paymentsService.getCustomerWallet(user.id);
    return { success: true, data };
  }

  @Post('payments/wallet/deposit')
  @UseGuards(AuthGuard)
  async createWalletDeposit(
    @CurrentUser() user: RequestUser,
    @Body() body: { amount_vnd?: unknown; description?: unknown },
  ) {
    const data = await this.paymentsService.createWalletDeposit(user.id, body?.amount_vnd, body?.description);
    return { success: true, data };
  }

  @Post('payments/wallet/deposit/sync')
  @UseGuards(AuthGuard)
  async syncWalletDeposit(
    @CurrentUser() user: RequestUser,
    @Body() body: { deposit_code?: unknown; callback_hint?: unknown },
  ) {
    const data = await this.paymentsService.syncWalletDeposit(user.id, body?.deposit_code, body?.callback_hint);
    return { success: true, data };
  }

  @Post('admin/payments/transactions/:id/resolve')
  @UseGuards(AuthGuard, AdminGuard)
  async resolveTransaction(
    @Param('id') id: string,
    @Body() body: { note?: unknown },
    @CurrentUser() user: RequestUser,
  ) {
    if (typeof body?.note !== 'string' || !user?.id) {
      throw new BadRequestException('A reconciliation note and authenticated admin are required');
    }
    const data = await this.paymentsService.resolveTransaction(this.parseId(id, 'transaction id'), user.id, body.note);
    return { success: true, data };
  }

  @Get('admin/payments/deposits')
  @UseGuards(AuthGuard, AdminGuard)
  async getAdminWalletOverview() {
    const data = await this.paymentsService.getAdminWalletOverview();
    return { success: true, data };
  }

  @Post('admin/payments/deposits/:id/sync')
  @UseGuards(AuthGuard, AdminGuard)
  async adminSyncWalletDeposit(@Param('id') id: string) {
    const data = await this.paymentsService.adminSyncWalletDeposit(this.parseId(id, 'deposit id'));
    return { success: true, data };
  }
}