import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { createDomainFailure } from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import {
  REPORT_INSIGHT_FEEDBACK_VALUES,
  REPORT_INSIGHT_TARGET_TYPES,
  isKnownReportInsightTarget,
  type ReportInsightFeedbackValue,
  type ReportInsightTargetType,
} from '../../domain/dashboard/insight-feedback.js';
import { ReportInsightFeedbackStore } from '../ports/insight-feedback.js';

const MAX_TARGET_ID_LENGTH = 120;

/** Standard Schema (zod 4) for `POST /reports/insights/feedback` body. */
export const recordInsightFeedbackSchema = z
  .object({
    targetType: z
      .enum(REPORT_INSIGHT_TARGET_TYPES)
      .describe('Whether the target insight is a finding or a pattern.'),
    targetId: z
      .string()
      .trim()
      .min(1)
      .max(MAX_TARGET_ID_LENGTH)
      .describe(
        'Stable insight identifier from the dashboard payload, e.g. "hydration_low" or "hydration_trend".',
      ),
    feedback: z
      .enum(REPORT_INSIGHT_FEEDBACK_VALUES)
      .describe(
        'useful when the insight is relevant, not_applicable when it does not fit this user.',
      ),
  })
  .strict();

/** Strongly typed body of `POST /reports/insights/feedback`. */
export type RecordInsightFeedbackCommand = z.infer<
  typeof recordInsightFeedbackSchema
>;

/** Response schema of `POST /reports/insights/feedback`. */
export const reportInsightFeedbackResponseSchema = z
  .object({
    targetType: z.enum(REPORT_INSIGHT_TARGET_TYPES),
    targetId: z.string(),
    feedback: z.enum(REPORT_INSIGHT_FEEDBACK_VALUES),
    updatedAt: z.string().describe('Last update time in ISO 8601 format.'),
  })
  .meta({
    example: {
      targetType: 'finding',
      targetId: 'hydration_low',
      feedback: 'useful',
      updatedAt: '2026-06-12T08:00:00.000Z',
    },
  });

/** Strongly typed response body of `POST /reports/insights/feedback`. */
export type ReportInsightFeedbackResponseDto = z.infer<
  typeof reportInsightFeedbackResponseSchema
>;

/**
 * Records a user's verdict on a dashboard finding/pattern.
 *
 * Unknown target ids are rejected with VALIDATION_FAILED so the table cannot
 * accumulate feedback for renamed or never-emitted insights.
 */
@Injectable()
export class RecordInsightFeedbackUseCase {
  constructor(private readonly store: ReportInsightFeedbackStore) {}

  async record(
    userId: string,
    command: RecordInsightFeedbackCommand,
  ): Promise<ReportInsightFeedbackResponseDto> {
    const targetType: ReportInsightTargetType = command.targetType;
    const feedback: ReportInsightFeedbackValue = command.feedback;
    if (!isKnownReportInsightTarget(targetType, command.targetId)) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'validation',
          code: 'VALIDATION_FAILED',
        }),
      );
    }

    const stored = await this.store.recordFeedback(
      userId,
      targetType,
      command.targetId,
      feedback,
    );
    return {
      targetType: stored.targetType,
      targetId: stored.targetId,
      feedback: stored.feedback,
      updatedAt: stored.updatedAt.toISOString(),
    };
  }
}
