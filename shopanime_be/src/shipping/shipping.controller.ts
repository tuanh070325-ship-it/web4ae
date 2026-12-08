import { Body, Controller, Inject, Post } from '@nestjs/common';
import { ShippingService, type CalculateFeeInput } from './shipping.service.js';

@Controller('shipping')
export class ShippingController {
  constructor(@Inject(ShippingService) private readonly shippingService: ShippingService) {}

  @Post('calculate-fee')
  async calculateFee(@Body() body: CalculateFeeInput) {
    return this.shippingService.calculateFee(body);
  }
}