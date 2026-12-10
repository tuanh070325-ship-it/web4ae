import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminGuard, AuthGuard, CurrentUser, type RequestUser } from '../db/auth.guard.js';
import { SettingsService } from './settings.service.js';

@ApiTags('System Settings & Audit Logs')
@ApiBearerAuth('bearer')
@Controller('settings')
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settingsService: SettingsService) {}

  @Get()
  async getPublicSettings() {
    const data = await this.settingsService.getPublicSettings();
    return { success: true, data };
  }

  @Get('admin')
  @UseGuards(AuthGuard, AdminGuard)
  async getAdminSettings() {
    const data = await this.settingsService.getAdminSettings();
    return { success: true, data };
  }

  @Get('audit-logs')
  @UseGuards(AuthGuard, AdminGuard)
  async getAuditLogs(@Query('limit') limit?: string) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 50;
    const data = await this.settingsService.getAuditLogs(Number.isFinite(parsedLimit) ? parsedLimit : 50);
    return { success: true, data };
  }

  @Put()
  @UseGuards(AuthGuard, AdminGuard)
  async updateSettings(
    @CurrentUser() user: RequestUser | null,
    @Body() body: { settings?: Record<string, unknown> } & Record<string, unknown>,
    @Req() req: Request,
  ) {
    if (!user?.id) {
      throw new BadRequestException('Authenticated admin user is required');
    }

    const payload =
      body && typeof body.settings === 'object' && body.settings !== null && !Array.isArray(body.settings)
        ? body.settings
        : body;

    const forwarded = req.headers['x-forwarded-for'];
    const rawIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim() || req.ip;

    const result = await this.settingsService.updateSettings(user.id, payload, rawIp);
    const adminData = await this.settingsService.getAdminSettings();
    return {
      success: true,
      data: {
        ...result,
        ...adminData,
      },
    };
  }
}
