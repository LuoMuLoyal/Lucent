import {
  Inject,
  Injectable,
  Optional,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from '@prometheus-io/client';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import { isThrottlerStorageDegraded } from '../../config/services/throttler.config.js';
import { RuntimeConfigService } from '../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../config/runtime/runtime-config.types.js';
import type { HealthProbeEndpoint } from './metrics.utils.js';

/**
 * Process-wide sink for log-shipping loss, so the pino stream (built before
 * Nest DI exists) can report into the metrics registry once it is available.
 *
 * A module-level indirection rather than an injected dependency because
 * `LoggerModule` constructs the pino stream during `forRootAsync`, which runs
 * before any provider can be resolved — and making the logger depend on metrics
 * while metrics is itself a provider would close a DI cycle.
 */
let logDropSink: (() => MetricsService | undefined) | null = null;

/** Registers the provider that owns the log-shipping counters. */
export function registerLogDropSink(resolve: () => MetricsService | undefined) {
  logDropSink = resolve;
}

/**
 * Forwards cumulative loss from the pino stream to the metrics registry.
 *
 * Safe to call before the registry exists: the sink is simply absent then, and
 * the totals it reports are monotonic so the first real call catches up.
 */
export function reportVictoriaLogsDrops(
  droppedLines: number,
  failedFlushes: number,
): void {
  logDropSink?.()?.recordVictoriaLogsDrops(droppedLines, failedFlushes);
}

/**
 * Centralised Prometheus metrics registry for the Lucent backend.
 *
 * Collects:
 * - Default Node.js runtime metrics (heap, rss, event loop lag, GC, etc.)
 * - HTTP request latency histogram and counter
 * - BullMQ job counter and gauges
 * - LLM call duration and token usage
 *
 * The `/metrics` endpoint is served by a raw Express route registered in
 * `setupApp`, not a NestJS controller, so it bypasses the interceptor/filter
 * stack and avoids self-referential metric noise.
 */
@Injectable()
export class MetricsService implements OnApplicationBootstrap {
  private readonly registry: Registry;
  private readonly envEnabled: boolean;

  // ── HTTP metrics ──────────────────────────────────────────────────────────

  private readonly httpRequestDuration: Histogram<
    'method' | 'route' | 'status'
  >;
  private readonly httpRequestsTotal: Counter<'method' | 'route' | 'status'>;

  // ── Health probe metrics ──────────────────────────────────────────────────
  // Probes are split out of the general HTTP series (see `shouldSkip`) but must
  // stay observable: a probe that starts returning 429/503 is the machine-level
  // signal that the instance is about to be taken out of rotation. Cardinality
  // stays bounded because `endpoint` is a fixed enum and there is no `route`.
  private readonly healthProbeTotal: Counter<'endpoint' | 'status'>;
  private readonly healthProbeDuration: Histogram<'endpoint' | 'status'>;

  // ── Prisma query metrics ──────────────────────────────────────────────────
  // Queries used to be observable only as "Slow query detected" log lines.
  // Those lines carry `QueryEvent.duration`, which is wall-clock from send to
  // receive — so when the event loop is starved, a primary-key lookup reports
  // 138 s and the log reads as "the database is slow". Turning the same number
  // into a histogram makes it queryable (rate/quantile) instead of greppable,
  // and pairing it with event-loop lag is what separates "queued" from "slow".
  private readonly prismaQueryDuration: Histogram<'model' | 'operation'>;

  // ── Log shipping metrics ──────────────────────────────────────────────────
  // Log loss happens exactly when the process is unwell, so it must be
  // countable — otherwise the gap in the log reads as "nothing went wrong".
  private readonly victorialogsDroppedLines: Counter;
  private readonly victorialogsFailedFlushes: Counter;

  // ── Throttler storage metrics ─────────────────────────────────────────────
  // 0 = shared Redis counting, 1 = degraded to per-instance memory counting.
  private readonly throttlerStorageDegraded: Gauge;

  /** Last cumulative totals seen from the log stream, so we can emit deltas. */
  private victorialogsDroppedSeen = 0;
  private victorialogsFlushesSeen = 0;

  // ── BullMQ metrics ────────────────────────────────────────────────────────

  private readonly bullmqJobsTotal: Counter<'queue' | 'status'>;
  private readonly bullmqActiveJobs: Gauge<'queue'>;
  private readonly sseActiveConnections: Gauge;
  private readonly bullmqWaitingJobs: Gauge<'queue'>;

  // ── LLM metrics ───────────────────────────────────────────────────────────

  private readonly llmCallDuration: Histogram<'role' | 'model' | 'status'>;
  private readonly llmTokensUsed: Counter<'role' | 'model' | 'type'>;

  // ── Cache metrics ─────────────────────────────────────────────────────────

  private readonly assistantCacheAccesses: Counter<'kind' | 'hit'>;

  // ── Assistant tool detail metrics ─────────────────────────────────────────

  private readonly assistantToolCitationsDropped: Counter<'reason'>;

  // ── Assistant routing / tool-execution metrics ────────────────────────────

  private readonly assistantIntentRouting: Counter<'source'>;
  private readonly assistantToolExecutions: Counter<'tool' | 'outcome'>;
  private readonly assistantToolEmpty: Counter<'reason'>;

  // ── Proactive suggestion metrics ─────────────────────────────────────────

  private readonly suggestionRecomputeEnqueues: Counter;
  private readonly suggestionRecomputeDedupes: Counter;
  private readonly suggestionRecomputeDuration: Histogram<'status'>;
  private readonly suggestionMaterializationReady: Counter;
  private readonly suggestionMaterializationFailed: Counter;
  private readonly suggestionStaleAge: Histogram;

  // ── Product event metrics ───────────────────────────────────────────────

  private readonly productEventEmissionFailures: Counter<'event'>;

  // ── Audit log metrics ──────────────────────────────────────────────────

  private readonly auditLogWriteFailures: Counter<'action'>;

  // ── Ticket wake-dispatch metrics (bounded labels only) ─────────────────

  private readonly ticketTriggersTotal: Counter<'disposition'>;
  private readonly ticketEvalsTotal: Counter<'decision'>;
  private readonly ticketRoutedTotal: Counter;
  private readonly ticketAssignmentsTotal: Counter<'kind'>;

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {
    this.registry = new Registry();

    // The pino stream is created before this provider exists; once it does,
    // later drops reach the counters through this sink.
    registerLogDropSink(() => this);

    const nodeEnv =
      this.configService.get<string>(EnvKey.NODE_ENV) ?? 'development';
    this.envEnabled =
      this.configService.get<string>(EnvKey.METRICS_ENABLED) !== 'false' &&
      nodeEnv !== 'test';

    // HTTP metrics
    this.httpRequestDuration = new Histogram<'method' | 'route' | 'status'>({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });

    this.httpRequestsTotal = new Counter<'method' | 'route' | 'status'>({
      name: 'http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status'],
      registers: [this.registry],
    });

    this.healthProbeTotal = new Counter<'endpoint' | 'status'>({
      name: 'health_probe_total',
      help: 'Total health probe requests by endpoint and status',
      labelNames: ['endpoint', 'status'],
      registers: [this.registry],
    });

    this.healthProbeDuration = new Histogram<'endpoint' | 'status'>({
      name: 'health_probe_duration_seconds',
      help: 'Health probe duration in seconds by endpoint and status',
      labelNames: ['endpoint', 'status'],
      // Probes are expected to be sub-second; the long tail is the point.
      buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers: [this.registry],
    });

    this.prismaQueryDuration = new Histogram<'model' | 'operation'>({
      name: 'prisma_query_duration_seconds',
      help:
        'Prisma query wall-clock duration in seconds by model and operation ' +
        '(includes time queued behind a blocked event loop)',
      labelNames: ['model', 'operation'],
      buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });

    this.victorialogsDroppedLines = new Counter({
      name: 'victorialogs_dropped_lines_total',
      help: 'Log lines discarded before reaching VictoriaLogs (retry budget exhausted or buffer full)',
      registers: [this.registry],
    });

    this.victorialogsFailedFlushes = new Counter({
      name: 'victorialogs_failed_flushes_total',
      help: 'VictoriaLogs flush attempts that failed after exhausting retries',
      registers: [this.registry],
    });

    this.throttlerStorageDegraded = new Gauge({
      name: 'throttler_storage_degraded',
      help: '1 when the throttler permanently fell back to per-instance memory counting',
      registers: [this.registry],
    });

    // BullMQ metrics
    this.bullmqJobsTotal = new Counter<'queue' | 'status'>({
      name: 'bullmq_jobs_total',
      help: 'Total BullMQ jobs by final status',
      labelNames: ['queue', 'status'],
      registers: [this.registry],
    });

    this.bullmqActiveJobs = new Gauge<'queue'>({
      name: 'bullmq_active_jobs',
      help: 'Number of active BullMQ jobs',
      labelNames: ['queue'],
      registers: [this.registry],
    });

    this.bullmqWaitingJobs = new Gauge<'queue'>({
      name: 'bullmq_waiting_jobs',
      help: 'Number of waiting BullMQ jobs',
      labelNames: ['queue'],
      registers: [this.registry],
    });

    // SSE 长连接数。长连接不占 CPU 但持续占内存，需要单独观察水位：
    // 逼近 SSE_MAX_CONNECTIONS 时应当告警，而不是等到进程被拖爆。
    this.sseActiveConnections = new Gauge({
      name: 'sse_active_connections',
      help: 'Number of currently open SSE connections',
      registers: [this.registry],
    });

    // LLM metrics
    this.llmCallDuration = new Histogram<'role' | 'model' | 'status'>({
      name: 'llm_call_duration_seconds',
      help: 'LLM API call duration in seconds',
      labelNames: ['role', 'model', 'status'],
      buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120],
      registers: [this.registry],
    });

    this.llmTokensUsed = new Counter<'role' | 'model' | 'type'>({
      name: 'llm_tokens_used_total',
      help: 'Total LLM tokens used',
      labelNames: ['role', 'model', 'type'],
      registers: [this.registry],
    });

    this.assistantCacheAccesses = new Counter<'kind' | 'hit'>({
      name: 'assistant_cache_accesses_total',
      help: 'Assistant cache accesses by layer and hit/miss',
      labelNames: ['kind', 'hit'],
      registers: [this.registry],
    });

    // 只按固定的丢弃原因打标：带上工具名会让基数随工具数量增长，而这里要回答的
    // 问题只有一个——sidecar 响应漂移导致引用被整批丢弃时，有没有人看得见。
    this.assistantToolCitationsDropped = new Counter<'reason'>({
      name: 'assistant_tool_citations_dropped_total',
      help: 'Total assistant tool citation lists dropped before reaching the client',
      labelNames: ['reason'],
      registers: [this.registry],
    });

    // 路由来源：`llm` 是正常路径，`degraded_all_tools` 表示模型不可用/输出非法，
    // 本轮退化成"绑定全部可用工具"。后者应当是罕见的异常态 —— 持续非 0 说明路由
    // 角色没配好或熔断常开，属于必须告警的情况（2026-10-07 生产事故的口径）。
    this.assistantIntentRouting = new Counter<'source'>({
      name: 'assistant_intent_routing_total',
      help: 'Assistant per-message tool routing outcomes by source',
      labelNames: ['source'],
      registers: [this.registry],
    });

    // 工具执行与"空信封"分开计：前者回答"工具跑没跑"，后者回答"跑了但没证据"。
    // 生产事故里两者曾长时间无法区分（只能去翻 assistant_messages.used_tools）。
    // 标签只取固定枚举，不带用户/查询内容，基数可控。
    this.assistantToolExecutions = new Counter<'tool' | 'outcome'>({
      name: 'assistant_tool_executions_total',
      help: 'Assistant tool executions by tool and outcome',
      labelNames: ['tool', 'outcome'],
      registers: [this.registry],
    });

    this.assistantToolEmpty = new Counter<'reason'>({
      name: 'assistant_tool_empty_total',
      help: 'Assistant tool results that came back without evidence, by reason class',
      labelNames: ['reason'],
      registers: [this.registry],
    });

    // Proactive suggestion metrics intentionally use no user, date, or health
    // content labels so their cardinality stays bounded.
    this.suggestionRecomputeEnqueues = new Counter({
      name: 'today_suggestion_recompute_enqueue_total',
      help: 'Total proactive suggestion recompute enqueue attempts',
      registers: [this.registry],
    });

    this.suggestionRecomputeDedupes = new Counter({
      name: 'today_suggestion_recompute_dedupe_total',
      help: 'Total proactive suggestion recompute jobs coalesced',
      registers: [this.registry],
    });

    this.suggestionRecomputeDuration = new Histogram<'status'>({
      name: 'today_suggestion_recompute_duration_seconds',
      help: 'Proactive suggestion recompute duration in seconds',
      labelNames: ['status'],
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
      registers: [this.registry],
    });

    this.suggestionMaterializationReady = new Counter({
      name: 'today_suggestion_materialization_ready_total',
      help: 'Total proactive suggestion materializations marked ready',
      registers: [this.registry],
    });

    this.suggestionMaterializationFailed = new Counter({
      name: 'today_suggestion_materialization_failed_total',
      help: 'Total proactive suggestion materializations marked failed',
      registers: [this.registry],
    });

    this.suggestionStaleAge = new Histogram({
      name: 'today_suggestion_stale_age_seconds',
      help: 'Age in seconds of an observed stale suggestion materialization',
      buckets: [60, 300, 900, 1_800, 3_600, 10_800, 86_400, 604_800],
      registers: [this.registry],
    });

    // Labeled only by the fixed event name (11 values) — no userId, date or
    // health content in labels, so cardinality stays bounded.
    this.productEventEmissionFailures = new Counter<'event'>({
      name: 'product_event_emission_failure_total',
      help: 'Total server-side product event emission failures by event name',
      labelNames: ['event'],
      registers: [this.registry],
    });

    // Labeled only by the fixed audit action string — no userId, resource id
    // or metadata in labels, so cardinality stays bounded.
    this.auditLogWriteFailures = new Counter<'action'>({
      name: 'audit_log_write_failure_total',
      help: 'Total audit log write failures by action',
      labelNames: ['action'],
      registers: [this.registry],
    });

    this.ticketTriggersTotal = new Counter<'disposition'>({
      name: 'ticket_triggers_total',
      help: 'Wake-dispatch triggers by disposition',
      labelNames: ['disposition'],
      registers: [this.registry],
    });
    this.ticketEvalsTotal = new Counter<'decision'>({
      name: 'ticket_evals_total',
      help: 'Wake-dispatch Eval decisions',
      labelNames: ['decision'],
      registers: [this.registry],
    });
    this.ticketRoutedTotal = new Counter({
      name: 'ticket_routed_total',
      help: 'Triggers routed to subscribed Tickets (skipped Eval)',
      registers: [this.registry],
    });
    this.ticketAssignmentsTotal = new Counter<'kind'>({
      name: 'ticket_assignments_total',
      help: 'Assignment reports by kind',
      labelNames: ['kind'],
      registers: [this.registry],
    });
  }

  /**
   * Always registers the default collectors: the switch can be turned on later
   * via the configuration center, and registering them lazily at that point
   * would need a second bootstrap pass. The switch gates recording and the
   * `/metrics` endpoint instead.
   */
  onApplicationBootstrap(): void {
    collectDefaultMetrics({ register: this.registry });
  }

  /**
   * Returns true when metrics collection is active. The published value is
   * read per call (an in-memory snapshot lookup, no network); a change takes
   * effect on the next recorded metric and on the next `/metrics` scrape.
   */
  is_enabled(): boolean {
    const published =
      this.runtimeConfig?.getSnapshot().values[EnvKey.METRICS_ENABLED];
    return typeof published === 'boolean' ? published : this.envEnabled;
  }

  /** Returns the Prometheus exposition-format text. */
  async getMetrics(): Promise<string> {
    // Sample the throttler flag at scrape time. The storage object that flips it
    // is created during config resolution, before any provider could push into
    // this registry, so a pull keeps the two from having to know each other.
    this.throttlerStorageDegraded.set(isThrottlerStorageDegraded() ? 1 : 0);
    return this.registry.metrics();
  }

  /** Returns the content type for the Prometheus exposition format. */
  getContentType(): string {
    return this.registry.contentType;
  }

  // ── Recording methods ─────────────────────────────────────────────────────

  /**
   * Records a single HTTP request observation.
   * Called by the metrics middleware on `res.on('finish')`.
   */
  recordHttpRequest(
    method: string,
    route: string,
    status: number,
    durationSeconds: number,
  ): void {
    if (!this.is_enabled()) {
      return;
    }
    const labels = { method, route, status: String(status) };
    this.httpRequestDuration.observe(labels, durationSeconds);
    this.httpRequestsTotal.inc(labels);
  }

  /**
   * Records a single health probe observation.
   *
   * Separate from {@link recordHttpRequest} so probes never inflate the
   * `route` label: `endpoint` is a fixed enum and there is no `method`.
   * 2026-11-28 showed why dropping probes entirely is worse than the cardinality
   * it would cost — 27,806 `429`s left no trace in metrics at all.
   */
  recordHealthProbe(
    endpoint: HealthProbeEndpoint,
    status: number,
    durationSeconds: number,
  ): void {
    if (!this.is_enabled()) {
      return;
    }
    const labels = { endpoint, status: String(status) };
    this.healthProbeTotal.inc(labels);
    this.healthProbeDuration.observe(labels, durationSeconds);
  }

  /**
   * Records one Prisma query's wall-clock duration.
   *
   * `model` / `operation` are low-cardinality by construction (a bounded set of
   * Prisma models and operations). The value intentionally includes event-loop
   * queueing — see the `prisma_query_duration_seconds` help text. Read it next
   * to `nodejs_eventloop_lag_p99_seconds`: a rising query p95 with flat event
   * loop means the database is slow; both rising means the process is starved.
   */
  recordPrismaQuery(
    model: string,
    operation: string,
    durationSeconds: number,
  ): void {
    if (!this.is_enabled()) return;
    this.prismaQueryDuration.observe({ model, operation }, durationSeconds);
  }

  /**
   * Records cumulative log-shipping loss, using a `reset` counter delta so the
   * Prometheus counter stays monotonic even though the stream reports totals.
   */
  recordVictoriaLogsDrops(droppedLines: number, failedFlushes: number): void {
    if (!this.is_enabled()) return;
    this.victorialogsDroppedLines.inc(
      droppedLines - this.victorialogsDroppedSeen,
    );
    this.victorialogsDroppedSeen = droppedLines;
    if (failedFlushes > this.victorialogsFlushesSeen) {
      this.victorialogsFailedFlushes.inc(
        failedFlushes - this.victorialogsFlushesSeen,
      );
      this.victorialogsFlushesSeen = failedFlushes;
    }
  }

  /** Marks the throttler storage as degraded (per-instance counting). */
  markThrottlerStorageDegraded(): void {
    if (!this.is_enabled()) return;
    this.throttlerStorageDegraded.set(1);
  }

  /**
   * Records a BullMQ job completion or failure.
   * Called from queue service event listeners.
   */
  recordBullmqJob(queue: string, status: 'completed' | 'failed'): void {
    if (!this.is_enabled()) {
      return;
    }
    this.bullmqJobsTotal.inc({ queue, status });
  }

  /**
   * Sets the current active job count for a BullMQ queue.
   * Called from queue service event listeners.
   */
  setBullmqActiveJobs(queue: string, count: number): void {
    if (!this.is_enabled()) {
      return;
    }
    this.bullmqActiveJobs.set({ queue }, count);
  }

  /** Sets the number of currently open SSE connections. */
  setSseActiveConnections(count: number): void {
    if (!this.is_enabled()) {
      return;
    }
    this.sseActiveConnections.set(count);
  }

  /**
   * Sets the current waiting job count for a BullMQ queue.
   * Called from queue service event listeners.
   */
  setBullmqWaitingJobs(queue: string, count: number): void {
    if (!this.is_enabled()) {
      return;
    }
    this.bullmqWaitingJobs.set({ queue }, count);
  }

  /**
   * Records an LLM API call observation.
   * Called from AI service wrappers.
   */
  recordLlmCall(
    role: string,
    model: string,
    status: 'success' | 'error',
    durationSeconds: number,
  ): void {
    if (!this.is_enabled()) {
      return;
    }
    this.llmCallDuration.observe({ role, model, status }, durationSeconds);
  }

  /**
   * Records LLM token usage.
   * Called from AI service wrappers.
   */
  recordLlmTokens(
    role: string,
    model: string,
    type: 'prompt' | 'completion',
    count: number,
  ): void {
    if (!this.is_enabled()) {
      return;
    }
    this.llmTokensUsed.inc({ role, model, type }, count);
  }

  /**
   * Records an assistant cache access (node / tool / response layer).
   * Used to observe cache hit rates for the LangGraph runtime.
   */
  recordCacheAccess(kind: 'node' | 'tool' | 'response', hit: boolean): void {
    if (!this.is_enabled()) {
      return;
    }
    this.assistantCacheAccesses.inc({ kind, hit: String(hit) });
  }

  /**
   * Records a citation list dropped before it reached the client (reason only —
   * no tool name or user id, so cardinality stays bounded). 声明的语义是"漂移不该
   * 让整个查询结果作废"，但没有计数器时，其表现是"客户端永远看不到 citations 而
   * 不知道为什么"，只能在日志里翻。
   */
  recordToolCitationsDropped(reason: string): void {
    if (!this.is_enabled()) {
      return;
    }
    this.assistantToolCitationsDropped.inc({ reason });
  }

  /** 每轮消息的路由来源（正常走模型 / 降级成全开）。 */
  recordAssistantIntentRouting(source: 'llm' | 'degraded_all_tools'): void {
    if (!this.is_enabled()) return;
    this.assistantIntentRouting.inc({ source });
  }

  /** 一次工具执行的结果。`outcome` 只取固定枚举，避免标签基数失控。 */
  recordAssistantToolExecution(
    tool: string,
    outcome: 'ok' | 'timeout' | 'error',
  ): void {
    if (!this.is_enabled()) return;
    this.assistantToolExecutions.inc({ tool, outcome });
  }

  /**
   * 工具回来了但没有证据。`reason` 取固定分类而不是自由文本：
   * `empty`（确实没查到）/ `partial`（部分覆盖）/ `unavailable`（服务不可用）。
   * 后两者必须能分开看 —— 把"服务没配好"混进 empty 正是生产事故里最难查的一类。
   */
  recordAssistantToolEmpty(reason: 'empty' | 'partial' | 'unavailable'): void {
    if (!this.is_enabled()) return;
    this.assistantToolEmpty.inc({ reason });
  }

  recordSuggestionRecomputeEnqueue(): void {
    if (!this.is_enabled()) return;
    this.suggestionRecomputeEnqueues.inc();
  }

  recordSuggestionRecomputeDedupe(): void {
    if (!this.is_enabled()) return;
    this.suggestionRecomputeDedupes.inc();
  }

  recordSuggestionRecomputeDuration(
    status: 'success' | 'failed',
    durationSeconds: number,
  ): void {
    if (!this.is_enabled()) return;
    this.suggestionRecomputeDuration.observe({ status }, durationSeconds);
  }

  recordSuggestionMaterializationReady(): void {
    if (!this.is_enabled()) return;
    this.suggestionMaterializationReady.inc();
  }

  recordSuggestionMaterializationFailed(): void {
    if (!this.is_enabled()) return;
    this.suggestionMaterializationFailed.inc();
  }

  recordSuggestionStaleAge(ageSeconds: number): void {
    if (!this.is_enabled()) return;
    this.suggestionStaleAge.observe(ageSeconds);
  }

  /**
   * Records a server-side product event emission failure (event name only —
   * no userId, no event content). Called from the fire-and-forget emission
   * path in `ProductEventLogService.emitServerEvent`.
   */
  recordProductEventEmissionFailure(eventName: string): void {
    if (!this.is_enabled()) return;
    this.productEventEmissionFailures.inc({ event: eventName });
  }

  /**
   * Records an audit-log write failure (action only — no userId, resource id
   * or metadata). Called from the fire-and-forget path in
   * `AuditLogService.logFireAndForget`.
   */
  recordAuditLogWriteFailure(action: string): void {
    if (!this.is_enabled()) return;
    this.auditLogWriteFailures.inc({ action });
  }

  /** Wake Trigger disposition (queued/filtered/routed/… — fixed enum only). */
  recordTicketTrigger(disposition: string): void {
    if (!this.is_enabled()) return;
    this.ticketTriggersTotal.inc({ disposition });
  }

  /** Eval accept/ignore/stop/unavailable. */
  recordTicketEval(decision: string): void {
    if (!this.is_enabled()) return;
    this.ticketEvalsTotal.inc({ decision });
  }

  /** Subscription fan-out that skipped Eval. */
  recordTicketRouted(): void {
    if (!this.is_enabled()) return;
    this.ticketRoutedTotal.inc();
  }

  /** Assignment report kind (progress/blocked/failed/ready/dropped). */
  recordTicketAssignment(kind: string): void {
    if (!this.is_enabled()) return;
    this.ticketAssignmentsTotal.inc({ kind });
  }
}
