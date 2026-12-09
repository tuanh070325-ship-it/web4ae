import { Module, type OnModuleInit, Inject } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { OrdersCleanupService } from './orders-cleanup.service.js';
import { ChatbotModule } from '../chatbot/chatbot.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { LocationsModule } from '../locations/locations.module.js';

@Module({
  imports: [ChatbotModule, ShippingModule, LocationsModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrdersCleanupService],
  exports: [OrdersService, OrdersCleanupService],
})
export class OrdersModule implements OnModuleInit {
  constructor(@Inject(OrdersCleanupService) private readonly cleanupService: OrdersCleanupService) {}

  onModuleInit() {
    this.cleanupService.startCron(60000);
  }
}