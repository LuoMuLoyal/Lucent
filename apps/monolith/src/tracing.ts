/**
 * OpenTelemetry SDK 初始化（副作用模块，最终 `export {}`）。
 *
 * 必须是 main.ts 的第一个 import —— OTel 必须在任何其他模块（HTTP 客户端、
 * 数据库驱动等）被加载之前完成 SDK 注册与自动插桩，否则已加载的库无法被
 * 自动插桩捕获。
 *
 * **默认开启**：仅当 `OTEL_ENABLED === 'false'` 时才不启动 SDK。默认值在
 * `environment.validation.ts` 里同样是 `'true'`，两处必须一致（本模块在
 * ConfigModule 之前运行，读裸 `process.env`，看不到 zod 默认值）。
 *
 * 启用后 HTTP/DB/Redis/Prisma 请求自动产生 span，经 OTLP HTTP 上报至
 * OTEL_EXPORTER_OTLP_ENDPOINT。**该地址一律指向本机 OTel Collector**
 * （`monitoring/otel-collector/`），不再指向任何一个具体后端：后端（OpenObserve /
 * VictoriaTraces / …）只由 Collector 的 exporter 决定，切换后端不碰应用代码、不重启
 * 业务进程。这是「单一接缝」的落点 —— 本模块与 `configuration()` 之外的地方都不应
 * 出现后端主机名。
 * 采样由 OTel 标准环境变量 `OTEL_TRACES_SAMPLER` / `OTEL_TRACES_SAMPLER_ARG`
 * 控制（NodeSDK 未显式传 `sampler` 时调用 `createSamplerFromEnv()`），
 * 用作 Prisma query span 的体积过滤手段。
 *
 * **资源属性（Semantic Conventions）**：`service.name` / `service.version` /
 * `deployment.environment.name` 显式写进 resource，而不是靠 SDK 默认值。
 * 缺 `service.name` 时平台侧会退化成 `unknown_service:node`，服务过滤与归组静默失效；
 * 缺 `deployment.environment.name` 时 staging 流量混进生产统计。两者都不报错。
 * 见 `OBSERVABILITY_RESOURCE_ATTRIBUTES`。
 *
 * 导出前还会经过 `FilteringSpanProcessor`：BullMQ 的轮询/清理 root trace 与
 * `/metrics`、健康探针抓取一律丢弃。2026-11-30 的链路审计显示，抽样 1000 条
 * trace 里只有 20 个 HTTP span 且全是抓取器，而 388 个是
 * `moveStalledJobsToWait`——业务请求的链路被后台噪声彻底淹没。过滤器只作用于
 * **root** span，真实请求 trace 内部的 span 一条不动。
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import type { SpanProcessor } from '@opentelemetry/sdk-trace-base';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import { FilteringSpanProcessor } from './common/llm/tracing/filtering-span-processor.js';
import { resolveTracesEndpoint } from './config/env/observability.endpoint.js';
import { collectResourceAttributes } from './config/env/observability.resource.js';
import { getEnvFilePaths } from './config/env/env-file-paths.js';

// ESM equivalent of `__dirname` — this module is the first import of
// `main.ts` and must not rely on CJS globals.
const thisDir = dirname(fileURLToPath(import.meta.url));

/**
 * Loads the same environment files that ConfigModule will use later during
 * bootstrap. This module runs before Nest creates ConfigModule, so the OTel
 * enablement flag must be available here rather than only after Nest starts.
 * Existing process environment variables keep precedence over dotenv files.
 *
 * Resolves env files relative to `thisDir` (project root in both dev `src/`
 * and built `dist/`), so tracing works regardless of the process working
 * directory (PM2 / systemd / Docker).
 */
function loadTracingEnvironment(): void {
  for (const envFilePath of getEnvFilePaths()) {
    loadDotenv({
      path: join(thisDir, '..', envFilePath),
      override: false,
    });
  }
}

loadTracingEnvironment();

/**
 * Whether the OTel SDK should start. **Default on**: only an explicit
 * `OTEL_ENABLED=false` disables it. The matching default lives in
 * `environment.validation.ts` (`z.enum(['true','false']).default('true')`);
 * keep the two in lockstep.
 */
const enabled = process.env['OTEL_ENABLED'] !== 'false';

/**
 * Whether to attach the Langfuse span processor.
 *
 * Langfuse is an **additional** OTel sink beside the OTLP exporter above, not
 * a replacement: both span processors see every span and each decides what to
 * keep. `LangfuseSpanProcessor` applies its own default filter (Langfuse SDK
 * spans, spans carrying `gen_ai.*` attributes, and known LLM instrumentation
 * scopes), so the Prisma/HTTP/Redis traffic that dominates this process stays
 * out — only LLM work reaches Langfuse.
 *
 * Gated on `LANGFUSE_ENABLED` **and** both keys: without credentials every
 * span would take a round trip that is guaranteed to fail. Default off, see
 * `environment.validation.ts` (which must stay in lockstep with this module —
 * this runs before ConfigModule and reads the bare `process.env`).
 */
const langfuseEnabled =
  process.env['LANGFUSE_ENABLED'] === 'true' &&
  process.env['LANGFUSE_PUBLIC_KEY'] != null &&
  process.env['LANGFUSE_PUBLIC_KEY'] !== '' &&
  process.env['LANGFUSE_SECRET_KEY'] != null &&
  process.env['LANGFUSE_SECRET_KEY'] !== '';

function buildLangfuseProcessor(): SpanProcessor {
  const baseUrl = process.env['LANGFUSE_BASE_URL'];
  return new LangfuseSpanProcessor({
    // `langfuseEnabled` guarantees both keys are non-empty here; re-reading
    // the env gives a narrowed `string | undefined`, so fall back to '' to
    // satisfy `exactOptionalPropertyTypes` without a cast.
    publicKey: process.env['LANGFUSE_PUBLIC_KEY'] ?? '',
    secretKey: process.env['LANGFUSE_SECRET_KEY'] ?? '',
    ...(baseUrl != null && baseUrl !== '' ? { baseUrl } : {}),
    // Tags every trace with the deployment it came from, so a staging run is
    // never mistaken for production in the Cloud UI.
    environment: process.env['NODE_ENV'] ?? 'development',
  });
}

if (enabled) {
  // Both sinks are registered as explicit span processors rather than one via
  // `traceExporter` and the other via `spanProcessors`: NodeSDK resolves those
  // options with an if/else chain (`build/src/sdk.js`), so supplying
  // `spanProcessors` would silently discard the `traceExporter` and cut the
  // Jaeger/VictoriaTraces pipeline. Building the OTLP batch processor here
  // keeps both paths alive regardless of whether Langfuse is enabled.
  const spanProcessors: SpanProcessor[] = [
    new FilteringSpanProcessor(
      new BatchSpanProcessor(
        new OTLPTraceExporter({
          // 归一化见 `resolveTracesEndpoint`：基地址自动补 `/v1/traces`，
          // 已是完整路径（迁移期的 VictoriaTraces）则原样使用。
          url: resolveTracesEndpoint(
            process.env['OTEL_EXPORTER_OTLP_ENDPOINT'],
          ),
        }),
      ),
    ),
  ];
  if (langfuseEnabled) {
    spanProcessors.push(buildLangfuseProcessor());
  }

  const sdk = new NodeSDK({
    // 资源属性来自 `collectResourceAttributes`（见该文件：为什么必须显式给
    // `service.name` 与 `deployment.environment.name`）。不写死字面量——服务名要
    // 能被 `OTEL_SERVICE_NAME` 覆盖，版本号要是构建期注入的 git SHA。
    resource: resourceFromAttributes(collectResourceAttributes()),
    // `PrismaInstrumentation` must be registered before the Prisma Client is
    // first instantiated — this module is main.ts's first import, so that
    // holds. Sampler selection stays with the OTel standard env vars
    // (`OTEL_TRACES_SAMPLER`), which NodeSDK reads via `createSamplerFromEnv()`.
    instrumentations: [
      getNodeAutoInstrumentations(),
      new PrismaInstrumentation(),
    ],
    spanProcessors,
  });

  sdk.start();

  const shutdown = () => {
    void sdk.shutdown();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

export {};
