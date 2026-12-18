import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  ReportInsightFeedbackValue,
  ReportInsightTargetType,
} from '../../domain/dashboard/insight-feedback.js';
import {
  ReportInsightFeedbackStore,
  type StoredReportInsightFeedback,
} from '../../application/ports/insight-feedback.js';

/** Prisma implementation of the report insight feedback port. */
@Injectable()
export class PrismaReportInsightFeedbackStore extends ReportInsightFeedbackStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listFeedback(userId: string): Promise<StoredReportInsightFeedback[]> {
    const rows = await this.prisma.userReportInsightFeedback.findMany({
      where: { userId },
      select: {
        targetType: true,
        targetId: true,
        feedback: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      targetType: row.targetType,
      targetId: row.targetId,
      feedback: row.feedback,
      updatedAt: row.updatedAt,
    }));
  }

  async recordFeedback(
    userId: string,
    targetType: ReportInsightTargetType,
    targetId: string,
    feedback: ReportInsightFeedbackValue,
  ): Promise<StoredReportInsightFeedback> {
    const row = await this.prisma.userReportInsightFeedback.upsert({
      where: {
        userId_targetType_targetId: { userId, targetType, targetId },
      },
      create: { userId, targetType, targetId, feedback },
      update: { feedback },
      select: {
        targetType: true,
        targetId: true,
        feedback: true,
        updatedAt: true,
      },
    });
    return {
      targetType: row.targetType,
      targetId: row.targetId,
      feedback: row.feedback,
      updatedAt: row.updatedAt,
    };
  }
}
