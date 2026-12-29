import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import {
  SuggestionLifecycleState as ContractLifecycleState,
  SuggestionType as ContractSuggestionType,
} from '../../../../common/contracts/prisma.js';
import {
  ACTIVE_LIFECYCLE_STATE,
  type ActiveSuggestionRow,
  type SuggestionHistoryQuery,
  type SuggestionHistoryRow,
  type SuggestionQueryPort,
} from '../../application/ports/suggestion-queries.js';
import type { SuggestionLifecycleState } from '../../domain/suggestion/daily-suggestion.js';

const LIFECYCLE_STATES = new Set<string>(Object.values(ContractLifecycleState));
const SUGGESTION_TYPES = new Set<string>(Object.values(ContractSuggestionType));

function isLifecycleState(value: string): value is SuggestionLifecycleState {
  return LIFECYCLE_STATES.has(value);
}

function isSuggestionType(value: string): value is ContractSuggestionType {
  return SUGGESTION_TYPES.has(value);
}

/**
 * Prisma implementation of the suggestion query port.
 *
 * The `where` clauses the read models used to build inline now live here, with
 * one deliberate change: the Today filter reads
 * {@link ACTIVE_LIFECYCLE_STATE} from the port instead of hardcoding the state
 * name, so "what counts as current" has a single source shared with the
 * domain's `lifecycleRank`.
 */
@Injectable()
export class PrismaSuggestionQueries implements SuggestionQueryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findActive(
    userId: string,
    date: string,
    sourceVersion?: number,
  ): Promise<ActiveSuggestionRow[]> {
    const rows = await this.prisma.orm.UserSuggestion.where({
      userId,
      date,
      lifecycleState: ACTIVE_LIFECYCLE_STATE,
    })
      .with(
        (query) =>
          sourceVersion !== undefined && query.where({ sourceVersion }),
      )
      .orderBy((row) => row.priorityScore.desc())
      .all();

    return rows.map((row) => ({
      id: row.id,
      date: row.date,
      type: row.type,
      triggerType: row.triggerType,
      ruleId: row.ruleId,
      ruleVersion: row.ruleVersion,
      subtype: row.subtype,
      title: row.title,
      reason: row.reason,
      boundary: row.boundary,
      evidence: row.evidence,
      primaryAction: row.primaryAction,
      secondaryActions: row.secondaryActions,
      priorityScore: row.priorityScore,
      confidence: row.confidence,
      isNotificationEligible: row.isNotificationEligible,
      locale: row.locale,
      generatedAt: row.generatedAt,
    }));
  }

  async findHistory(
    query: SuggestionHistoryQuery,
  ): Promise<{ rows: SuggestionHistoryRow[]; total: number }> {
    let suggestions = this.prisma.orm.UserSuggestion.where({
      userId: query.userId,
      locale: query.locale,
    })
      .where((row) => row.date.gte(query.startDate))
      .where((row) => row.date.lte(query.endDate));
    if (query.lifecycleState != null) {
      suggestions = suggestions.where({
        lifecycleState: query.lifecycleState,
      });
    }
    if (query.type != null && isSuggestionType(query.type)) {
      suggestions = suggestions.where({ type: query.type });
    }

    const [records, counted] = await Promise.all([
      suggestions
        .orderBy((row) => row.generatedAt.desc())
        .limit(query.limit)
        .all(),
      suggestions.aggregate((agg) => ({ n: agg.count() })),
    ]);

    return {
      rows: records.flatMap((row) => {
        if (!isLifecycleState(row.lifecycleState)) {
          return [];
        }
        return [
          {
            id: row.id,
            date: row.date,
            type: row.type,
            triggerType: row.triggerType,
            ruleId: row.ruleId,
            ruleVersion: row.ruleVersion,
            subtype: row.subtype,
            lifecycleState: row.lifecycleState,
            title: row.title,
            reason: row.reason,
            boundary: row.boundary,
            evidence: row.evidence,
            primaryAction: row.primaryAction,
            secondaryActions: row.secondaryActions,
            priorityScore: row.priorityScore,
            confidence: row.confidence,
            generatedAt: row.generatedAt,
            activatedAt: row.activatedAt,
            fadingAt: row.fadingAt,
            expiredAt: row.expiredAt,
            feedback: row.feedback,
            feedbackAt: row.feedbackAt,
            locale: row.locale,
          },
        ];
      }),
      total: counted.n,
    };
  }
}
