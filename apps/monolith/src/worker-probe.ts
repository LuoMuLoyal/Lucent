/**
 * Internal probe surface for the `worker` role (`WORKER_MODE=worker`).
 *
 * The worker process is a **pure consumer**: it runs the same module graph as
 * the api process (so every dependency, lifecycle hook and queue processor is
 * wired identically), but it must not expose business HTTP. Two things follow:
 *
 * - `main.ts` calls `app.init()` instead of `app.listen()`: initialisation and
 *   `onModuleInit` run, the BullMQ workers start consuming, and **no Nest route
 *   is bound to a port**. Mounting the full route table on the probe port would
 *   hand every container on the compose network an unauthenticated copy of
 *   `/api/v1/*` and `/admin`.
 * - This module owns a *separate* Fastify instance with exactly two routes.
 *
 * ## Why `/metrics` has no Basic Auth here
 *
 * `setupApp` guards the api process's `/metrics` with Basic Auth because that
 * port is published to the internet. The probe port is not: it is reachable
 * only from the compose network (and from the monitoring host, whose source IP
 * is whitelisted in the security group). Adding a second credential store for a
 * non-public port would be theatre — the meaningful control is *which IPs can
 * reach the port*, and that lives in the security group. The api process keeps
 * its auth unchanged.
 *
 * ## Why the healthcheck is not `kill -0 1`
 *
 * PID 1 in the image is `tini`. If node dies, the container exits on its own, so
 * `kill -0 1` succeeds forever and proves nothing. The probe route is the only
 * signal that the consuming loop's host process is actually answering.
 */

import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { MetricsService } from './common/metrics/metrics.service.js';

/** Route the container healthcheck and the load balancer poll. */
export const WORKER_HEALTHZ_PATH = '/healthz';

/** Route the Prometheus scraper polls for consumer-side counters. */
export const WORKER_METRICS_PATH = '/metrics';

export interface WorkerProbe {
  /** The listening instance, exposed for tests and for shutdown. */
  server: FastifyInstance;
  /** Actual bound port (useful when `port: 0` is requested in a spec). */
  port: number;
  /** Closes the probe. Idempotent. */
  close: () => Promise<void>;
}

/**
 * Starts the probe surface for a worker-mode application.
 *
 * `app` must already be initialised (`await app.init()`): this only reads the
 * `MetricsService` out of the DI graph, and the metrics registry is populated
 * during bootstrap.
 *
 * @param host Interface to bind. Defaults to `0.0.0.0` so the compose network
 *             can reach it; the port itself is never published publicly.
 */
export async function startWorkerProbe(
  app: NestFastifyApplication,
  port: number,
  host = '0.0.0.0',
): Promise<WorkerProbe> {
  const logger = new Logger('WorkerProbe');
  const metricsService = app.get(MetricsService);

  const server = Fastify({ logger: false });

  server.get(WORKER_HEALTHZ_PATH, async (_request, reply) => {
    // Liveness only: this answers "is the process serving its loop", never
    // "are Redis/Postgres healthy". Dependency state is the api process's
    // /health/ready concern, and turning a Redis blip into a worker restart
    // would only lose the in-flight jobs the worker is here to drain.
    return reply.type('application/json; charset=utf-8').send({ status: 'ok' });
  });

  server.get(WORKER_METRICS_PATH, async (_request, reply) => {
    return reply
      .type(metricsService.getContentType())
      .send(await metricsService.getMetrics());
  });

  await server.listen({ port, host });
  const address = server.server.address();
  const boundPort =
    typeof address === 'object' && address ? address.port : port;
  logger.log(`Worker probe listening on http://${host}:${String(boundPort)}`);

  return {
    server,
    port: boundPort,
    close: async () => {
      await server.close();
    },
  };
}
