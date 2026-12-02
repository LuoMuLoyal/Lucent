import './tracing.js';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { setupApp } from './setup-app.js';
import { ConfigKey } from './config/env/config-keys.enum.js';
import { EnvKey } from './config/env/env-keys.enum.js';
import { registerAdminConsole } from './admin-console/setup.js';
import { currentWorkerMode } from './common/queue/worker-role.js';
import { startWorkerProbe } from './worker-probe.js';

/**
 * Builds the Nest application. Shared by both roles on purpose: the worker must
 * wire the **same** module graph (Prisma, Redis, every queue's processor, every
 * `onModuleInit`), otherwise it would silently skip dependencies and fail only
 * on the first job it picks up.
 */
async function createApp(): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      trustProxy: process.env[EnvKey.TRUST_PROXY] === 'true',
    }),
    // bodyParser: false — the JSON content-type parser is registered manually
    // in setupApp() so an absent body is accepted and malformed JSON maps to a
    // 400 Problem Details response instead of a 500.
    //
    // routeConflictPolicy (v12): fail fast on duplicate route declarations
    // and warn when a route silently shadows a more specific one.
    {
      bufferLogs: true,
      bodyParser: false,
      routeConflictPolicy: { duplicate: 'error', shadow: 'warn' },
    },
  );
  // Substitute pino for Nest's built-in logger. Every `new Logger(X.name)`
  // in the codebase then emits through pino without changing its call sites.
  app.useLogger(app.get(Logger));
  return app;
}

async function bootstrap() {
  // `WORKER_MODE` is a bootstrap key (decided before Nest exists, immutable for
  // the process lifetime), so it is read from `process.env` here rather than
  // from ConfigService — which is only available after `createApp()`.
  const mode = currentWorkerMode();

  const app = await createApp();
  const configService = app.get(ConfigService);

  if (mode === 'worker') {
    await bootstrapWorker(app, configService);
    return;
  }

  await setupApp(app, configService);
  await registerAdminConsole(app, configService);
  app.enableShutdownHooks();

  const host = configService.getOrThrow<string>(`${ConfigKey.App}.host`);
  const port = configService.getOrThrow<number>(`${ConfigKey.App}.port`);
  await app.listen(port, host);
}

/**
 * Worker role: consume queues, serve no business HTTP.
 *
 * `app.init()` (not `listen`) runs the whole lifecycle — every `onModuleInit`
 * fires, so BullMQ workers start pulling jobs and the cron scheduler registers —
 * while binding **no** Nest route to a port. The only listener is the probe
 * surface in `worker-probe.ts`.
 *
 * `setupApp` is deliberately skipped: it installs the HTTP stack (helmet,
 * compression, cookies, CORS, body parser, metrics hooks, global pipes/filters)
 * and calls `setGlobalPrefix`/`enableVersioning`, all of which exist to shape
 * requests that this process never receives. `registerAdminConsole` is skipped
 * for the same reason — `/admin` is an HTTP surface.
 */
async function bootstrapWorker(
  app: NestFastifyApplication,
  configService: ConfigService,
): Promise<void> {
  await app.init();

  const probePort = configService.getOrThrow<number>(EnvKey.WORKER_PROBE_PORT);
  const probe = await startWorkerProbe(app, probePort);

  // Release the probe port before the DI graph tears down, so a container that
  // restarts into the same network never finds the port still bound. `once`
  // keeps the handler from firing on a second `close()` call.
  app.enableShutdownHooks();

  const dispose = async (): Promise<void> => {
    await probe.close();
  };
  process.once('SIGTERM', () => {
    void dispose();
  });
  process.once('SIGINT', () => {
    void dispose();
  });
}

void bootstrap();
