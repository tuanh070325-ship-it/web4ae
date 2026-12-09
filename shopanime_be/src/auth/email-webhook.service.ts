import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export interface PasswordResetEmailParams {
  toEmail: string;
  toName: string;
  sessionId: string;
  code: string;
  resetUrl: string;
  expiresInMinutes: number;
  expiresAt: Date;
}

export interface EmailWebhookDispatchResult {
  delivered: boolean;
  mode: 'webhook' | 'dev_fallback';
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveEmailLogoBase64(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'shopanime_fe/public/img/email-logo.png'),
    path.resolve(process.cwd(), '../shopanime_fe/public/img/email-logo.png'),
    path.resolve(currentDir, '../../../shopanime_fe/public/img/email-logo.png'),
    path.resolve(currentDir, '../../../../shopanime_fe/public/img/email-logo.png'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate).toString('base64');
    }
  }
  return null;
}

@Injectable()
export class EmailWebhookService {
  private readonly logger = new Logger(EmailWebhookService.name);
  private readonly cachedLogoBase64 = resolveEmailLogoBase64();

  getSystemEmail(): string {
    return process.env.ADMIN_SYSTEM_EMAIL?.trim() || 'support@akibacore.vn';
  }

  getFrontendOrigin(): string {
    const raw = (process.env.FRONTEND_URL || 'http://localhost:3003').split(',')[0].trim();
    return raw.replace(/\/$/, '') || 'http://localhost:3003';
  }

  buildPasswordResetEmailTemplate(params: PasswordResetEmailParams): {
    subject: string;
    html: string;
    text: string;
    logoUrl: string;
  } {
    const frontendOrigin = this.getFrontendOrigin();
    const logoUrl = `${frontendOrigin}/img/email-logo.png`;
    // Use cid:akibacore-logo when inline attachment is present & origin is non-HTTPS localhost, otherwise public HTTPS logoUrl
    const imgSrc =
      this.cachedLogoBase64 && !logoUrl.startsWith('https://') ? 'cid:akibacore-logo' : logoUrl;
    const systemEmail = this.getSystemEmail();

    const safeName = escapeHtml(params.toName || 'AkibaCore Member');
    const safeCode = escapeHtml(params.code);
    const safeResetUrl = escapeHtml(params.resetUrl);
    const safeLogoSrc = escapeHtml(imgSrc);
    const safeSystemEmail = escapeHtml(systemEmail);
    const formattedExpiry = escapeHtml(
      params.expiresAt.toLocaleString('en-US', {
        timeZone: 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour12: true,
      }) + ' UTC',
    );

    const subject = `[AkibaCore] Verification Code ${params.code} - Reset Your Password`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#111827;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f6f9;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 28px rgba(15,23,42,0.06);">
          <!-- Top Brand Accent -->
          <tr>
            <td style="height:4px;background-color:#e63946;font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Dark Brand Header with System Logo -->
          <tr>
            <td style="background-color:#111216;padding:24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="52" valign="middle" style="width:52px;padding-right:12px;">
                    <img src="${safeLogoSrc}" alt="A" width="44" height="44" style="display:block;width:44px;height:44px;border:0;border-radius:10px;background-color:#1a1b22;color:#e63946;font-weight:900;font-size:22px;line-height:44px;text-align:center;" />
                  </td>
                  <td valign="middle">
                    <div style="font-size:21px;font-weight:900;letter-spacing:0.4px;color:#ffffff;line-height:1.2;">
                      Akiba<span style="color:#e63946;">Core</span>
                    </div>
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#a0a5b1;margin-top:3px;">
                      Account Security
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:32px 32px 24px 32px;">
              <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:800;color:#111827;line-height:1.35;">
                Password Reset Request
              </h1>
              <p style="margin:0 0 20px 0;font-size:14px;line-height:1.65;color:#374151;">
                Hello <strong>${safeName}</strong>,<br />
                AkibaCore received a request to reset the password for your account. Enter the <strong>6-digit verification code</strong> below on the verification page, or click the button to reset your password directly:
              </p>

              <!-- 6-Digit Verification Code Box -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" style="background-color:#fff5f6;border:1.5px dashed #e63946;border-radius:12px;padding:20px 16px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#b91c1c;margin-bottom:8px;">
                      6-Digit Session Verification Code
                    </div>
                    <div style="font-family:'Courier New',Consolas,monospace;font-size:34px;font-weight:900;letter-spacing:9px;color:#111216;line-height:1.2;">
                      ${safeCode}
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Primary CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px 0;">
                <tr>
                  <td align="center">
                    <a href="${safeResetUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#e63946;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;padding:14px 30px;border-radius:8px;">
                      Reset Password Now
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Time-limit & Security Notice -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px 0;">
                <tr>
                  <td style="background-color:#f8fafc;border-left:3px solid #111216;border-radius:6px;padding:12px 16px;font-size:13px;line-height:1.6;color:#475569;">
                    <strong>Validity Window:</strong> This 6-digit code and reset link expire in <strong>${params.expiresInMinutes} minutes</strong> (at <strong>${formattedExpiry}</strong>) and can only be used <strong>once</strong>.<br />
                    Once your password is changed, all active login sessions across every device will be signed out automatically.
                  </td>
                </tr>
              </table>

              <!-- Fallback URL -->
              <p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:#6b7280;">
                If the button above does not work, copy and paste this URL into your browser:
              </p>
              <p style="margin:0 0 18px 0;font-size:12px;line-height:1.5;word-break:break-all;">
                <a href="${safeResetUrl}" style="color:#e63946;text-decoration:underline;">${safeResetUrl}</a>
              </p>

              <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
                If you did not request a password reset, please ignore this email. Your current password remains secure.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 32px;text-align:center;font-size:12px;line-height:1.6;color:#64748b;">
              Automated security email from <strong>AkibaCore</strong> &bull; Support: <a href="mailto:${safeSystemEmail}" style="color:#e63946;text-decoration:none;font-weight:600;">${safeSystemEmail}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = [
      'AKIBACORE - PASSWORD RESET REQUEST',
      '',
      `Hello ${params.toName || 'AkibaCore Member'},`,
      `Your 6-digit verification code is: ${params.code}`,
      `Direct password reset link: ${params.resetUrl}`,
      '',
      `Note: This code and link expire in ${params.expiresInMinutes} minutes (at ${params.expiresAt.toISOString()}) and can only be used once.`,
      'After resetting your password, all existing login sessions will be signed out automatically.',
      `Support: ${systemEmail}`,
    ].join('\n');

    return { subject, html, text, logoUrl };
  }

  async sendPasswordResetEmail(params: PasswordResetEmailParams): Promise<EmailWebhookDispatchResult> {
    const webhookUrl = process.env.ADMIN_EMAIL_WEBHOOK_URL?.trim();
    const systemEmail = this.getSystemEmail();
    const { subject, html, text, logoUrl } = this.buildPasswordResetEmailTemplate(params);

    const payload = {
      event: 'auth.password_reset_requested',
      source: 'akibacore-backend',
      fromEmail: systemEmail,
      fromName: 'AkibaCore Security',
      toEmail: params.toEmail,
      toName: params.toName,
      subject,
      html,
      text,
      resetData: {
        sessionId: params.sessionId,
        code: params.code,
        resetUrl: params.resetUrl,
        expiresInMinutes: params.expiresInMinutes,
        expiresAt: params.expiresAt.toISOString(),
      },
      inlineLogo: this.cachedLogoBase64
        ? {
            cid: 'akibacore-logo',
            filename: 'email-logo.png',
            mimeType: 'image/png',
            url: logoUrl,
            contentBase64: this.cachedLogoBase64,
          }
        : {
            cid: 'akibacore-logo',
            filename: 'email-logo.png',
            mimeType: 'image/png',
            url: logoUrl,
          },
      timestamp: new Date().toISOString(),
    };

    if (!webhookUrl) {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException('Email delivery webhook is not configured');
      }
      this.logger.warn(
        `[DEV EMAIL FALLBACK] ADMIN_EMAIL_WEBHOOK_URL is empty -> To: ${params.toEmail} | Code: ${params.code} | Link: ${params.resetUrl}`,
      );
      return {
        delivered: true,
        mode: 'dev_fallback',
        subject,
        html,
        text,
      };
    }

    const timeoutMs = 15000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/plain',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        this.logger.error(`Email webhook returned HTTP ${response.status}`);
        throw new ServiceUnavailableException('Unable to send verification email right now. Please try again in a few minutes.');
      }

      this.logger.log(`Password reset email sent via webhook to ${params.toEmail} (session ${params.sessionId})`);

      return {
        delivered: true,
        mode: 'webhook',
        subject,
        html,
        text,
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }
      this.logger.error(`Email webhook dispatch failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new ServiceUnavailableException('Email delivery service is temporarily unavailable. Please try again later.');
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
