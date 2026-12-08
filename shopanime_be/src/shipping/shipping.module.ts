import { Module } from '@nestjs/common';
import { ShippingController } from './shipping.controller.js';
import { ShippingService } from './shipping.service.js';
import { ViettelPostService } from './carriers/viettelpost.service.js';
import { InternalMatrixService } from './carriers/internal-matrix.service.js';

@Module({
  controllers: [ShippingController],
  providers: [ShippingService, ViettelPostService, InternalMatrixService],
  exports: [ShippingService],
})
export class ShippingModule {}