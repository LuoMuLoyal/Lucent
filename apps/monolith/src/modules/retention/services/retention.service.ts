import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/index.js';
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
 * Uses `deleteMany` for bulk deletion. Errors are logged but do not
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
    const where = { expiresAt: { lt: currentTime } };
    try {
      if (dryRun) return await this.prisma.userSession.count({ where });
      const result = await this.prisma.userSession.deleteMany({ where });
      if (result.count > 0) {
        this.logger.log(`Deleted ${String(result.count)} expired session(s)`);
      }
      return result.count;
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
    const where = { isRead: true, readAt: { lt: threshold } };
    try {
      if (dryRun) return await this.prisma.userNotification.count({ where });
      const result = await this.prisma.userNotification.deleteMany({ where });
      if (result.count > 0) {
        this.logger.log(
          `Deleted ${String(result.count)} read notification(s) older than ${String(FIXED_RETENTION_DAYS.readNotification)} days`,
        );
      }
      return result.count;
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
    const where = { expiresAt: { lt: currentTime } };
    try {
      if (dryRun)
        return await this.prisma.userSuggestionFeedback.count({ where });
      const result = await this.prisma.userSuggestionFeedback.deleteMany({
        where,
      });
      if (result.count > 0) {
        this.logger.log(
          `Deleted ${String(result.count)} expired feedback suppression(s)`,
        );
      }
      return result.count;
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
    const where = { occurredAt: { lt: threshold } };
    try {
      if (dryRun) return await this.prisma.userProductEventLog.count({ where });
      const result = await this.prisma.userProductEventLog.deleteMany({
        where,
      });
      if (result.count > 0) {
        this.logger.log(
          `Deleted ${String(result.count)} raw product event(s) older than ${String(FIXED_RETENTION_DAYS.rawProductEvent)} days`,
        );
      }
      return result.count;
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
    const where = {
      deletedAt: { lt: threshold },
      status: 'deleted' as const,
    };
    try {
      if (dryRun) return await this.prisma.user.count({ where });
      // Delete directly with the same WHERE clause to avoid loading all
      // expired user IDs into memory and to avoid an oversized IN clause.
      // Prisma cascade deletes all related records via onDelete: Cascade.
      const result = await this.prisma.user.deleteMany({ where });
      if (result.count > 0) {
        this.logger.log(
          `Permanently deleted ${String(result.count)} soft-deleted account(s) past ${String(FIXED_RETENTION_DAYS.softDeletedAccount)}-day retention`,
        );
      }
      return result.count;
    } catch (error) {
      this.logger.error(
        `Failed to cleanup soft-deleted accounts: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return 0;
    }
  }
}
