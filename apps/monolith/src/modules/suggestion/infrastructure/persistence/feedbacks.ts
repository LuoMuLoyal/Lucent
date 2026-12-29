import { Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import { SuggestionType } from '../../../../common/contracts/prisma.js';
import type {
  ActiveFeedbackRow,
  DecidableSuggestion,
  FeedbackPort,
  FeedbackRuleRow,
  SuggestionDecision,
} from '../../application/ports/feedback.js';
import type { SuggestionLifecycleState } from '../../domain/suggestion/daily-suggestion.js';
import type { SuggestionType as DomainSuggestionType } from '../../domain/suggestion/suggestion.types.js';

const SUGGESTION_TYPES = new Set<string>(Object.values(SuggestionType));

function isSuggestionType(value: string): value is DomainSuggestionType {
  return SUGGESTION_TYPES.has(value);
}

/**
 * Prisma implementation of the feedback port.
 *
 * The transaction from the previous incarnation lives here, unchanged in
 * behaviour: one feedback row plus one suggestion update, committed together.
 * See `application/ports/feedback.ts` for why they belong together.
 */
@Injectable()
export class PrismaFeedbackStore implements FeedbackPort {
  constructor(private readonly prisma: PrismaService) {}

  async findSuggestion(
    userId: string,
    suggestionId: string,
  ): Promise<DecidableSuggestion | null> {
    const row = await this.prisma.orm.UserSuggestion.where({
      id: suggestionId,
      userId,
    })
      .select('id', 'type', 'ruleId', 'priorityScore', 'lifecycleState')
      .first();

    if (row == null || !isSuggestionType(row.type)) {
      return null;
    }

    return {
      id: row.id,
      type: row.type,
      ruleId: row.ruleId,
      priorityScore: row.priorityScore,
      lifecycleState: row.lifecycleState,
    };
  }

  async recordDecision(decision: SuggestionDecision): Promise<void> {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.UserSuggestionFeedback.create({
        userId: decision.userId,
        suggestionId: decision.suggestionId,
        suggestionType: decision.suggestionType,
        feedback: decision.feedback,
        expiresAt: decision.expiresAt,
      });

      await tx.orm.public.UserSuggestion.where({
        id: decision.suggestionId,
        userId: decision.userId,
      }).updateAndCount({
        feedback: decision.feedback,
        // Always stamped, as before — not only when dismissing.
        feedbackAt: decision.at,
        ...(decision.dismiss
          ? {
              lifecycleState: 'dismissed' satisfies SuggestionLifecycleState,
            }
          : {}),
      });
    });
  }

  async listActiveFeedback(
    userId: string,
    at: Date,
  ): Promise<ActiveFeedbackRow[]> {
    const feedbacks = await this.prisma.orm.UserSuggestionFeedback.where({
      userId,
    })
      .where((row) => or(row.feedback.eq('accepted'), row.expiresAt.gt(at)))
      .orderBy((row) => row.appliedAt.desc())
      .all();

    if (feedbacks.length === 0) {
      return [];
    }

    const suggestionIds = [...new Set(feedbacks.map((f) => f.suggestionId))];
    const suggestions = await this.prisma.orm.UserSuggestion.where((row) =>
      row.id.in(suggestionIds),
    )
      .select('id', 'type', 'ruleId', 'priorityScore')
      .all();
    const byId = new Map(suggestions.map((s) => [s.id, s]));

    return feedbacks.flatMap((f) => {
      const suggestion = byId.get(f.suggestionId);
      if (suggestion == null || !isSuggestionType(suggestion.type)) {
        return [];
      }
      return [
        {
          suggestionId: f.suggestionId,
          // The suggestion's current type is the authoritative one; the
          // feedback row's copy is a snapshot taken when it was recorded.
          suggestionType: suggestion.type,
          feedback: f.feedback,
          appliedAt: f.appliedAt,
          expiresAt: f.expiresAt,
          ruleId: suggestion.ruleId,
          priorityScore: suggestion.priorityScore,
        },
      ];
    });
  }

  async listFeedbackSince(
    userId: string,
    since: Date,
  ): Promise<FeedbackRuleRow[]> {
    const feedbacks = await this.prisma.orm.UserSuggestionFeedback.where({
      userId,
    })
      .where((row) => row.appliedAt.gte(since))
      .select('suggestionId', 'feedback', 'appliedAt')
      .all();

    if (feedbacks.length === 0) {
      return [];
    }

    const suggestionIds = [...new Set(feedbacks.map((f) => f.suggestionId))];
    const suggestions = await this.prisma.orm.UserSuggestion.where((row) =>
      row.id.in(suggestionIds),
    )
      .select('id', 'ruleId')
      .all();
    const ruleBySuggestion = new Map(suggestions.map((s) => [s.id, s.ruleId]));

    return feedbacks.flatMap((f) => {
      const ruleId = ruleBySuggestion.get(f.suggestionId);
      if (ruleId == null) {
        return [];
      }
      return [
        {
          suggestionId: f.suggestionId,
          feedback: f.feedback,
          appliedAt: f.appliedAt,
          ruleId,
        },
      ];
    });
  }
}
