/**
 * Persistence port for feedback on dashboard findings/patterns.
 *
 * Report insights are recomputed per request from records; feedback is the
 * user's durable verdict on a stable insight id, independent of the rolling
 * window. It is kept separate from suggestion feedback: suggestion rows are
 * tied to persisted suggestion cards and drive scoring/suppression, while
 * report findings/patterns have no suggestion card or lifecycle to advance.
 */

import type {
  ReportInsightFeedbackValue,
  ReportInsightTargetType,
} from '../../domain/dashboard/insight-feedback.js';

/** One stored feedback entry, keyed by user + target type + target id. */
export interface StoredReportInsightFeedback {
  targetType: ReportInsightTargetType;
  targetId: string;
  feedback: ReportInsightFeedbackValue;
  updatedAt: Date;
}

/** DI token (abstract class per ADR-0009) for the report insight feedback store. */
export abstract class ReportInsightFeedbackStore {
  /** All latest feedback entries for one user, keyed by target identity. */
  abstract listFeedback(userId: string): Promise<StoredReportInsightFeedback[]>;

  /** Upserts the user's latest feedback for one insight target. */
  abstract recordFeedback(
    userId: string,
    targetType: ReportInsightTargetType,
    targetId: string,
    feedback: ReportInsightFeedbackValue,
  ): Promise<StoredReportInsightFeedback>;
}
