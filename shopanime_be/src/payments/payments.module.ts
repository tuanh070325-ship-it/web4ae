import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { VietQrService } from './vietqr.service.js';

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, VietQrService],
  exports: [PaymentsService, VietQrService],
})
export class PaymentsModule {}