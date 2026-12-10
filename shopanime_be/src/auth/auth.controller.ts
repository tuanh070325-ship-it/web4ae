import { Body, Controller, Get, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import type { Request } from 'express';
import { AuthService, type SessionClientMeta } from './auth.service.js';
import { PasswordResetService } from './password-reset.service.js';
import type { RequestUser } from '../db/auth.guard.js';
import { AuthGuard, CurrentUser } from '../db/auth.guard.js';
import { bindControllerMethods } from '../common/bind-controller-methods.js';

class RegisterDto {
  @IsString()
  username?: string;

  @IsEmail()
  email?: string;

  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  full_name?: string;
}

class LoginDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsString()
  password?: string;
}

class ForgotPasswordRequestDto {
  @IsEmail()
  email?: string;
}

class VerifyResetCodeDto {
  @IsString()
  rid?: string;

  @IsString()
  client_session_token?: string;

  @IsString()
  code?: string;
}

class ValidateResetLinkDto {
  @IsString()
  rid?: string;

  @IsString()
  token?: string;
}

class CompletePasswordResetDto {
  @IsString()
  rid?: string;

  @IsString()
  @MinLength(6)
  new_password?: string;

  @IsOptional()
  @IsString()
  client_session_token?: string;

  @IsOptional()
  @IsString()
  reset_grant_token?: string;

  @IsOptional()
  @IsString()
  link_token?: string;
}

function extractClientMeta(request: Request): SessionClientMeta {
  const forwarded = request.headers['x-forwarded-for'];
  const forwardedIp = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null;
  const userAgentHeader = request.headers['user-agent'];
  return {
    ip: forwardedIp || request.ip || null,
    userAgent: typeof userAgentHeader === 'string' ? userAgentHeader : null,
  };
}

@ApiTags('Auth & Password Reset')
@ApiBearerAuth('bearer')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PasswordResetService) private readonly passwordResetService: PasswordResetService,
  ) {
    bindControllerMethods(this, [
      'register',
      'login',
      'me',
      'logout',
      'forgotPassword',
      'verifyResetCode',
      'validateResetLink',
      'resetPassword',
    ]);
  }

  @Post('register')
  async register(@Body() body: RegisterDto, @Req() request: Request) {
    return { data: await this.authService.register(body, extractClientMeta(request)) };
  }

  @Post('login')
  async login(@Body() body: LoginDto, @Req() request: Request) {
    return { data: await this.authService.login(body, extractClientMeta(request)) };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: RequestUser) {
    return { data: await this.authService.me(user) };
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  async logout(@CurrentUser() user: RequestUser) {
    return this.authService.logout(user);
  }

  @Post('forgot-password')
  async forgotPassword(@Body() body: ForgotPasswordRequestDto, @Req() request: Request) {
    return {
      success: true,
      data: await this.passwordResetService.requestPasswordReset(body.email, extractClientMeta(request)),
      message: 'If the email exists in our system, a 6-digit verification code and password reset link have been sent.',
    };
  }

  @Post('forgot-password/verify-code')
  async verifyResetCode(@Body() body: VerifyResetCodeDto) {
    return {
      success: true,
      data: await this.passwordResetService.verifyResetCode(body),
    };
  }

  @Post('forgot-password/validate-link')
  async validateResetLink(@Body() body: ValidateResetLinkDto) {
    return {
      success: true,
      data: await this.passwordResetService.validateResetLink(body),
    };
  }

  @Post('forgot-password/reset')
  async resetPassword(@Body() body: CompletePasswordResetDto) {
    return this.passwordResetService.resetPassword(body);
  }
}
