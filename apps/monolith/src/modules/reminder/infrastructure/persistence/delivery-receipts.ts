import { ReminderDeliveries } from '../../application/ports/delivery-services.js';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { PrismaService } from '../../../../prisma/index.js';
import type { UserReminderDelivery } from '../../../../common/contracts/prisma.js';
import { GraphqlEvents, now } from '../../../../common/index.js';
import {
  createDomainFailure,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import { fromPrismaResult } from '../../../../common/index.js';
import {
  DELIVERY_CHANNEL_LOCAL,
  DELIVERY_STATUS_DELIVERED,
  LOCAL_CAPABILITY_CACHE_TTL_MS,
  localCapabilityCacheKey,
  type LocalCapabilityState,
} from '../../domain/reminder/delivery.js';
import type { ReminderDeliveryReceiptDto } from '../../application/ports/delivery-receipt.js';
import type { ReminderDeliveryItemDto } from '../../application/ports/delivery-resource.js';
import { RemindersMapper } from '../../application/read_models/mapper.js';
import { RemindersOwnership } from '../../application/use_cases/ownership.js';
import { wallClockToScheduledFor } from '../../domain/reminder/delivery-moment.js';

const DELIVERY_ITEM_SELECT = [
  'id',
  'reminderId',
  'deviceId',
  'channel',
  'status',
  'scheduledFor',
  'deliveredAt',
  'errorMessage',
  'createdAt',
] as const;

type DeliveryItemRow = Pick<
  UserReminderDelivery,
  (typeof DELIVERY_ITEM_SELECT)[number]
>;

/**
 * 投递写入接口：本地通知回执（幂等落 local 审计行）与本地调度能力上报。
 *
 * - `recordLocalReceipt`：客户端在本地通知实际展示后回写；墙钟时间按用户
 *   profile 时区换算为 UTC 截断分钟，先 findFirst 快速路径，再
 *   `createMany({ skipDuplicates: true })` 由唯一约束原子兜底（ADR-0013）。
 * - `reportLocalCapability`：把客户端本地调度能力写入 14 天 TTL 缓存，
 *   scheduler 据此门控 JPush 后台回退。
 */
@Injectable()
export class DeliveryReceiptsService extends ReminderDeliveries {
  private readonly logger = new Logger(DeliveryReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ownershipService: RemindersOwnership,
    private readonly mapperService: RemindersMapper,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    @Optional() private readonly graphqlEvents?: GraphqlEvents,
  ) {
    super();
  }

  /**
   * 记录一条本地通知回执。归属校验失败（非本人提醒）返回
   * `RESOURCE_NOT_FOUND` / `FORBIDDEN`。同一 local 事件重复上报直接返回
   * 现有行，不重复写入（幂等成功）。
   */
  override recordLocalReceipt(
    userId: string,
    dto: ReminderDeliveryReceiptDto,
  ): ResultAsync<ReminderDeliveryItemDto, DomainFailure> {
    return this.ownershipService
      .ensureOwnedByUser(userId, dto.reminderId)
      .andThen(() =>
        fromPromise(this.readProfileTimezone(userId), (error) => {
          throw error;
        }),
      )
      .andThen((timezone) => {
        const scheduledFor = wallClockToScheduledFor(
          dto.scheduledDate,
          dto.scheduledTime,
          timezone,
        );

        return fromPromise(
          this.findLocalDelivery(userId, dto.reminderId, scheduledFor),
          (error) => {
            throw error;
          },
        ).andThen((existing) => {
          if (existing != null) {
            return okAsync(this.publishReceipt(userId, this.toItem(existing)));
          }

          return fromPrismaResult(
            this.prisma.orm.UserReminderDelivery.createAndCount(
              [
                {
                  userId,
                  reminderId: dto.reminderId,
                  channel: DELIVERY_CHANNEL_LOCAL,
                  status: DELIVERY_STATUS_DELIVERED,
                  scheduledFor,
                  deliveredAt: now(),
                },
              ],
              {
                onConflict: 'skip',
                conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
              },
            ),
          )
            .andThen(() =>
              fromPromise(
                this.findLocalDelivery(userId, dto.reminderId, scheduledFor),
                (error) => {
                  throw error;
                },
              ),
            )
            .andThen((created) => {
              // createMany 成功（或与并发请求去重后）该行必然存在；兜底读取
              // 防御。行缺失属于程序不变式破坏，直接抛出（500），不伪装成
              // 客户端可恢复的业务失败。
              if (created == null) {
                throw new DomainFailureException(
                  createDomainFailure({
                    kind: 'internal',
                    code: 'INTERNAL_ERROR',
                    cause: `delivery_receipt_missing userId=${userId} reminderId=${dto.reminderId}`,
                  }),
                );
              }
              return okAsync(this.publishReceipt(userId, this.toItem(created)));
            });
        });
      });
  }

  /** 上报并持久化本地调度能力（TTL 14 天）。 */
  override reportLocalCapability(
    userId: string,
    state: LocalCapabilityState,
  ): ResultAsync<{ state: LocalCapabilityState }, DomainFailure> {
    const key = localCapabilityCacheKey(userId);
    return fromPromise(
      this.cache.set(key, state, LOCAL_CAPABILITY_CACHE_TTL_MS),
      (error) => {
        this.logger.warn(
          `Reminder delivery capability cache set failed (key=${key}): ${String(error)}`,
        );
        throw error;
      },
    ).map(() => ({ state }));
  }

  private async readProfileTimezone(userId: string): Promise<string | null> {
    const profile = await this.prisma.orm.UserProfile.where({ userId })
      .select('timezone')
      .first();
    return profile?.timezone ?? null;
  }

  private findLocalDelivery(
    userId: string,
    reminderId: string,
    scheduledFor: Date,
  ): Promise<DeliveryItemRow | null> {
    return this.prisma.orm.UserReminderDelivery.where({
      userId,
      reminderId,
      scheduledFor,
      channel: DELIVERY_CHANNEL_LOCAL,
    })
      .select(...DELIVERY_ITEM_SELECT)
      .first();
  }

  private publishReceipt(
    userId: string,
    item: ReminderDeliveryItemDto,
  ): ReminderDeliveryItemDto {
    this.graphqlEvents?.publishReminderDeliveryUpdated(userId, item);
    return item;
  }

  private toItem(row: DeliveryItemRow): ReminderDeliveryItemDto {
    return this.mapperService.toDeliveryItem(row);
  }
}
