import { BadRequestException, ConflictException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import type { RowDataPacket } from 'mysql2/promise';
import { DbService } from '../db/db.service.js';
import { hashPassword } from '../auth/password.js';

export interface UserInput {
  username?: unknown;
  email?: unknown;
  password?: unknown;
  full_name?: unknown;
  phone?: unknown;
  avatar_url?: unknown;
  status?: unknown;
  role?: unknown;
}

export interface AddressInput {
  receiver_name?: unknown;
  receiver_phone?: unknown;
  address_line?: unknown;
  ward?: unknown;
  district?: unknown;
  city?: unknown;
  country?: unknown;
  postal_code?: unknown;
  address_type?: unknown;
  is_default?: unknown;
}

function nullableString(value: unknown) {
  if (value === null || value === undefined) {return null;}
  if (typeof value !== 'string') {return null;}
  const trimmed = value.trim();
  return trimmed || null;
}

function optionalString(value: unknown) {
  if (value === undefined) {return undefined;}
  return nullableString(value);
}

function userStatus(value: unknown) {
  const status = nullableString(value)?.toUpperCase() || 'ACTIVE';
  if (!['ACTIVE', 'INACTIVE', 'LOCKED'].includes(status)) {
    throw new BadRequestException('Invalid user status');
  }
  return status;
}

function userRole(value: unknown) {
  const role = nullableString(value)?.toUpperCase() || 'CUSTOMER';
  if (!['ADMIN', 'CUSTOMER'].includes(role)) {
    throw new BadRequestException('Invalid user role');
  }
  return role;
}

function isMysqlError(error: unknown, code: string, errno?: number): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const dbError = error as { code?: unknown; errno?: unknown };
  return dbError.code === code || (errno !== undefined && dbError.errno === errno);
}

@Injectable()
export class UsersService {
  constructor(@Inject(DbService) private readonly db: DbService) {}

  getAllUsers() {
    return this.db.query('SELECT id, username, email, full_name, avatar_url, phone, status, role, created_at FROM users');
  }

  async createUser(body: UserInput) {
    const username = nullableString(body.username);
    const email = nullableString(body.email)?.toLowerCase();
    if (!username || !email) {
      throw new BadRequestException('Username and email are required');
    }
    const password = nullableString(body.password) || 'password123';
    if (password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }
    const existing = await this.db.one<RowDataPacket & { id: number }>(
      'SELECT id FROM users WHERE username = ? OR email = ?',
      [username, email],
    );
    if (existing) {
      throw new ConflictException('Username or email already exists');
    }
    try {
      const result = await this.db.execute(
        `
          INSERT INTO users (username, email, password_hash, full_name, phone, avatar_url, status, role)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          username,
          email,
          await hashPassword(password),
          nullableString(body.full_name) || username,
          nullableString(body.phone),
          nullableString(body.avatar_url),
          userStatus(body.status),
          userRole(body.role),
        ],
      );
      return result.insertId;
    } catch (error) {
      if (isMysqlError(error, 'ER_DUP_ENTRY', 1062)) {
        throw new ConflictException('Username or email already exists');
      }
      throw error;
    }
  }

  async getUser(id: string) {
    const user = await this.db.one('SELECT id, username, email, full_name, avatar_url, phone, status, role, created_at FROM users WHERE id = ?', [id]);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateUser(id: string, body: UserInput, actingUserId?: number) {
    const targetId = Number(id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      throw new BadRequestException('Invalid user ID');
    }
    const username = optionalString(body.username);
    const email = optionalString(body.email)?.toLowerCase();
    const password = optionalString(body.password);
    const hasFullName = body.full_name !== undefined;
    const fullName = hasFullName ? nullableString(body.full_name) : undefined;
    const hasPhone = body.phone !== undefined;
    const phone = hasPhone ? nullableString(body.phone) : undefined;
    const hasAvatarUrl = body.avatar_url !== undefined;
    const avatarUrl = hasAvatarUrl ? nullableString(body.avatar_url) : undefined;
    const status = body.status === undefined ? undefined : userStatus(body.status);
    const role = body.role === undefined ? undefined : userRole(body.role);

    if (body.username !== undefined && !username) {
      throw new BadRequestException('Username cannot be empty');
    }
    if (body.email !== undefined && !email) {
      throw new BadRequestException('Email cannot be empty');
    }
    if (password !== undefined && password !== null && password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }
    if (actingUserId !== undefined && actingUserId === targetId) {
      if (role !== undefined && role !== 'ADMIN') {
        throw new BadRequestException('Cannot remove your own admin role');
      }
      if (status !== undefined && status !== 'ACTIVE') {
        throw new BadRequestException('Cannot deactivate or lock your own account');
      }
    }

    if (username || email) {
      const existing = await this.db.one<RowDataPacket & { id: number }>(
        'SELECT id FROM users WHERE (username = ? OR email = ?) AND id <> ?',
        [username || '', email || '', targetId],
      );
      if (existing) {
        throw new ConflictException('Username or email already exists');
      }
    }

    const passwordHash = password ? await hashPassword(password) : undefined;
    const shouldRevokeSessions = Boolean(passwordHash) || (status !== undefined && status !== 'ACTIVE');
    let result;
    try {
      result = await this.db.execute(
        `
          UPDATE users
          SET username = COALESCE(?, username),
              email = COALESCE(?, email),
              password_hash = COALESCE(?, password_hash),
              full_name = CASE WHEN ? = 1 THEN ? ELSE full_name END,
              phone = CASE WHEN ? = 1 THEN ? ELSE phone END,
              avatar_url = CASE WHEN ? = 1 THEN ? ELSE avatar_url END,
              status = COALESCE(?, status),
              role = COALESCE(?, role),
              session_version = session_version + ?
          WHERE id = ?
        `,
        [
          username ?? null,
          email ?? null,
          passwordHash ?? null,
          hasFullName ? 1 : 0,
          fullName ?? null,
          hasPhone ? 1 : 0,
          phone ?? null,
          hasAvatarUrl ? 1 : 0,
          avatarUrl ?? null,
          status ?? null,
          role ?? null,
          shouldRevokeSessions ? 1 : 0,
          targetId,
        ],
      );
    } catch (error) {
      if (isMysqlError(error, 'ER_DUP_ENTRY', 1062)) {
        throw new ConflictException('Username or email already exists');
      }
      throw error;
    }

    if (result.affectedRows === 0) {
      throw new NotFoundException('User not found');
    }

    if (shouldRevokeSessions) {
      await this.db.execute('DELETE FROM user_sessions WHERE user_id = ?', [targetId]);
    }
  }

  async deleteUser(id: string, actingUserId?: number) {
    const targetId = Number(id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      throw new BadRequestException('Invalid user ID');
    }
    if (actingUserId !== undefined && actingUserId === targetId) {
      throw new BadRequestException('Cannot delete your own account');
    }

    const existingUser = await this.db.one<RowDataPacket & { id: number; wallet_balance_vnd?: number | string }>(
      'SELECT id, wallet_balance_vnd FROM users WHERE id = ?',
      [targetId],
    );
    if (!existingUser) {
      throw new NotFoundException('User not found');
    }

    if (Number(existingUser.wallet_balance_vnd || 0) > 0) {
      throw new ConflictException(
        'Cannot delete user with a positive wallet balance. Set their status to INACTIVE or LOCKED instead.',
      );
    }

    const orderRef = await this.db.one<RowDataPacket & { total: number }>(
      'SELECT COUNT(*) AS total FROM orders WHERE user_id = ?',
      [targetId],
    );
    if (Number(orderRef?.total || 0) > 0) {
      throw new ConflictException(
        'Cannot delete user with existing orders. Set their status to INACTIVE or LOCKED instead.',
      );
    }

    const depositRef = await this.db.one<RowDataPacket & { total: number }>(
      "SELECT COUNT(*) AS total FROM wallet_deposits WHERE user_id = ? AND status = 'COMPLETED'",
      [targetId],
    );
    if (Number(depositRef?.total || 0) > 0) {
      throw new ConflictException(
        'Cannot delete user with completed wallet deposit history. Set their status to INACTIVE or LOCKED instead.',
      );
    }

    try {
      const result = await this.db.execute('DELETE FROM users WHERE id = ?', [targetId]);
      if (result.affectedRows === 0) {
        throw new NotFoundException('User not found');
      }
    } catch (error) {
      if (isMysqlError(error, 'ER_ROW_IS_REFERENCED_2', 1451)) {
        throw new ConflictException(
          'Cannot delete user because related orders or audit records exist. Set their status to INACTIVE or LOCKED instead.',
        );
      }
      throw error;
    }
  }

  getAddresses(id: string) {
    return this.db.query('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', [id]);
  }

  async createAddress(id: string, body: AddressInput) {
    if (body.is_default) {
      await this.db.execute('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?', [id]);
    }

    const result = await this.db.execute(
      `
        INSERT INTO user_addresses (
          user_id, receiver_name, receiver_phone, address_line, ward, district,
          city, country, postal_code, address_type, is_default
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        id,
        nullableString(body.receiver_name),
        nullableString(body.receiver_phone),
        nullableString(body.address_line),
        nullableString(body.ward),
        nullableString(body.district),
        nullableString(body.city),
        nullableString(body.country) || 'Vietnam',
        nullableString(body.postal_code),
        nullableString(body.address_type) || 'HOME',
        body.is_default ? 1 : 0,
      ],
    );

    return result.insertId;
  }

  async updateAddress(userId: string, addressId: string, body: AddressInput) {
    if (body.is_default) {
      await this.db.execute('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?', [userId]);
    }

    const result = await this.db.execute(
      `
        UPDATE user_addresses
        SET receiver_name = COALESCE(?, receiver_name),
            receiver_phone = COALESCE(?, receiver_phone),
            address_line = COALESCE(?, address_line),
            ward = COALESCE(?, ward),
            district = COALESCE(?, district),
            city = COALESCE(?, city),
            country = COALESCE(?, country),
            postal_code = COALESCE(?, postal_code),
            address_type = COALESCE(?, address_type),
            is_default = COALESCE(?, is_default)
        WHERE id = ? AND user_id = ?
      `,
      [
        optionalString(body.receiver_name) ?? null,
        optionalString(body.receiver_phone) ?? null,
        optionalString(body.address_line) ?? null,
        optionalString(body.ward) ?? null,
        optionalString(body.district) ?? null,
        optionalString(body.city) ?? null,
        optionalString(body.country) ?? null,
        optionalString(body.postal_code) ?? null,
        optionalString(body.address_type) ?? null,
        body.is_default === undefined ? null : body.is_default ? 1 : 0,
        addressId,
        userId,
      ],
    );

    if (result.affectedRows === 0) {
      throw new NotFoundException('Address not found');
    }
  }

  async deleteAddress(userId: string, addressId: string) {
    const result = await this.db.execute('DELETE FROM user_addresses WHERE id = ? AND user_id = ?', [addressId, userId]);
    if (result.affectedRows === 0) {
      throw new NotFoundException('Address not found');
    }
  }
}
