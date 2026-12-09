import { Body, Controller, Inject, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ShippingService, type CalculateFeeInput } from './shipping.service.js';

@ApiTags('Shipping Quotes & HMAC Verification')
@Controller('shipping')
export class ShippingController {
  constructor(@Inject(ShippingService) private readonly shippingService: ShippingService) {}

  @Post('calculate-fee')
  async calculateFee(@Body() body: CalculateFeeInput) {
    return this.shippingService.calculateFee(body);
  }
}