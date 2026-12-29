import { Injectable } from '@nestjs/common';
import {
  PrismaService,
  toJsonValue,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import { now } from '../../../../common/index.js';
import { SuggestionLifecycleState } from '../../domain/suggestion/suggestion.types.js';
import {
  SuggestionLifecycleStore,
  type ActiveCardKey,
  type PersistActiveInput,
} from '../../application/ports/suggestion-lifecycle.js';

/**
 * Prisma implementation of {@link SuggestionLifecycleStore}.
 *
 * Holds every query `LifecycleService` used to run itself, so the application
 * layer no longer imports Prisma (ADR-0024 §4.2). The batch transitions stay
 * `updateAndCount`: it is idempotent and its `WHERE` clause prevents a
 * double-transition, which a load-modify-save loop would have to re-earn.
 */
@Injectable()
export class PrismaSuggestionLifecycleStore extends SuggestionLifecycleStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async createActive(input: PersistActiveInput): Promise<string> {
    const { candidate, copy } = input;
    const record = await this.prisma.orm.UserSuggestion.create({
      userId: input.userId,
      date: input.date,
      type: candidate.type,
      triggerType: candidate.triggerType,
      ruleId: candidate.ruleId,
      ruleVersion: candidate.ruleVersion,
      title: copy.title,
      reason: copy.reason,
      boundary: copy.boundary,
      evidence: toJsonValue(candidate.evidence),
      primaryAction: toJsonValue(candidate.primaryAction),
      ...(candidate.secondaryActions != null
        ? { secondaryActions: toJsonValueOrNull(candidate.secondaryActions) }
        : {}),
      priorityScore: candidate.priorityScore,
      confidence: candidate.confidence,
      lifecycleState: SuggestionLifecycleState.ACTIVE,
      isNotificationEligible: candidate.isNotificationEligible,
      ...(candidate.subtype != null ? { subtype: candidate.subtype } : {}),
      locale: input.locale,
      ...(input.sourceVersion != null
        ? { sourceVersion: input.sourceVersion }
        : {}),
      generatedAt: new Date(input.generatedAt),
      activatedAt: new Date(input.generatedAt),
    });

    return record.id;
  }

  async expireActive(
    userId: string,
    date: string,
    expiredAt: string,
    sourceVersion?: number,
  ): Promise<number> {
    return this.prisma.orm.UserSuggestion.where({
      userId,
      date,
      lifecycleState: SuggestionLifecycleState.ACTIVE,
    })
      .with(
        (query) =>
          sourceVersion !== undefined &&
          query.where((row) => row.sourceVersion.lte(sourceVersion)),
      )
      .updateAndCount({
        lifecycleState: SuggestionLifecycleState.EXPIRED,
        expiredAt: new Date(expiredAt),
      });
  }

  async dismissActive(userId: string, suggestionId: string): Promise<void> {
    await this.prisma.orm.UserSuggestion.where({
      id: suggestionId,
      userId,
      lifecycleState: SuggestionLifecycleState.ACTIVE,
    }).updateAndCount({ lifecycleState: SuggestionLifecycleState.DISMISSED });
  }

  async listActiveCardKeys(
    userId: string,
    date: string,
  ): Promise<ActiveCardKey[]> {
    return this.prisma.orm.UserSuggestion.where({
      userId,
      date,
      lifecycleState: SuggestionLifecycleState.ACTIVE,
    })
      .select('ruleId', 'subtype')
      .all();
  }

  async fadeActiveBefore(threshold: Date): Promise<number> {
    return this.prisma.orm.UserSuggestion.where({
      lifecycleState: SuggestionLifecycleState.ACTIVE,
    })
      .where((row) => row.activatedAt.lt(threshold))
      .updateAndCount({
        lifecycleState: SuggestionLifecycleState.FADING,
        fadingAt: now(),
      });
  }

  async expireFadingBefore(threshold: Date): Promise<number> {
    return this.prisma.orm.UserSuggestion.where({
      lifecycleState: SuggestionLifecycleState.FADING,
    })
      .where((row) => row.activatedAt.lt(threshold))
      .updateAndCount({
        lifecycleState: SuggestionLifecycleState.EXPIRED,
        expiredAt: now(),
      });
  }
}
