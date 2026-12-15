import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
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
    const users = await this.prisma.user.findMany({
      where: { id: { in: dto.userIds }, deletedAt: null },
      select: { id: true },
    });
    if (users.length !== dto.userIds.length) {
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'One or more recipients were not found',
      });
    }

    const batch = await this.prisma.adminNotificationBatch.create({
      data: {
        actorUserId: actorUserId,
        title: dto.title,
        content: dto.content,
        action: dto.action ?? null,
        actionPayload: (dto.actionPayload ?? null) as never,
        recipientCount: dto.userIds.length,
      },
      select: { id: true },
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
        } else if (push.errorMessage === 'push_not_configured') {
          result.push = 'not_configured';
        } else {
          result.push = 'failed';
          result.error ??= push.errorMessage ?? 'Push delivery failed';
        }
      }
      await this.prisma.adminPushDelivery.create({
        data: {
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
        },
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
    const where = {
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.batchId === undefined ? {} : { batchId: query.batchId }),
      ...(query.userId === undefined ? {} : { userId: query.userId }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.adminPushDelivery.findMany({
        where,
        orderBy: { lastAttemptAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          user: { select: { email: true } },
          batch: { select: { title: true } },
        },
      }),
      this.prisma.adminPushDelivery.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.toDeliveryDto(row)),
      total,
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
    const delivery = await this.prisma.adminPushDelivery.findUnique({
      where: { id },
      include: { batch: true },
    });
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
    const push = await this.pushDelivery.sendToUser(delivery.userId, {
      title: delivery.batch.title,
      body: delivery.batch.content,
      data: {
        action: 'system_announcement',
        ...(delivery.batch.action == null
          ? {}
          : { target: delivery.batch.action }),
      },
    });
    const status = push.sent
      ? 'sent'
      : push.errorMessage === 'push_not_configured'
        ? 'not_configured'
        : 'failed';
    const updated = await this.prisma.adminPushDelivery.update({
      where: { id },
      data: {
        status,
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
        errorMessage: push.sent
          ? null
          : (push.errorMessage ?? 'Push delivery failed'),
      },
    });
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

  private toDeliveryDto(row: {
    id: string;
    batchId: string;
    userId: string;
    notificationId: string | null;
    status: string;
    errorMessage: string | null;
    attempts: number;
    lastAttemptAt: Date;
    createdAt: Date;
    user: { email: string | null } | null;
    batch: { title: string };
  }): AdminPushDeliveryDto {
    return {
      id: row.id,
      batchId: row.batchId,
      userId: row.userId,
      userEmail: row.user?.email ?? null,
      title: row.batch.title,
      notificationId: row.notificationId,
      status: row.status as AdminPushDeliveryDto['status'],
      errorMessage: row.errorMessage,
      attempts: row.attempts,
      lastAttemptAt: row.lastAttemptAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
