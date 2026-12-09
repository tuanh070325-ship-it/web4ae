import { createHash, createHmac, timingSafeEqual } from 'crypto';

export interface AuthTokenPayload {
  sub: number;
  username: string;
  email: string;
  role: string;
  sid?: string;
  ver?: number;
  exp: number;
}

function base64UrlEncode(value: string | Buffer) {
  return Buffer.from(value).toString('base64url');
}

function base64UrlDecode(value: string) {
  return Buffer.from(value, 'base64url').toString('utf8');
}

function getSecret() {
  const secret = process.env.JWT_SECRET || 'dev-secret-change-me';
  if (process.env.NODE_ENV === 'production' && secret === 'dev-secret-change-me') {
    throw new Error('JWT_SECRET must be set in production');
  }
  return secret;
}

function sign(value: string) {
  return createHmac('sha256', getSecret()).update(value).digest('base64url');
}

export function getAuthTokenTtlSeconds(): number {
  const configured = Number(process.env.AUTH_TOKEN_TTL_SECONDS || 60 * 60 * 24 * 7);
  return Number.isSafeInteger(configured) && configured >= 60 ? configured : 60 * 60 * 24 * 7;
}

export function hashClientIp(rawIp?: string | null): string | null {
  const trimmed = rawIp?.trim();
  if (!trimmed) {
    return null;
  }
  const salt = process.env.ANALYTICS_IP_SALT || getSecret();
  return createHash('sha256').update(`${salt}:${trimmed}`).digest('hex');
}

export function createAuthToken(payload: Omit<AuthTokenPayload, 'exp'>) {
  const expiresInSeconds = getAuthTokenTtlSeconds();
  const fullPayload: AuthTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  const [encodedPayload, signature] = token.split('.');
  if (!encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = sign(encodedPayload);
  const provided = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as AuthTokenPayload;
    if (!payload.sub || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
