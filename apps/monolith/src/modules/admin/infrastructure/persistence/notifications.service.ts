import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import {
  NotificationsService,
  PushDeliveryService,
} from '../../../notifications/index.js';
import type {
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
      results.push(result);
    }

    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.notifications.send',
        resourceType: 'notification',
        metadata: {
          recipientCount: dto.userIds.length,
          push: dto.push,
          created: results.filter((item) => item.inApp === 'created').length,
          pushSent: results.filter((item) => item.push === 'sent').length,
        },
      }),
    );

    return { sentAt: new Date().toISOString(), results };
  }
}
