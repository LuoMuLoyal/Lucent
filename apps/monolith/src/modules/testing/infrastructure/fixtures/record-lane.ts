import { parseDateOnly, now } from '../../../../common/index.js';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Cache } from 'cache-manager';
import * as argon2 from 'argon2';

import { ARGON2_OPTIONS } from '../../../auth/index.js';
import { loginFailureCacheKey } from '../../../auth/index.js';
import {
  dateOnlyToDb,
  PrismaService,
  toJsonValue,
} from '../../../../prisma/index.js';
import { UserStatus, type User } from '../../../../common/contracts/prisma.js';
import type { LucentTransaction } from '../../../../common/events/transaction-scope.js';
import type {
  PrepareFullstackRecordLaneRequest,
  PrepareFullstackRecordLaneResult,
} from '../../application/ports/fixtures.js';
import {
  listDefaultBooleanUserSettings,
  userSettingsCacheKey,
} from '../../../settings/index.js';

const DEFAULT_RECORD_LANE_NICKNAME = 'E2E Record Lane';

@Injectable()
export class TestingService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly prisma: PrismaService,
  ) {}

  async prepareFullstackRecordLane(
    dto: PrepareFullstackRecordLaneRequest,
  ): Promise<PrepareFullstackRecordLaneResult> {
    const email = dto.email.trim().toLowerCase();
    const nickname = dto.nickname?.trim() || DEFAULT_RECORD_LANE_NICKNAME;
    const credentialPassword = await argon2.hash(dto.password, ARGON2_OPTIONS);

    const result = await this.prisma.db.transaction(async (tx) => {
      const existingUser = await tx.orm.public.User.where({
        email,
        deletedAt: null,
      })
        .select('id', 'nickname')
        .first();

      let user: Pick<User, 'id' | 'nickname'>;
      if (existingUser) {
        const updated = await tx.orm.public.User.where({
          id: existingUser.id,
        })
          .select('id', 'nickname')
          .updateFirst({
            nickname,
            status: UserStatus.active,
            emailVerifiedAt: now(),
          });
        if (updated == null) {
          throw new InternalServerErrorException(
            `User ${existingUser.id} disappeared during setup`,
          );
        }
        user = updated;
        const profile = await tx.orm.public.UserProfile.where({
          userId: user.id,
        })
          .select('userId')
          .first();
        if (profile == null) {
          await tx.orm.public.UserProfile.create({ userId: user.id });
        }
      } else {
        user = await tx.orm.public.User.select('id', 'nickname').create({
          email,
          nickname,
          status: UserStatus.active,
          emailVerifiedAt: now(),
        });
        await tx.orm.public.UserProfile.create({ userId: user.id });
      }

      await tx.orm.public.Account.upsert({
        conflictOn: ['providerId', 'accountId'],
        create: {
          id: randomUUID(),
          userId: user.id,
          providerId: 'credential',
          issuer: 'local:credential',
          accountId: user.id,
          password: credentialPassword,
        },
        update: {
          password: credentialPassword,
        },
      });

      const clearedRecordCount = await this.clearDailyRecordsForDate(
        tx,
        user.id,
        dto.date,
      );

      for (const setting of listDefaultBooleanUserSettings()) {
        await tx.orm.public.UserSetting.upsert({
          conflictOn: ['userId', 'key'],
          create: {
            userId: user.id,
            key: setting.key,
            value: toJsonValue(setting.value),
          },
          update: {
            value: toJsonValue(setting.value),
          },
        });
      }

      await tx.orm.public.UserSession.where({
        userId: user.id,
      }).deleteAndCount();

      return {
        createdUser: existingUser == null,
        user,
        clearedRecordCount,
      };
    });

    await this.cache.del(loginFailureCacheKey(email));
    await this.cache.del(userSettingsCacheKey(result.user.id));

    return {
      createdUser: result.createdUser,
      userId: result.user.id,
      email,
      nickname: result.user.nickname,
      date: dto.date,
      clearedRecordCount: result.clearedRecordCount,
    };
  }

  private async clearDailyRecordsForDate(
    tx: LucentTransaction,
    userId: string,
    date: string,
  ): Promise<number> {
    const targetDay = dateOnlyToDb(parseDateOnly(date));
    const recordIds = (
      await tx.orm.public.UserRecord.where({ userId })
        .where((record) => record.occurredAt.eq(targetDay))
        .select('id')
        .all()
    ).map((record) => record.id);

    if (recordIds.length === 0) {
      return 0;
    }

    await tx.orm.public.UserRecordAttachment.where({ userId })
      .where((attachment) => attachment.recordId.in(recordIds))
      .deleteAndCount();

    await tx.orm.public.UserRecord.where({ userId })
      .where((record) => record.id.in(recordIds))
      .deleteAndCount();

    return recordIds.length;
  }
}
