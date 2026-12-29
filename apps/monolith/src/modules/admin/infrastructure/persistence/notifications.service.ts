import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService, toJsonValueOrNull } from '../../../../prisma/index.js';
import type {
  AdminNotificationBatch,
  AdminPushDelivery,
  User,
} from '../../../../common/contracts/prisma.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import {
  NotificationsService,
  PushDeliveryService,
} from '../../../notifications/index.js';
import type {
  AdminPushDeliveryDto,
  AdminPushDeliveryListQueryDto,
  AdminPushDeliveryListResponseDto,
  AdminPushRetryResponseDto,
  AdminNotificationSendDto,
  AdminNotificationSendResponseDto,
  AdminNotificationSendResultDto,
} from '../../adapters/http/dto/admin-notifications.js';

/**
 * Admin-initiated in-app notification (+ optional JPush) broadcast.
 *
 * Every write goes through the notifications owner (`NotificationsService`
 * for in-app rows, `PushDeliveryService` for push) so scope rules, push
 * unconfigured detection and best-effort semantics stay in one place. Each
 * recipient is processed independently: one failed write does not abort the
 * rest of the batch, and the per-recipient outcome is returned to the caller.
 */
@Injectable()
export class AdminNotificationsService {
  private readonly logger = new Logger(AdminNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly pushDelivery: PushDeliveryService,
    private readonly auditLog: AuditLogService,
  ) {}

  async send(
    actorUserId: string,
    dto: AdminNotificationSendDto,
  ): Promise<AdminNotificationSendResponseDto> {
    const users = await this.prisma.orm.User.where({ deletedAt: null })
      .where((user) => user.id.in(dto.userIds))
      .select('id')
      .all();
    if (users.length !== dto.userIds.length) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'One or more recipients were not found',
      });
    }

    const batch = await this.prisma.orm.AdminNotificationBatch.select(
      'id',
    ).create({
      actorUserId,
      title: dto.title,
      content: dto.content,
      action: dto.action ?? null,
      actionPayload: toJsonValueOrNull(dto.actionPayload ?? null),
      recipientCount: dto.userIds.length,
    });

    const results: AdminNotificationSendResultDto[] = [];
    for (const userId of dto.userIds) {
      const result: AdminNotificationSendResultDto = {
        userId,
        notificationId: null,
        inApp: 'failed',
        push: 'skipped',
        error: null,
      };
      try {
        const item = await unwrapResult(
          this.notifications.create(userId, {
            type: 'system_announcement',
            title: dto.title,
            content: dto.content,
            action: dto.action ?? null,
            actionPayload: dto.actionPayload ?? null,
          }),
        );
        result.notificationId = item.id;
        result.inApp = 'created';
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Admin notification to user ${userId} failed: ${result.error}`,
        );
      }

      if (dto.push) {
        const push = await this.pushDelivery.sendToUser(userId, {
          title: dto.title,
          body: dto.content,
          data: {
            action: 'system_announcement',
            ...(dto.action == null ? {} : { target: dto.action }),
          },
        });
        if (push.sent) {
          result.push = 'sent';
        } else if (push.errorCode === 'push_not_configured') {
          result.push = 'not_configured';
        } else {
          result.push = 'failed';
          result.error ??= push.errorMessage ?? 'Push delivery failed';
        }
      }
      await this.prisma.orm.AdminPushDelivery.create({
        batchId: batch.id,
        userId,
        notificationId: result.notificationId,
        status: dto.push
          ? result.push === 'sent'
            ? 'sent'
            : result.push === 'not_configured'
              ? 'not_configured'
              : 'failed'
          : 'skipped',
        errorMessage: result.error,
      });
      results.push(result);
    }

    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.notifications.send',
        resourceType: 'notification',
        metadata: {
          batchId: batch.id,
          recipientCount: dto.userIds.length,
          push: dto.push,
          created: results.filter((item) => item.inApp === 'created').length,
          pushSent: results.filter((item) => item.push === 'sent').length,
        },
      }),
    );

    return { sentAt: new Date().toISOString(), results };
  }

  async listDeliveries(
    query: AdminPushDeliveryListQueryDto,
  ): Promise<AdminPushDeliveryListResponseDto> {
    let deliveries = this.prisma.orm.AdminPushDelivery;
    if (query.status !== undefined) {
      deliveries = deliveries.where({ status: query.status });
    }
    if (query.batchId !== undefined) {
      deliveries = deliveries.where({ batchId: query.batchId });
    }
    if (query.userId !== undefined) {
      deliveries = deliveries.where({ userId: query.userId });
    }
    const [rows, counted] = await Promise.all([
      deliveries
        .include('user', (user) => user.select('email'))
        .include('batch', (batch) => batch.select('title'))
        .orderBy((row) => row.lastAttemptAt.desc())
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      deliveries.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return {
      items: rows.map((row) => this.toDeliveryDto(row)),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  /**
   * Retries a failed push delivery. Only `failed` deliveries can be retried —
   * `not_configured` stays non-retryable so a missing JPush credential never
   * becomes an infinite retry loop, and a `sent` delivery is not resent.
   * The in-app notification is never recreated.
   */
  async retryDelivery(
    actorUserId: string,
    id: string,
  ): Promise<AdminPushRetryResponseDto> {
    const delivery = await this.prisma.orm.AdminPushDelivery.where({ id })
      .include('batch')
      .first();
    if (delivery == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Push delivery not found',
      });
    }
    if (delivery.status !== 'failed') {
      throw new BadRequestException({
        code: 'INVALID_STATE',
        message: 'Only failed push deliveries can be retried',
      });
    }
    const batch = delivery.batch;
    const push = await this.pushDelivery.sendToUser(delivery.userId, {
      title: batch.title,
      body: batch.content,
      data: {
        action: 'system_announcement',
        ...(batch.action == null ? {} : { target: batch.action }),
      },
    });
    const status = push.sent
      ? 'sent'
      : push.errorCode === 'push_not_configured'
        ? 'not_configured'
        : 'failed';
    const updated = await this.prisma.orm.AdminPushDelivery.where({
      id,
    }).updateFirst((row, { fns }) => ({
      status,
      attempts: fns.raw`${row.attempts} + 1`.returns('pg/int4@1'),
      lastAttemptAt: new Date(),
      errorMessage: push.sent ? null : (push.errorMessage ?? 'Push delivery failed'),
    }));
    if (updated == null) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Push delivery not found',
      });
    }
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.notifications.push.retry',
        resourceType: 'admin_push_delivery',
        resourceId: id,
        metadata: {
          batchId: delivery.batchId,
          targetUserId: delivery.userId,
          status,
          attempts: updated.attempts,
        },
      }),
    );
    return {
      id: updated.id,
      status,
      attempts: updated.attempts,
      errorMessage: updated.errorMessage,
    };
  }

  private toDeliveryDto(
    row: AdminPushDelivery & {
      user: Pick<User, 'email'> | null;
      batch: Pick<AdminNotificationBatch, 'title'> | null;
    },
  ): AdminPushDeliveryDto {
    return {
      id: row.id,
      batchId: row.batchId,
      userId: row.userId,
      userEmail: row.user?.email ?? null,
      title: row.batch?.title ?? '',
      notificationId: row.notificationId,
      status: row.status as AdminPushDeliveryDto['status'],
      errorMessage: row.errorMessage,
      attempts: row.attempts,
      lastAttemptAt: row.lastAttemptAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
