import { Injectable } from '@nestjs/common';

import { PrismaService, toJsonValueOrNull } from '../../../../prisma/index.js';
import {
  UserNotificationType,
  type UserNotification,
} from '../../../../common/contracts/prisma.js';
import { now } from '../../../../common/index.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { matchesScope } from '../../domain/notification/notification.js';
import type {
  NewNotification,
  NotificationRow,
  NotificationScope,
} from '../../domain/notification/notification.js';
import { Notifications } from '../../application/ports/notifications.js';

/** 读侧固定选取的列。 */
const ROW_SELECT = [
  'id',
  'type',
  'title',
  'content',
  'action',
  'actionPayload',
  'isRead',
  'readAt',
  'createdAt',
] as const;

/**
 * `Notifications` 端口的 Prisma 实现。
 *
 * ## `createOrReplaceScoped` 的两条路径
 *
 * 1. **有 `scopeKey`** → 走唯一约束 `(userId, type, scopeKey)` 的 upsert。
 *    由数据库保证唯一性，一次往返。
 * 2. **无 `scopeKey`** → 取该用户同 type 的最近 50 条，用
 *    `matchesScope`（`domain/` 里的纯函数）挑出同作用域的，删掉再插。
 *
 * 第二条路径是**历史包袱**：老调用方只填 `actionPayload` 里的
 * `{source,date}`，没有 `scopeKey` 列。两条路径必须都保留，否则老调用方的
 * 重复通知会重新出现。
 */
@Injectable()
export class PrismaNotifications extends Notifications {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(
    userId: string,
    input: NewNotification,
  ): Promise<NotificationRow> {
    try {
      const row = await this.prisma.orm.UserNotification.select(
        ...ROW_SELECT,
      ).create(this.toCreateInput(userId, input));
      return toNotificationRow(row);
    } catch (error) {
      throw infraFailure(error, 'Failed to create notification');
    }
  }

  async createOrReplaceScoped(
    userId: string,
    input: NewNotification,
    scope: NotificationScope,
  ): Promise<NotificationRow> {
    try {
      return await this.prisma.db.transaction(async (tx) => {
        if (scope.scopeKey != null) {
          const row = await tx.orm.public.UserNotification.select(
            ...ROW_SELECT,
          ).upsert({
            conflictOn: ['userId', 'type', 'scopeKey'],
            update: this.toUpdateInput(input),
            create: {
              ...this.toCreateInput(userId, input),
              scopeKey: scope.scopeKey,
            },
          });
          return toNotificationRow(row);
        }

        const existing = await tx.orm.public.UserNotification.where({
          userId,
          type: toNotificationType(input.type),
        })
          .select(...ROW_SELECT)
          .orderBy((row) => row.createdAt.desc())
          .limit(SCOPE_SCAN_LIMIT)
          .all();

        const duplicateIds = existing
          .filter((row) => matchesScope(row.actionPayload, scope))
          .map((row) => row.id)
          .slice(0, SCOPE_SCAN_LIMIT);

        if (duplicateIds.length > 0) {
          await tx.orm.public.UserNotification.where({ userId })
            .where((row) => row.id.in(duplicateIds))
            .deleteAndCount();
        }

        const created = await tx.orm.public.UserNotification.select(
          ...ROW_SELECT,
        ).create(this.toCreateInput(userId, input));
        return toNotificationRow(created);
      });
    } catch (error) {
      throw infraFailure(error, 'Failed to create scoped notification');
    }
  }

  async list(
    userId: string,
    page: { page: number; pageSize: number },
  ): Promise<{ items: NotificationRow[]; total: number }> {
    try {
      const notifications = this.prisma.orm.UserNotification.where({ userId });
      const [items, counted] = await Promise.all([
        notifications
          .select(...ROW_SELECT)
          .orderBy((row) => row.createdAt.desc())
          .offset((page.page - 1) * page.pageSize)
          .limit(page.pageSize)
          .all(),
        notifications.aggregate((agg) => ({ n: agg.count() })),
      ]);
      return { items: items.map(toNotificationRow), total: counted.n };
    } catch (error) {
      throw infraFailure(error, 'Failed to list notifications');
    }
  }

  async findById(userId: string, id: string): Promise<NotificationRow | null> {
    try {
      const row = await this.prisma.orm.UserNotification.where({ id, userId })
        .select(...ROW_SELECT)
        .first();
      return row == null ? null : toNotificationRow(row);
    } catch (error) {
      throw infraFailure(error, 'Failed to load notification');
    }
  }

  async markRead(userId: string, id: string): Promise<void> {
    try {
      await this.prisma.orm.UserNotification.where({
        id,
        userId,
        isRead: false,
      }).updateAndCount({ isRead: true, readAt: now() });
    } catch (error) {
      throw infraFailure(error, 'Failed to mark notification as read');
    }
  }

  async markUnread(userId: string, id: string): Promise<void> {
    try {
      await this.prisma.orm.UserNotification.where({
        id,
        userId,
      }).updateAndCount({ isRead: false, readAt: null });
    } catch (error) {
      throw infraFailure(error, 'Failed to mark notification as unread');
    }
  }

  async markAllRead(userId: string): Promise<number> {
    try {
      return await this.prisma.orm.UserNotification.where({
        userId,
        isRead: false,
      }).updateAndCount({ isRead: true, readAt: now() });
    } catch (error) {
      throw infraFailure(error, 'Failed to mark all notifications as read');
    }
  }

  async remove(userId: string, id: string): Promise<boolean> {
    try {
      const deleted = await this.prisma.orm.UserNotification.where({
        id,
        userId,
      }).deleteAndCount();
      return deleted > 0;
    } catch (error) {
      throw infraFailure(error, 'Failed to delete notification');
    }
  }

  async unreadCount(userId: string): Promise<number> {
    try {
      const counted = await this.prisma.orm.UserNotification.where({
        userId,
        isRead: false,
      }).aggregate((agg) => ({ n: agg.count() }));
      return counted.n;
    } catch (error) {
      throw infraFailure(error, 'Failed to count unread notifications');
    }
  }

  private toCreateInput(userId: string, input: NewNotification) {
    return {
      userId,
      type: toNotificationType(input.type),
      title: input.title,
      content: input.content,
      action: input.action ?? null,
      actionPayload: toJsonValueOrNull(input.actionPayload),
    };
  }

  private toUpdateInput(input: NewNotification) {
    return {
      title: input.title,
      content: input.content,
      action: input.action ?? null,
      actionPayload: toJsonValueOrNull(input.actionPayload),
    };
  }
}

/** 无 `scopeKey` 路径下扫描的已有通知条数上限。 */
const SCOPE_SCAN_LIMIT = 50;

type NotificationSelectRow = Pick<
  UserNotification,
  (typeof ROW_SELECT)[number]
>;

function toNotificationRow(row: NotificationSelectRow): NotificationRow {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    content: row.content,
    action: row.action,
    actionPayload: row.actionPayload,
    isRead: row.isRead,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

function toNotificationType(value: string): UserNotificationType {
  if (isUserNotificationType(value)) return value;
  throw infraFailure(
    { type: value },
    'Failed to persist notification with unknown type',
  );
}

function isUserNotificationType(value: string): value is UserNotificationType {
  return (Object.values(UserNotificationType) as readonly string[]).includes(
    value,
  );
}

function infraFailure(error: unknown, context: string): Error {
  return new DomainFailureException(
    createDomainFailure({
      kind: 'dependency',
      code: 'DEPENDENCY_UNAVAILABLE',
      detail: context,
      cause: error,
    }),
  );
}
