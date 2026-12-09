import { Module } from '@nestjs/common';
import { DbModule } from './db/db.module.js';
import { UsersModule } from './users/users.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CartModule } from './cart/cart.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { CommunityModule } from './community/community.module.js';
import { AuthModule } from './auth/auth.module.js';
import { WishlistModule } from './wishlist/wishlist.module.js';
import { ChatbotModule } from './chatbot/chatbot.module.js';
import { ProductAiModule } from './product-ai/product-ai.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { LocationsModule } from './locations/locations.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ShippingModule } from './shipping/shipping.module.js';
import { SettingsModule } from './settings/settings.module.js';

@Module({
  imports: [
    DbModule,
    AuthModule,
    UsersModule,
    CatalogModule,
    CartModule,
    WishlistModule,
    OrdersModule,
    CommunityModule,
    ChatbotModule,
    ProductAiModule,
    UploadsModule,
    AnalyticsModule,
    LocationsModule,
    PaymentsModule,
    ShippingModule,
    SettingsModule,
  ],
})
export class AppModule {}
