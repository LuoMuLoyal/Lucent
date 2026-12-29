import { Inject, Injectable, Logger } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { PrismaService } from '../../../../../prisma/index.js';
import type { UserSuggestion } from '../../../../../common/contracts/prisma.js';
import { LlmSafetyPolicyService } from '../../../../../common/llm/safety/llm-safety-policy.service.js';
import { extractErrorInfo } from '../../../../../common/index.js';
import { resolveLocale } from '../../../../../common/index.js';
import {
  createDomainFailure,
  fromPromise,
} from '../../../../../common/result/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../../common/result/index.js';
import { DomainFailureException } from '../../../../../common/result/domain-failure.exception.js';
import type {
  ExplanationContext,
  ExplanationPromptCopy,
} from '../../../prompts/explanation.prompt.js';
import type { ExplanationStructuredOutput } from '../../../schemas/explanation.schema.js';
import {
  SuggestionConfidence,
  SuggestionType,
  TriggerType,
} from '../../../domain/suggestion/suggestion.types.js';
import type { EvidenceItem } from '../../../domain/signal/signal.js';

const SUGGESTION_TYPE: Record<UserSuggestion['type'], SuggestionType> = {
  confirmed_risk: SuggestionType.CONFIRMED_RISK,
  compliance: SuggestionType.COMPLIANCE,
  trend: SuggestionType.TREND,
  behavior_advice: SuggestionType.BEHAVIOR_ADVICE,
  coverage: SuggestionType.COVERAGE,
};

const TRIGGER_TYPE: Record<UserSuggestion['triggerType'], TriggerType> = {
  event: TriggerType.EVENT,
  timer: TriggerType.TIMER,
};

const CONFIDENCE: Record<UserSuggestion['confidence'], SuggestionConfidence> = {
  high: SuggestionConfidence.HIGH,
  medium: SuggestionConfidence.MEDIUM,
  low: SuggestionConfidence.LOW,
};

const EVIDENCE_KINDS = new Set<string>([
  'record',
  'reminder',
  'risk_check',
  'trend',
  'profile',
  'baseline',
]);

function isEvidenceKind(value: string): value is EvidenceItem['kind'] {
  return EVIDENCE_KINDS.has(value);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toUnknownArray(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? (value as readonly unknown[]) : null;
}

function readEvidenceArgs(
  raw: unknown,
): Record<string, string | number> | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const args: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' || typeof value === 'number') {
      args[key] = value;
    }
  }
  return args;
}

function readEvidence(raw: UserSuggestion['evidence']): EvidenceItem[] {
  const entries = toUnknownArray(raw);
  if (entries == null) {
    return [];
  }
  const items: EvidenceItem[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) {
      continue;
    }
    const kind = entry['kind'];
    const label = entry['label'];
    const value = entry['value'];
    if (
      typeof kind !== 'string' ||
      !isEvidenceKind(kind) ||
      typeof label !== 'string' ||
      typeof value !== 'string'
    ) {
      continue;
    }
    const args = readEvidenceArgs(entry['args']);
    const recordId =
      typeof entry['recordId'] === 'string' ? entry['recordId'] : undefined;
    const medicineId =
      typeof entry['medicineId'] === 'string' ? entry['medicineId'] : undefined;
    items.push({
      kind,
      label,
      value,
      ...(args != null ? { args } : {}),
      ...(recordId != null ? { recordId } : {}),
      ...(medicineId != null ? { medicineId } : {}),
    });
  }
  return items;
}

/**
 * The slice of the explanation generator this adapter drives.
 *
 * Declared structurally so the queue adapter depends on a contract rather than
 * on infrastructure/llm (ADR-0024 D3); the module binds the real generator.
 */
/** DI token: the interface has no runtime value, so the module binds it by name. */
export const EXPLANATION_GENERATOR = 'EXPLANATION_GENERATOR';

export interface ExplanationGeneratorLike {
  hasAnalysisModel(): boolean;
  generate(
    context: ExplanationContext,
    promptCopy: ExplanationPromptCopy,
  ): Promise<ExplanationStructuredOutput>;
}

/**
 * Result of an AI explanation request.
 */
export interface ExplanationResult {
  suggestionId: string;
  reason: string;
  boundary: string;
  /** Whether the AI model was used (false = fallback to persisted copy text). */
  briefingGenerated: boolean;
}

/**
 * AI explanation layer for suggestion cards.
 *
 * Design principles (aligned with Product_AI_Design):
 * - Rule-first, AI only explains — the suggestion already exists with rule text.
 * - AI generates enhanced reason/boundary variants on demand, not blocking first screen.
 * - All LLM output must be grounded in the suggestion's evidence[].
 * - All LLM output passes through LlmSafetyPolicyService.
 * - If the model is not configured or fails, falls back to persisted copy text.
 */
@Injectable()
export class ExplanationService {
  private readonly logger = new Logger(ExplanationService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EXPLANATION_GENERATOR)
    private readonly generatorService: ExplanationGeneratorLike,
    private readonly policyService: LlmSafetyPolicyService,
    private readonly i18n: I18nService,
  ) {}

  /**
   * Generates an AI-enhanced explanation for a suggestion card.
   *
   * @param userId - The requesting user's ID.
   * @param suggestionId - The suggestion to explain.
   * @param language - Accept-Language header value (optional).
   * @returns Enhanced reason and boundary text, or the original if AI is unavailable.
   *
   * A missing suggestion is an expected client failure and becomes a
   * `ResultAsync` Err (SUGGESTION_NOT_FOUND); unknown failures re-throw.
   */
  explain(
    userId: string,
    suggestionId: string,
    language?: string,
  ): ResultAsync<ExplanationResult, DomainFailure> {
    return fromPromise(
      this.doExplain(userId, suggestionId, language),
      (error) => {
        if (error instanceof DomainFailureException) {
          return error.failure;
        }
        throw error;
      },
    );
  }

  private async doExplain(
    userId: string,
    suggestionId: string,
    language?: string,
  ): Promise<ExplanationResult> {
    const locale = resolveLocale(language);

    const suggestion = await this.prisma.orm.UserSuggestion.where({
      id: suggestionId,
      userId,
    }).first();

    if (suggestion == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'SUGGESTION_NOT_FOUND',
          detail: this.i18n.t('suggestion.error.not_found', {
            lang: locale,
          }),
        }),
      );
    }

    const context = this.buildContext(suggestion);
    const promptCopy = this.buildPromptCopy(locale);

    const output = await this.generateWithFallback(
      context,
      promptCopy,
      suggestionId,
    );

    return {
      suggestionId,
      reason: output.reason,
      boundary: output.boundary,
      briefingGenerated: output.briefingGenerated,
    };
  }

  private async generateWithFallback(
    context: ExplanationContext,
    promptCopy: ExplanationPromptCopy,
    suggestionId: string,
  ): Promise<{ reason: string; boundary: string; briefingGenerated: boolean }> {
    // If no model configured, return original rule text immediately.
    if (!this.generatorService.hasAnalysisModel()) {
      this.logger.debug(
        `Model not configured for suggestion ${suggestionId}; returning original text`,
      );
      return {
        reason: context.originalReason,
        boundary: context.originalBoundary,
        briefingGenerated: false,
      };
    }

    try {
      const raw = await this.generatorService.generate(context, promptCopy);

      // Safety check: reject output containing forbidden patterns.
      if (this.policyService.isSafe([raw.reason, raw.boundary])) {
        return {
          reason: raw.reason,
          boundary: raw.boundary,
          briefingGenerated: true,
        };
      }

      this.logger.warn(
        `Policy rejected AI explanation for suggestion ${suggestionId}; falling back`,
      );
    } catch (error) {
      const { message: reason } = extractErrorInfo(error);
      this.logger.warn(
        `AI explanation failed for suggestion ${suggestionId}; falling back: ${reason}`,
      );
    }

    return {
      reason: context.originalReason,
      boundary: context.originalBoundary,
      briefingGenerated: false,
    };
  }

  private buildContext(suggestion: UserSuggestion): ExplanationContext {
    return {
      suggestionType: SUGGESTION_TYPE[suggestion.type],
      triggerType: TRIGGER_TYPE[suggestion.triggerType],
      confidence: CONFIDENCE[suggestion.confidence],
      title: suggestion.title,
      ruleId: suggestion.ruleId,
      ...(suggestion.subtype != null ? { subtype: suggestion.subtype } : {}),
      evidence: readEvidence(suggestion.evidence),
      originalReason: suggestion.reason,
      originalBoundary: suggestion.boundary,
    };
  }

  private buildPromptCopy(locale: string): ExplanationPromptCopy {
    return {
      userIntro: this.i18n.t('suggestion.prompt.explanation_user_intro', {
        lang: locale,
      }),
      tone: this.i18n.t('suggestion.prompt.explanation_tone', {
        lang: locale,
      }),
      constraints: this.i18n.t('suggestion.prompt.explanation_constraints', {
        lang: locale,
      }),
      factsLabel: this.i18n.t('suggestion.prompt.facts_label', {
        lang: locale,
      }),
    };
  }
}
