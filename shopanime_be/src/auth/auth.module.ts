import { Module } from '@nestjs/common';
import { DbModule } from '../db/db.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailWebhookService } from './email-webhook.service.js';
import { PasswordResetService } from './password-reset.service.js';

@Module({
  imports: [DbModule],
  controllers: [AuthController],
  providers: [AuthService, EmailWebhookService, PasswordResetService],
  exports: [AuthService, EmailWebhookService, PasswordResetService],
})
export class AuthModule {}
