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
}