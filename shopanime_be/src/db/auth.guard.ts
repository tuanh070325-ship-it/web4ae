import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable, UnauthorizedException, ForbiddenException, createParamDecorator, Inject } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import type { DatabaseExecutor } from './db.service.js';
import { DbService } from './db.service.js';
import type { AuthTokenPayload } from '../auth/token.js';
import { verifyAuthToken } from '../auth/token.js';

export interface RequestUser {
  id: number;
  username: string;
  email: string;
  role: string;
  sessionId?: string;
}

interface RequestUserRow extends RowDataPacket {
  id: number;
  username: string;
  email: string;
  role: string;
  status: string;
  session_version: number;
  session_id?: string;
}

export async function resolveVerifiedTokenUser(
  db: DatabaseExecutor,
  tokenPayload: AuthTokenPayload,
): Promise<RequestUser | null> {
  if (tokenPayload.sid) {
    const expectedVersion = Number(tokenPayload.ver ?? 1);
    const row = await db.one<RequestUserRow>(
      `
        SELECT u.id, u.username, u.email, u.role, u.status, u.session_version, s.session_id
        FROM user_sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.session_id = ?
          AND s.user_id = ?
          AND s.expires_at > NOW()
          AND u.status = 'ACTIVE'
          AND u.session_version = ?
        LIMIT 1
      `,
      [tokenPayload.sid, tokenPayload.sub, expectedVersion],
    );
    if (!row) {
      return null;
    }
    return {
      id: Number(row.id),
      username: row.username,
      email: row.email,
      role: row.role,
      sessionId: row.session_id,
    };
  }

  // Legacy pre-migration token (no sid): only valid while session_version remains 1 (never reset)
  const legacyUser = await db.one<RequestUserRow>(
    `
      SELECT id, username, email, role, status, COALESCE(session_version, 1) AS session_version
      FROM users
      WHERE id = ? AND status = 'ACTIVE' AND COALESCE(session_version, 1) = 1
      LIMIT 1
    `,
    [tokenPayload.sub],
  );
  if (!legacyUser) {
    return null;
  }
  return {
    id: Number(legacyUser.id),
    username: legacyUser.username,
    email: legacyUser.email,
    role: legacyUser.role,
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(DbService) private readonly dbService: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authorization = request.headers['authorization'];
    const hasBearer = typeof authorization === 'string' && authorization.startsWith('Bearer ');
    const token = hasBearer ? authorization.slice(7) : null;
    const allowDevUserHeader = process.env.NODE_ENV !== 'production';

    if (token) {
      const tokenPayload = verifyAuthToken(token);
      if (!tokenPayload) {
        throw new UnauthorizedException('Unauthorized: Invalid or expired token');
      }
      try {
        const user = await resolveVerifiedTokenUser(this.dbService, tokenPayload);
        if (!user) {
          throw new UnauthorizedException('Unauthorized: Session expired or revoked');
        }
        request.user = user;
        return true;
      } catch (err) {
        if (err instanceof UnauthorizedException) {
          throw err;
        }
        throw new UnauthorizedException('Unauthorized: Verification failed');
      }
    }

    if (authorization !== undefined) {
      throw new UnauthorizedException('Unauthorized: Invalid authorization header');
    }

    const devUserId = allowDevUserHeader ? request.headers['x-user-id'] : null;
    if (!devUserId) {
      throw new UnauthorizedException('Unauthorized: No user ID provided');
    }

    try {
      const user = await this.dbService.one<RequestUserRow>(
        "SELECT id, username, email, role, status, 1 AS session_version FROM users WHERE id = ? AND status = 'ACTIVE'",
        [devUserId],
      );
      if (!user) {
        throw new UnauthorizedException('Unauthorized: Invalid user');
      }
      request.user = {
        id: Number(user.id),
        username: user.username,
        email: user.email,
        role: user.role,
      };
      return true;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Unauthorized: Verification failed');
    }
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(@Inject(DbService) private readonly dbService: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authorization = request.headers['authorization'];
    if (authorization === undefined) {
      return true;
    }

    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException('Invalid authorization header');
    }

    const tokenPayload = verifyAuthToken(authorization.slice(7));
    if (!tokenPayload) {
      throw new UnauthorizedException('Unauthorized: Invalid user token');
    }

    const user = await resolveVerifiedTokenUser(this.dbService, tokenPayload);
    if (!user) {
      throw new UnauthorizedException('Unauthorized: Session expired or revoked');
    }

    request.user = user;
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException('Unauthorized: Please authenticate first');
    }

    if (user.role !== 'ADMIN') {
      throw new ForbiddenException('Forbidden: Admin access required');
    }

    return true;
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
