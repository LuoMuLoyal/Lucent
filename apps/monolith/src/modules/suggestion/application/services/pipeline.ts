import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { SuggestionCandidate } from '../../domain/suggestion/suggestion-candidate.js';
import type { RuleContext } from '../../domain/rule/rule-definition.js';
import {
  HEALTH_EVENT_COLLECTOR_PORT,
  MEDICATION_COLLECTOR_PORT,
  PROFILE_COLLECTOR_PORT,
  RECORD_COLLECTOR_PORT,
  type SuggestionSignalCollectorPort,
} from '../ports/collectors.js';
import { RegistryService } from '../services/rule-registry.js';
import { timeOfDay } from '../../domain/rule/time-of-day.js';
import { FeedbackReadModel } from '../read_models/feedback-read.js';
import { arbitrate } from '../../domain/policies/arbitration/arbiter.js';
import type { ArbitrationResult } from '../../domain/policies/arbitration/arbiter.js';
import { suppressAndAdjust } from '../../domain/policies/feedback/suppression.js';
import { BASELINE_PORT, type BaselinePort } from '../ports/baseline.js';
import { SUGGESTION_CACHE_PORT } from '../ports/suggestion-cache.js';
import type { SuggestionCachePort } from '../ports/suggestion-cache.js';
import type { SuggestionSignal } from '../../domain/signal/signal.js';
import { ResolveDisabledRuleIds } from '../../../plugins/index.js';

/**
 * Output of the suggestion pipeline: arbitration result + degraded flag.
 */
export interface PipelineResult {
  /** Arbitrated candidates split into primary / secondary / observations. */
  arbitrationResult: ArbitrationResult;
  /** True when one or more rules threw an error during evaluation. */
  degraded: boolean;
  /** Exact signal snapshot used for this recompute. */
  signals: SuggestionSignal[];
}

/**
 * Encapsulates the first half of the suggestion engine:
 * collect signals → build rule context → run rules → suppress → arbitrate.
 *
 * Extracted from SuggestionService to reduce orchestrator complexity.
 */
@Injectable()
export class SuggestionPipelineService {
  private readonly logger = new Logger(SuggestionPipelineService.name);

  constructor(
    @Inject(MEDICATION_COLLECTOR_PORT)
    private readonly medicationCollector: SuggestionSignalCollectorPort,
    @Inject(RECORD_COLLECTOR_PORT)
    private readonly recordCollector: SuggestionSignalCollectorPort,
    @Inject(PROFILE_COLLECTOR_PORT)
    private readonly profileCollector: SuggestionSignalCollectorPort,
    @Inject(HEALTH_EVENT_COLLECTOR_PORT)
    private readonly healthEventCollector: SuggestionSignalCollectorPort,
    private readonly registry: RegistryService,
    private readonly feedbackRead: FeedbackReadModel,
    @Inject(BASELINE_PORT) private readonly baseline: BaselinePort,
    @Inject(SUGGESTION_CACHE_PORT) private readonly cache: SuggestionCachePort,
    /** Absent in unit tests that construct the pipeline by hand. */
    @Optional()
    private readonly disabledRuleIds?: ResolveDisabledRuleIds,
  ) {}

  /**
   * Pure suggestion computation entry: collect → rules → suppress → arbitrate.
   * It is invoked by the background recompute path, never by the GET path.
   *
   * Uses signal and baseline caches to avoid redundant queries on repeat
   * invocations within the same cache TTL window.
   */
  async run(userId: string, targetDate: string): Promise<PipelineResult> {
    // 信号与基线缓存互相独立，并行读取而非先后串行：
    // 每次缓存往返都有 RTT 成本，跨可用区/高延迟链路上串行两跳等于两倍延迟。
    const [cachedSignals, cachedBaseline] = await Promise.all([
      this.cache.getSignals(userId, targetDate),
      this.cache.getBaselineStatus(userId),
    ]);

    // 1. Collect signals (use signal cache if available)
    let allSignals = cachedSignals;
    if (allSignals == null) {
      const [
        medicationSignals,
        recordSignals,
        profileSignals,
        healthEventSignals,
      ] = await Promise.all([
        this.medicationCollector.collect(userId, targetDate),
        this.recordCollector.collect(userId, targetDate),
        this.profileCollector.collect(userId, targetDate),
        this.healthEventCollector.collect(userId, targetDate),
      ]);

      allSignals = [
        ...medicationSignals,
        ...recordSignals,
        ...profileSignals,
        ...healthEventSignals,
      ];

      await this.cache.setSignals(userId, targetDate, allSignals);
    }

    // 2. Build rule context (use baseline cache if available)
    let baselineStatus = cachedBaseline;
    if (baselineStatus == null) {
      baselineStatus = await this.baseline.getBaselineStatus(userId);
      await this.cache.setBaselineStatus(userId, baselineStatus);
    }
    const context: RuleContext = {
      userId,
      date: targetDate,
      timeOfDay: timeOfDay(),
      baselineStatus,
    };

    // 3. Run all rules (skip packs the user disabled via plugin installs)
    const disabledRules =
      this.disabledRuleIds != null
        ? await this.disabledRuleIds.forUser(userId)
        : new Set<string>();
    const candidates: SuggestionCandidate[] = [];
    let degraded = false;
    for (const rule of this.registry.getAll()) {
      if (disabledRules.has(rule.ruleId)) {
        continue;
      }
      if (rule.isBaselineRequired && rule.baselineDimensions != null) {
        const allReady = rule.baselineDimensions.every(
          (dim) => baselineStatus.get(dim) === true,
        );
        if (!allReady) {
          continue;
        }
      }

      try {
        const candidate = rule.match(allSignals, context);
        if (candidate != null) {
          // Rules report what they could not express as structured facts
          // (`RuleDiagnostic`); deciding whether that deserves a log line is the
          // caller's job, which is what keeps the rule layer framework-free.
          for (const diagnostic of candidate.diagnostics ?? []) {
            this.logger.warn(
              `Rule ${rule.ruleId} dropped route param "${diagnostic.param}" ` +
                `(received ${diagnostic.receivedType}); the action route is incomplete`,
            );
          }
          candidates.push(candidate);
        }
      } catch (error) {
        degraded = true;
        this.logger.error(
          `Rule ${rule.ruleId} threw an error: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    // 4. Filter & adjust candidates via feedback-driven suppression
    const ruleIds = [...new Set(candidates.map((c) => c.ruleId))];
    const [feedbacks, stats] = await Promise.all([
      this.feedbackRead.loadActive(userId),
      this.feedbackRead.loadStats(userId, ruleIds),
    ]);
    const { candidates: adjustedCandidates } = suppressAndAdjust(
      candidates,
      { feedbacks, stats },
      this.logger,
    );

    // 5. Arbitrate
    const arbitrationResult = arbitrate(adjustedCandidates);

    return { arbitrationResult, degraded, signals: allSignals };
  }
}
