import { Logger } from '@nestjs/common';

const logger = new Logger('EnvironmentValidation');

const INSECURE_PLACEHOLDERS = [
  'replace-with',
  'super-secret',
  'change-me',
  'secret-key',
  'default-secret',
];

function isPlaceholder(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const lower = value.toLowerCase();
  return INSECURE_PLACEHOLDERS.some((p) => lower.includes(p));
}

export function validateEnvironment(): void {
  const isProduction = process.env.NODE_ENV === 'production';

  // Set default values if not defined
  if (!process.env.SHIPPING_FEATURE_VIETTELPOST) {
    process.env.SHIPPING_FEATURE_VIETTELPOST = 'false';
  }

  if (!process.env.VIETQR_BANK_ID) {
    process.env.VIETQR_BANK_ID = 'MB';
  }

  if (isProduction) {
    const errors: string[] = [];

    if (!process.env.JWT_SECRET || isPlaceholder(process.env.JWT_SECRET)) {
      errors.push('JWT_SECRET must be set to a secure random value in production.');
    }

    if (
      !process.env.PAYMENT_WEBHOOK_SECRET ||
      isPlaceholder(process.env.PAYMENT_WEBHOOK_SECRET) ||
      process.env.PAYMENT_WEBHOOK_SECRET.length < 32
    ) {
      errors.push('PAYMENT_WEBHOOK_SECRET must be set to a secure random secret of at least 32 characters in production.');
    }

    if (!process.env.VIETQR_BANK_ID || !process.env.VIETQR_ACCOUNT_NO || !process.env.VIETQR_ACCOUNT_NAME) {
      errors.push('VIETQR_BANK_ID, VIETQR_ACCOUNT_NO, and VIETQR_ACCOUNT_NAME are required in production.');
    }

    if (!process.env.ADMIN_EMAIL_WEBHOOK_URL?.trim()) {
      errors.push('ADMIN_EMAIL_WEBHOOK_URL is required in production for password reset emails.');
    }

    if (
      !process.env.SHIPPING_SIGNING_KEY ||
      isPlaceholder(process.env.SHIPPING_SIGNING_KEY) ||
      process.env.SHIPPING_SIGNING_KEY.length < 32
    ) {
      errors.push('SHIPPING_SIGNING_KEY must be a secure random value of at least 32 characters in production.');
    }

    if (process.env.SHIPPING_FEATURE_VIETTELPOST === 'true') {
      if (!process.env.VIETPOST_TOKEN && !process.env.VIETTELPOST_TOKEN) {
        errors.push('VIETTELPOST_TOKEN is required when SHIPPING_FEATURE_VIETTELPOST is true.');
      }
      if (process.env.VIETTELPOST_MAPPING_VERIFIED !== 'true') {
        errors.push('VIETTELPOST_MAPPING_VERIFIED must be true before enabling live ViettelPost quotes.');
      }
    }

    if (errors.length > 0) {
      logger.error('CRITICAL PRODUCTION CONFIGURATION ERROR:');
      for (const err of errors) {
        logger.error(` - ${err}`);
      }
      process.exit(1);
    }
  } else {
    if (isPlaceholder(process.env.JWT_SECRET)) {
      logger.warn('Running with development/placeholder JWT_SECRET.');
    }
    if (isPlaceholder(process.env.PAYMENT_WEBHOOK_SECRET)) {
      logger.warn('Running with development/placeholder PAYMENT_WEBHOOK_SECRET.');
    }
  }
}