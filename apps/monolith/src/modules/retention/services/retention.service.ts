import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/index.js';
import { UserStatus } from '../../../common/contracts/prisma.js';
import { now } from '../../../common/index.js';
import {
  DATA_RETENTION_CRON,
  FIXED_RETENTION_DAYS,
} from '../retention-policy.js';

export { DATA_RETENTION_CRON };

/**
 * Periodically cleans up expired and stale data to prevent database bloat.
 *
 * Runs daily at 3:00 AM UTC (via BullMQ Repeatable Job) and removes:
 * - Expired user sessions (`expiresAt` has passed)
 * - Read notifications older than 30 days
 * - Expired suggestion feedback suppressions (`expiresAt` has passed)
 * - Raw product events older than 90 days (by `occurredAt`)
 * - Soft-deleted accounts past the 30-day retention window (permanent cascade delete)
 *
 * Uses `deleteAndCount` for bulk deletion. Errors are logged but do not
 * prevent the next cleanup category from running.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(private readonly prisma: PrismaService) {}

  async cleanupExpiredData(): Promise<void> {
    await this.runCleanup({ dryRun: false });
  }

  /**
   * Runs or previews every retention category. `dryRun` only counts rows that
   * would be deleted; a real run keeps the existing best-effort behaviour
   * (one category failing does not stop the others).
   */
  async runCleanup(options: {
    dryRun: boolean;
  }): Promise<Record<string, number>> {
    const currentTime = now();
    return {
      expiredSessions: await this.cleanupExpiredSessions(
        currentTime,
        options.dryRun,
      ),
      readNotifications: await this.cleanupOldReadNotifications(
        currentTime,
        options.dryRun,
      ),
      expiredFeedback: await this.cleanupExpiredFeedback(
        currentTime,
        options.dryRun,
      ),
      productEventLog: await this.cleanupExpiredProductEventLog(
        currentTime,
        options.dryRun,
      ),
      softDeletedAccounts: await this.cleanupSoftDeletedAccounts(
        currentTime,
        options.dryRun,
      ),
    };
  }

  private async cleanupExpiredSessions(
    currentTime: Date,
    dryRun: boolean,
  ): Promise<number> {
    const rows = this.prisma.orm.UserSession.where((session) =>
      session.expiresAt.lt(currentTime),
    );
    try {
      if (dryRun) {
        const counted = await rows.aggregate((agg) => ({ n: agg.count() }));
        return counted.n;
      }
      const deleted = await rows.deleteAndCount();
      if (deleted > 0) {
        this.logger.log(`Deleted ${String(deleted)} expired session(s)`);
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup expired sessions: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }

  private async cleanupOldReadNotifications(
    currentTime: Date,
    dryRun: boolean,
  ): Promise<number> {
    const threshold = new Date(currentTime);
    threshold.setUTCDate(
      threshold.getUTCDate() - FIXED_RETENTION_DAYS.readNotification,
    );
    const rows = this.prisma.orm.UserNotification.where({ isRead: true }).where(
      (notification) => notification.readAt.lt(threshold),
    );
    try {
      if (dryRun) {
        const counted = await rows.aggregate((agg) => ({ n: agg.count() }));
        return counted.n;
      }
      const deleted = await rows.deleteAndCount();
      if (deleted > 0) {
        this.logger.log(
          `Deleted ${String(deleted)} read notification(s) older than ${String(FIXED_RETENTION_DAYS.readNotification)} days`,
        );
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup old read notifications: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }

  private async cleanupExpiredFeedback(
    currentTime: Date,
    dryRun: boolean,
  ): Promise<number> {
    const rows = this.prisma.orm.UserSuggestionFeedback.where((feedback) =>
      feedback.expiresAt.lt(currentTime),
    );
    try {
      if (dryRun) {
        const counted = await rows.aggregate((agg) => ({ n: agg.count() }));
        return counted.n;
      }
      const deleted = await rows.deleteAndCount();
      if (deleted > 0) {
        this.logger.log(
          `Deleted ${String(deleted)} expired feedback suppression(s)`,
        );
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup expired feedback: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }

  private async cleanupExpiredProductEventLog(
    currentTime: Date,
    dryRun: boolean,
  ): Promise<number> {
    const threshold = new Date(currentTime);
    threshold.setUTCDate(
      threshold.getUTCDate() - FIXED_RETENTION_DAYS.rawProductEvent,
    );
    const rows = this.prisma.orm.UserProductEventLog.where((event) =>
      event.occurredAt.lt(threshold),
    );
    try {
      if (dryRun) {
        const counted = await rows.aggregate((agg) => ({ n: agg.count() }));
        return counted.n;
      }
      const deleted = await rows.deleteAndCount();
      if (deleted > 0) {
        this.logger.log(
          `Deleted ${String(deleted)} raw product event(s) older than ${String(FIXED_RETENTION_DAYS.rawProductEvent)} days`,
        );
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup expired product events: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }

  private async cleanupSoftDeletedAccounts(
    currentTime: Date,
    dryRun: boolean,
  ): Promise<number> {
    const threshold = new Date(currentTime);
    threshold.setUTCDate(
      threshold.getUTCDate() - FIXED_RETENTION_DAYS.softDeletedAccount,
    );
    const rows = this.prisma.orm.User.where({
      status: UserStatus.deleted,
    }).where((user) => user.deletedAt.lt(threshold));
    try {
      if (dryRun) {
        const counted = await rows.aggregate((agg) => ({ n: agg.count() }));
        return counted.n;
      }
      // Delete directly with the same WHERE clause to avoid loading all
      // expired user IDs into memory and to avoid an oversized IN clause.
      // Prisma cascade deletes all related records via onDelete: Cascade.
      const deleted = await rows.deleteAndCount();
      if (deleted > 0) {
        this.logger.log(
          `Permanently deleted ${String(deleted)} soft-deleted account(s) past ${String(FIXED_RETENTION_DAYS.softDeletedAccount)}-day retention`,
        );
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup soft-deleted accounts: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }
}
