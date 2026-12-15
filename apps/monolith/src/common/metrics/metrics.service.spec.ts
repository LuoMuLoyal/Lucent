import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { MetricsService } from './metrics.service.js';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import type { RuntimeConfigPort } from '../../config/runtime/runtime-config.types.js';

describe('MetricsService', () => {
  let service: MetricsService;
  let configService: vi.Mocked<ConfigService>;

  function createService(
    nodeEnv: string,
    metricsEnabled?: string,
  ): MetricsService {
    const mockConfig = {
      get: vi.fn((key: string, fallback?: unknown) => {
        if (key === (EnvKey.NODE_ENV as string)) return nodeEnv;
        if (key === (EnvKey.METRICS_ENABLED as string)) return metricsEnabled;
        return fallback;
      }),
    } as unknown as vi.Mocked<ConfigService>;

    const svc = new MetricsService(mockConfig);
    svc.onApplicationBootstrap();
    return svc;
  }

  beforeEach(async () => {
    configService = {
      get: vi.fn((key: string, fallback?: unknown) => {
        if (key === (EnvKey.NODE_ENV as string)) return 'development';
        return fallback;
      }),
    } as unknown as vi.Mocked<ConfigService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MetricsService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<MetricsService>(MetricsService);
    service.onApplicationBootstrap();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('is_enabled', () => {
    it('returns true in development when METRICS_ENABLED is not "false"', () => {
      const svc = createService('development', 'true');
      expect(svc.is_enabled()).toBe(true);
    });

    it('returns false when METRICS_ENABLED is "false"', () => {
      const svc = createService('development', 'false');
      expect(svc.is_enabled()).toBe(false);
    });

    it('returns false in test environment regardless of METRICS_ENABLED', () => {
      const svc = createService('test', 'true');
      expect(svc.is_enabled()).toBe(false);
    });
  });

  describe('is_enabled with runtime-config', () => {
    it('follows the published value without restart', () => {
      const config = {
        get: vi.fn((key: string, fallback?: unknown) => {
          if (key === (EnvKey.NODE_ENV as string)) return 'development';
          if (key === (EnvKey.METRICS_ENABLED as string)) return 'true';
          return fallback;
        }),
      } as unknown as ConfigService;
      let enabled = false;
      const runtimeConfig: RuntimeConfigPort = {
        getSnapshot: () =>
          ({
            values: { [EnvKey.METRICS_ENABLED]: enabled },
            version: 'test#1',
            source: 'remote',
            revision: 'test',
            seq: 1,
          }) as unknown as ReturnType<RuntimeConfigPort['getSnapshot']>,
        getVersion: () => 'test#1',
        applyDocument: vi.fn(),
        subscribe: () => vi.fn(),
      };
      const svc = new MetricsService(config, runtimeConfig);

      expect(svc.is_enabled()).toBe(false);
      enabled = true;
      expect(svc.is_enabled()).toBe(true);
    });
  });

  describe('getMetrics', () => {
    it('returns a non-empty string containing Prometheus metric names', async () => {
      const metrics = await service.getMetrics();
      expect(typeof metrics).toBe('string');
      expect(metrics.length).toBeGreaterThan(0);
      expect(metrics).toContain('http_request_duration_seconds');
      expect(metrics).toContain('http_requests_total');
      expect(metrics).toContain('bullmq_jobs_total');
      expect(metrics).toContain('llm_call_duration_seconds');
      expect(metrics).toContain('llm_tokens_used_total');
    });

    it('includes default Node.js metrics after bootstrap', async () => {
      const metrics = await service.getMetrics();
      expect(metrics).toContain('nodejs_heap_size');
      expect(metrics).toContain('nodejs_version_info');
    });
  });

  describe('getContentType', () => {
    it('returns the Prometheus content type', () => {
      const contentType = service.getContentType();
      expect(contentType).toContain('text/plain');
      expect(contentType).toContain('version=0.0.4');
    });
  });

  describe('recordHttpRequest', () => {
    it('records an HTTP request observation', async () => {
      service.recordHttpRequest('GET', '/api/v1/health', 200, 0.012);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('http_request_duration_seconds_bucket');
      expect(metrics).toContain('http_requests_total');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordHttpRequest('GET', '/api/v1/test', 200, 0.01);
      }).not.toThrow();
    });
  });

  describe('recordHealthProbe', () => {
    it('records probe outcomes onto their own series', async () => {
      service.recordHealthProbe('ready', 429, 0.003);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('health_probe_total');
      expect(metrics).toContain('health_probe_duration_seconds');
      // The probe must not leak into the general HTTP route series.
      expect(metrics).not.toMatch(
        /http_requests_total\{[^}]*route="\/api\/v1\/health/,
      );
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordHealthProbe('live', 200, 0.001);
      }).not.toThrow();
    });
  });

  describe('recordBullmqJob', () => {
    it('records a BullMQ job completion', async () => {
      service.recordBullmqJob('lucent-mail', 'completed');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('bullmq_jobs_total');
    });

    it('records a BullMQ job failure', async () => {
      service.recordBullmqJob('export', 'failed');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('bullmq_jobs_total');
      expect(metrics).toContain('export');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordBullmqJob('lucent-mail', 'completed');
      }).not.toThrow();
    });
  });

  describe('setBullmqActiveJobs / setBullmqWaitingJobs', () => {
    it('sets active and waiting job gauges', async () => {
      service.setBullmqActiveJobs('lucent-mail', 2);
      service.setBullmqWaitingJobs('lucent-mail', 5);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('bullmq_active_jobs');
      expect(metrics).toContain('bullmq_waiting_jobs');
    });

    it('sets gauges to zero', async () => {
      service.setBullmqActiveJobs('export', 0);
      service.setBullmqWaitingJobs('export', 0);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('bullmq_active_jobs');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.setBullmqActiveJobs('lucent-mail', 2);
        svc.setBullmqWaitingJobs('lucent-mail', 5);
      }).not.toThrow();
    });
  });

  describe('recordLlmCall', () => {
    it('records an LLM call observation', async () => {
      service.recordLlmCall('analysis', 'gpt-4o', 'success', 1.234);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('llm_call_duration_seconds_bucket');
    });

    it('records an LLM error', async () => {
      service.recordLlmCall('chat', 'deepseek-chat', 'error', 5.0);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('llm_call_duration_seconds_bucket');
      expect(metrics).toContain('error');
    });

    it('records with zero duration', async () => {
      service.recordLlmCall('analysis', 'gpt-4o', 'success', 0);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('llm_call_duration_seconds_bucket');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordLlmCall('analysis', 'gpt-4o', 'success', 1.0);
      }).not.toThrow();
    });
  });

  describe('recordLlmTokens', () => {
    it('records token usage', async () => {
      service.recordLlmTokens('analysis', 'gpt-4o', 'prompt', 1500);
      service.recordLlmTokens('analysis', 'gpt-4o', 'completion', 500);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('llm_tokens_used_total');
    });

    it('records zero tokens', async () => {
      service.recordLlmTokens('chat', 'deepseek-chat', 'prompt', 0);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('llm_tokens_used_total');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordLlmTokens('analysis', 'gpt-4o', 'prompt', 100);
      }).not.toThrow();
    });
  });

  describe('proactive suggestion metrics', () => {
    it('records recompute and materialization observations without health labels', async () => {
      service.recordSuggestionRecomputeEnqueue();
      service.recordSuggestionRecomputeDedupe();
      service.recordSuggestionRecomputeDuration('success', 0.25);
      service.recordSuggestionRecomputeDuration('failed', 1.5);
      service.recordSuggestionMaterializationReady();
      service.recordSuggestionMaterializationFailed();
      service.recordSuggestionStaleAge(42);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('today_suggestion_recompute_enqueue_total');
      expect(metrics).toContain('today_suggestion_recompute_dedupe_total');
      expect(metrics).toContain(
        'today_suggestion_recompute_duration_seconds_bucket',
      );
      expect(metrics).toContain('today_suggestion_materialization_ready_total');
      expect(metrics).toContain(
        'today_suggestion_materialization_failed_total',
      );
      expect(metrics).toContain('today_suggestion_stale_age_seconds_bucket');
      expect(metrics).toContain('status="success"');
      expect(metrics).toContain('status="failed"');
      expect(metrics).not.toContain('userId');
      expect(metrics).not.toContain('localDate');
    });

    it('does not throw when proactive metrics are disabled', () => {
      const svc = createService('test', 'false');

      expect(() => {
        svc.recordSuggestionRecomputeEnqueue();
        svc.recordSuggestionRecomputeDedupe();
        svc.recordSuggestionRecomputeDuration('success', 0.25);
        svc.recordSuggestionMaterializationReady();
        svc.recordSuggestionMaterializationFailed();
        svc.recordSuggestionStaleAge(42);
      }).not.toThrow();
    });
  });

  describe('recordProductEventEmissionFailure', () => {
    it('records an emission failure labeled only by the fixed event name', async () => {
      service.recordProductEventEmissionFailure('health_event_started');
      service.recordProductEventEmissionFailure('health_event_started');
      service.recordProductEventEmissionFailure('visit_summary_share_opened');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('product_event_emission_failure_total');
      expect(metrics).toContain('event="health_event_started"');
      expect(metrics).toContain('event="visit_summary_share_opened"');
      // No user/date/health identifiers may ever leak into the labels.
      expect(metrics).not.toContain('userId');
      expect(metrics).not.toContain('localDate');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');

      expect(() => {
        svc.recordProductEventEmissionFailure('health_event_started');
      }).not.toThrow();
    });
  });

  describe('recordAuditLogWriteFailure', () => {
    it('records a write failure labeled only by the fixed audit action', async () => {
      service.recordAuditLogWriteFailure('password.change');
      service.recordAuditLogWriteFailure('password.change');
      service.recordAuditLogWriteFailure('account.delete');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('audit_log_write_failure_total');
      expect(metrics).toContain('action="password.change"');
      expect(metrics).toContain('action="account.delete"');
      // No user/resource identifiers may ever leak into the labels.
      expect(metrics).not.toContain('userId');
      expect(metrics).not.toContain('resourceId');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');

      expect(() => {
        svc.recordAuditLogWriteFailure('password.change');
      }).not.toThrow();
    });
  });

  describe('ticket wake-dispatch metrics', () => {
    it('records disposition / eval / routed / assignment with bounded labels', async () => {
      service.recordTicketTrigger('queued');
      service.recordTicketTrigger('routed');
      service.recordTicketEval('accept');
      service.recordTicketRouted();
      service.recordTicketAssignment('ready');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('ticket_triggers_total');
      expect(metrics).toContain('disposition="queued"');
      expect(metrics).toContain('ticket_evals_total');
      expect(metrics).toContain('decision="accept"');
      expect(metrics).toContain('ticket_routed_total');
      expect(metrics).toContain('ticket_assignments_total');
      expect(metrics).toContain('kind="ready"');
      expect(metrics).not.toContain('userId');
    });
  });

  describe('recordToolCitationsDropped', () => {
    it('records a dropped citation list labeled only by reason', async () => {
      service.recordToolCitationsDropped('schema_mismatch');

      const metrics = await service.getMetrics();
      expect(metrics).toContain('assistant_tool_citations_dropped_total');
      expect(metrics).toContain('reason="schema_mismatch"');
      // No tool name or user id may leak into the labels.
      expect(metrics).not.toContain('userId');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');

      expect(() => {
        svc.recordToolCitationsDropped('schema_mismatch');
      }).not.toThrow();
    });
  });

  // ── Observability self-monitoring (2026-11-28 follow-up) ────────────────
  //
  // These metrics exist so the *observability stack itself* degrading is
  // alertable: log loss and throttler fallback both happen while the process is
  // unhealthy, i.e. exactly when the absence of a signal is most misleading.
  describe('observability self-monitoring', () => {
    it('exposes log-shipping loss counters', async () => {
      service.recordVictoriaLogsDrops(3, 1);

      const metrics = await service.getMetrics();
      expect(metrics).toContain('victorialogs_dropped_lines_total');
      expect(metrics).toContain('victorialogs_failed_flushes_total');
    });

    it('converts cumulative totals into monotonic increments', async () => {
      service.recordVictoriaLogsDrops(5, 1);
      // Reporting the running total again must not double-count.
      service.recordVictoriaLogsDrops(5, 1);
      service.recordVictoriaLogsDrops(8, 2);

      const metrics = await service.getMetrics();
      const dropped = /victorialogs_dropped_lines_total (\d+)/.exec(metrics);
      expect(Number(dropped?.[1])).toBe(8);
    });

    it('exposes the throttler degraded gauge', async () => {
      const metrics = await service.getMetrics();
      expect(metrics).toContain('throttler_storage_degraded');
    });

    it('does not throw when disabled', () => {
      const svc = createService('test', 'false');
      expect(() => {
        svc.recordVictoriaLogsDrops(1, 1);
        svc.markThrottlerStorageDegraded();
      }).not.toThrow();
    });
  });
});
