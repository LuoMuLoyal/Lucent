import { Injectable } from '@nestjs/common';
import type { AdminRole } from '../../../../common/contracts/prisma.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  ADMIN_ROLE_PERMISSIONS,
  hasAdminPermission,
  type AdminPermission,
} from '../../constants/permissions.js';

@Injectable()
export class AdminAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async getRole(userId: string): Promise<AdminRole | null> {
    const admin = await this.prisma.orm.AdminUser.where({ userId })
      .select('role')
      .first();
    return admin?.role ?? null;
  }

  /**
   * @returns the admin identity, or `null` when the user holds no admin grant.
   *   An admin whose account has no email is treated as "no usable identity"
   *   (`null`) rather than surfacing a `null` email into the console: the
   *   grant itself is already rejected at write time, so reaching this state
   *   means data was written out of band.
   */
  async getIdentity(userId: string) {
    const admin = await this.prisma.orm.AdminUser.where({ userId })
      .select('role')
      .include('user', (user) =>
        user.select('id', 'email', 'nickname', 'avatar'),
      )
      .first();
    if (admin === null || admin.user == null || admin.user.email === null) {
      return null;
    }

    return {
      ...admin.user,
      email: admin.user.email,
      role: admin.role,
      permissions: [...ADMIN_ROLE_PERMISSIONS[admin.role]],
    };
  }

  can(role: AdminRole, permission: AdminPermission): boolean {
    return hasAdminPermission(role, permission);
  }
}
