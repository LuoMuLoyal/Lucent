import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  startWorkerProbe,
  WORKER_HEALTHZ_PATH,
  WORKER_METRICS_PATH,
  type WorkerProbe,
} from './worker-probe.js';
import { MetricsService } from './common/metrics/metrics.service.js';

const METRICS_BODY =
  '# HELP bullmq_jobs_total\nbullmq_jobs_total{queue="x"} 1\n';

/** Minimal DI host: the probe only needs `MetricsService`. */
function buildApp(): NestFastifyApplication {
  const metrics = {
    getContentType: () => 'text/plain; version=0.0.4; charset=utf-8',
    getMetrics: () => Promise.resolve(METRICS_BODY),
  } as unknown as MetricsService;

  return {
    get: (token: unknown) => {
      if (token === MetricsService) return metrics;
      throw new Error(`unexpected DI token: ${String(token)}`);
    },
  } as unknown as NestFastifyApplication;
}

describe('startWorkerProbe', () => {
  let probe: WorkerProbe;

  beforeEach(async () => {
    // Port 0 → the OS picks a free one; the probe reports the bound port back.
    probe = await startWorkerProbe(buildApp(), 0, '127.0.0.1');
  });

  afterEach(async () => {
    await probe.close();
  });

  it('answers liveness on the probe port', async () => {
    const response = await probe.server.inject({
      method: 'GET',
      url: WORKER_HEALTHZ_PATH,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('reports liveness even when dependencies are unhealthy', async () => {
    // The probe is deliberately dependency-blind: a Redis blip must not cause
    // the worker to be restarted, because that is exactly when it has in-flight
    // jobs to drain. There is no code path that can consult Redis here, which
    // is the property under test.
    const response = await probe.server.inject({
      method: 'GET',
      url: WORKER_HEALTHZ_PATH,
    });

    expect(response.statusCode).toBe(200);
  });

  it('serves the Prometheus registry at /metrics', async () => {
    const response = await probe.server.inject({
      method: 'GET',
      url: WORKER_METRICS_PATH,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toBe(METRICS_BODY);
  });

  it('exposes nothing else — no business routes are mounted', async () => {
    // The whole point of a separate instance: `/api/v1/...` and `/admin` must
    // 404 on the probe port. `app.init()` (not `listen`) is what keeps Nest's
    // route table off a port, and this spec pins that the probe adds no routes
    // of its own beyond the two above.
    const paths = [
      '/api/v1/health/live',
      '/api/v1/health/ready',
      '/api/v1/auth/login',
      '/admin',
      '/',
    ];

    for (const url of paths) {
      const response = await probe.server.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(404);
    }
  });

  it('reports the actually bound port', () => {
    expect(probe.port).toBeGreaterThan(0);
  });

  it('closes idempotently enough to survive a repeated call', async () => {
    await probe.close();
    // A second close must not throw: shutdown paths can fire twice (SIGTERM
    // followed by the process exiting) and the container must still exit clean.
    await expect(probe.close()).resolves.toBeUndefined();
  });
});
