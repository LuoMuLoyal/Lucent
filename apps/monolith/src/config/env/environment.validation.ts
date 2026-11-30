import { z } from 'zod';
import type { core } from 'zod';
import { EnvKey } from './env-keys.enum.js';
import { DEFAULT_SERVICE_NAME } from './observability.resource.js';
import type { RuntimeFieldSpec } from '../runtime/schema/field-spec.js';
import {
  RUNTIME_CONFIG_FIELDS,
  RUNTIME_CONFIG_KEYS,
} from '../runtime/runtime-config.schema.js';
import {
  LIGHTRAG_DEFAULT_BASE_URL,
  LIGHTRAG_DEFAULT_GRAPH_SOURCES,
  LIGHTRAG_DEFAULT_TIMEOUT_MS,
  LIGHTRAG_GRAPH_DEFAULT_TIMEOUT_MS,
  MEM0_DEFAULT_BASE_URL,
  MEM0_DEFAULT_TIMEOUT_MS,
  SEMANTICA_DEFAULT_BASE_URL,
  SEMANTICA_DEFAULT_TIMEOUT_MS,
} from './sidecar-defaults.js';

/**
 * Supported runtime environments.
 */
export const NodeEnvironment = {
  Development: 'development',
  Test: 'test',
  Production: 'production',
} as const;

export type NodeEnvironment =
  (typeof NodeEnvironment)[keyof typeof NodeEnvironment];

// ── Shared building blocks ──────────────────────────────────────────

const optionalString = z.string().optional();
const optionalUri = z.url().optional();
const optionalEmptyUri = z.union([z.literal(''), z.url()]).optional();

/**
 * Semantic reasoning-mode for the LLM roles (`AI_THINKING` and its
 * per-role overrides). Kept distinct from the generic string primitives so a
 * typo like `disable` fails at startup instead of silently falling back to
 * `auto` and leaving the operator convinced the switch is on.
 */
const thinkingModeSchema = z.enum(['auto', 'enabled', 'disabled']);
const optionalThinkingMode = z
  .union([thinkingModeSchema, z.literal('')])
  .optional()
  .transform((value) => (value === '' || value == null ? undefined : value));

const postgresUrl = z
  .string()
  .refine(
    (v) => v.startsWith('postgres://') || v.startsWith('postgresql://'),
    'must be a postgres or postgresql URL',
  )
  .optional();

const redisUrl = z
  .string()
  .refine(
    (v) => v.startsWith('redis://') || v.startsWith('rediss://'),
    'must be a redis or rediss URL',
  )
  .optional();

/**
 * AMQP broker for cross-service events. Optional on purpose: with no URL the
 * RabbitMQ transport stays disabled and in-process delivery is unaffected,
 * mirroring how `REDIS_URL` gates BullMQ.
 */
const rabbitMqUrl = z
  .string()
  .refine(
    (v) => v.startsWith('amqp://') || v.startsWith('amqps://'),
    'must be an amqp or amqps URL',
  )
  .optional();

const httpUrl = z
  .union([
    z.literal(''),
    z
      .string()
      .refine(
        (v) => v.startsWith('http://') || v.startsWith('https://'),
        'must be an http or https URL',
      ),
  ])
  .optional();

// ── Schema ──────────────────────────────────────────────────────────
//
// This schema is the single source of truth for every environment key:
// type coercion (z.coerce), validation, and — for non-sensitive keys —
// the runtime default via `.default()`. Sensitive values stay in
// `process.env` / `.env.*` and are validated without defaults.
//
// `ConfigModule.forRoot({ validationSchema: validatedEnvSchema })` runs
// this schema at startup; @nestjs/config writes the validated result
// (including applied defaults) back into `process.env`, so config
// services and business consumers read defaults through
// `configService.get(EnvKey.X)` with no inline fallback needed.
//
// Keys that might still appear in .env are allowed as optional strings —
// they are ignored by the application and will be removed in Phase 3.

const envSchema = z.object({
  // ── Start selectors (read before Nest/ConfigService) ────────────
  [EnvKey.NODE_ENV]: z
    .enum([
      NodeEnvironment.Development,
      NodeEnvironment.Test,
      NodeEnvironment.Production,
    ])
    .default(NodeEnvironment.Development),
  [EnvKey.TRUST_PROXY]: z.enum(['true', 'false']).optional(),
  // 进程角色。缺省 `full` 保持单进程行为，因此本开关对本地开发与 e2e 完全透明。
  // 读取点在 `main.ts`（早于 ConfigService），但仍在此校验：一个拼错的
  // `WORKER_MODE=woker` 会让进程以 `full` 启动并在 api 里消费队列 —— 那是最难
  // 察觉的故障形态，必须在启动期直接拒绝。
  [EnvKey.WORKER_MODE]: z
    .enum(['full', 'api', 'worker'])
    .optional()
    .transform((value) => value ?? 'full'),
  [EnvKey.WORKER_PROBE_PORT]: z.coerce
    .number()
    .int()
    .min(1)
    .max(65_535)
    .default(3001),
  [EnvKey.OPENAPI_EXPORT_SKIP_DB_CONNECT]: z.enum(['true', 'false']).optional(),
  [EnvKey.OPENAPI_EXPORT_SKIP_REDIS]: z.enum(['true', 'false']).optional(),
  [EnvKey.OTEL_ENABLED]: z.enum(['true', 'false']).default('true'),
  // 一律指向**本机 OTel Collector** 的基地址（`http://<collector>:4318`），
  // 不指向任何具体后端：后端只由 Collector 的 exporter 决定。也给完整 URL（以
  // `/v1/traces` 结尾）留了口子，那是增量迁移期指向非标准后端时的写法，见
  // `observability.endpoint.ts` 的 `resolveTracesEndpoint`。
  [EnvKey.OTEL_EXPORTER_OTLP_ENDPOINT]: optionalEmptyUri,
  // service.name 的取值。缺省时回落 `lucent-monolith`（见
  // `observability.resource.ts`）。刻意在这里补齐默认值，好让运行时配置快照
  // （rnacos）能显示"当前生效的是哪个服务名"，而不是留下一片空白。
  [EnvKey.OTEL_SERVICE_NAME]: z.string().min(1).default(DEFAULT_SERVICE_NAME),
  // OTel 标准的资源属性补充（`k=v,k=v`）。用它注入 deployment.environment.name
  // 与 service.version（构建期 git SHA 之类）。空串允许 —— 不设置是正常形态。
  [EnvKey.OTEL_RESOURCE_ATTRIBUTES]: z.string().optional(),
  // 采样器由 OTel 标准环境变量控制，`tracing.ts` 不传 `sampler` 时
  // NodeSDK 会走 `createSamplerFromEnv()` 读取这两项，因此无需改代码。
  // 取值与 OTel 规范一致（`specification/sdk-environment-variables.md`）。
  [EnvKey.OTEL_TRACES_SAMPLER]: z
    .enum([
      'always_on',
      'always_off',
      'traceidratio',
      'parentbased_always_on',
      'parentbased_always_off',
      'parentbased_traceidratio',
    ])
    .optional(),
  // 仅当 sampler 为 `traceidratio` / `parentbased_traceidratio` 时生效。
  // 写成字符串再 coerce：环境变量天然是字符串，直接 `z.number()` 会永远校验失败。
  [EnvKey.OTEL_TRACES_SAMPLER_ARG]: z.coerce.number().min(0).max(1).optional(),
  // Langfuse 是**独立的** LLM trace 出口，与上面的 OTLP/Jaeger 链路并行：
  // `CallbackHandler` + `LangfuseSpanProcessor` 自带 exporter，不受
  // `OTEL_TRACES_SAMPLER` 管，也不会把现有 trace 后端换掉。
  // 默认关闭（与 `OTEL_ENABLED` 的默认开启相反）：没有 Cloud 凭据时开启只会
  // 让每个 span 走一遍注定失败的导出，所以必须有 key 才生效。
  [EnvKey.LANGFUSE_ENABLED]: z.enum(['true', 'false']).default('false'),
  [EnvKey.LANGFUSE_PUBLIC_KEY]: z.string().optional(),
  [EnvKey.LANGFUSE_SECRET_KEY]: z.string().optional(),
  // Cloud 区域：EU `https://cloud.langfuse.com`、US `https://us.cloud.langfuse.com`、
  // JP `https://jp.cloud.langfuse.com`。留空时 SDK 自己回落 EU。
  [EnvKey.LANGFUSE_BASE_URL]: optionalEmptyUri,
  [EnvKey.VICTORIALOGS_URL]: optionalEmptyUri,

  // ── App (non-sensitive, defaults below) ─────────────────────────
  [EnvKey.HOST]: z.string().default('0.0.0.0'),
  [EnvKey.PORT]: z.coerce.number().int().min(1).default(3000),
  [EnvKey.CORS_ORIGIN]: z.string().default(''),
  [EnvKey.PUBLIC_BASE_URL]: z.string().default('http://localhost:3000'),

  // ── Logging / observability (non-sensitive, defaults below) ────
  // 刻意**不给默认值**:默认级别由环境决定(development=debug / test=error /
  // production=info),解析在 `src/common/logger/logger.config.ts` 的 resolveLevel。
  // 这里若写死 `.default('debug')`,校验结果会先于该解析生效,把三种环境的日志
  // 级别一起压成 debug —— 生产的 info 与测试的 error 都再也轮不到。
  [EnvKey.LOG_LEVEL]: z
    .enum(['error', 'warn', 'info', 'debug', 'verbose'])
    .optional(),
  // 同上,刻意**不给默认值**:未设置时由环境决定格式(development=pretty,
  // 其余=json),解析在 `logger.config.ts`。写死 `.default('pretty')` 会把
  // 生产的 json 输出压成 pretty,直接影响日志采集。
  [EnvKey.LOG_FORMAT]: z.enum(['pretty', 'json']).optional(),
  [EnvKey.SLOW_REQUEST_THRESHOLD_MS]: z.coerce
    .number()
    .int()
    .min(10)
    .default(2000),
  [EnvKey.SLOW_QUERY_THRESHOLD_MS]: z.coerce
    .number()
    .int()
    .min(10)
    .default(500),
  [EnvKey.METRICS_ENABLED]: z.enum(['true', 'false']).default('true'),
  // Rate-limit baseline. Bounds mirror the runtime-config ops schema so a
  // value rejected at runtime is also rejected at startup.
  [EnvKey.THROTTLE_TTL_MS]: z.coerce
    .number()
    .int()
    .min(1_000)
    .max(3_600_000)
    .default(60_000),
  [EnvKey.THROTTLE_LIMIT]: z.coerce
    .number()
    .int()
    .min(1)
    .max(1_000)
    .default(100),
  // 压测开关：整体跳过限流守卫。**仅用于压测/故障演练环境**，默认为 false，
  // 生产必须留空。与上面的 TTL/LIMIT 是两回事：那两个只调窗口与配额，这个直接
  // 把守卫短路，故不受 schema 上下限约束。
  [EnvKey.THROTTLE_DISABLED]: z.enum(['true', 'false']).default('false'),
  // SSE 长连接并发上限。长连接不占 CPU 但持续占内存，无上限时单机可被拖爆
  // （每条连接持有 response 缓冲与流上下文）。上限按实例计。
  [EnvKey.SSE_MAX_CONNECTIONS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(500),
  [EnvKey.SSE_MAX_CONNECTIONS_PER_USER]: z.coerce
    .number()
    .int()
    .min(1)
    .max(1_000)
    .default(3),

  // ── Database / Redis (sensitive, in .env) ────────────────────────
  [EnvKey.DATABASE_URL]: postgresUrl,
  // PostgreSQL identifier rules; the checkpointer quotes it, but rejecting a
  // malformed name here keeps a typo from silently creating a stray schema.
  [EnvKey.LANGGRAPH_CHECKPOINTER_SCHEMA]: z
    .string()
    .regex(/^[a-z_][a-z0-9_]*$/, 'validation.field.invalid')
    .default('langgraph'),
  [EnvKey.REDIS_URL]: redisUrl,
  // Sentinel 地址表：非空即启用 Sentinel 连接模式（此时 REDIS_URL 可留空）。
  // 每项形如 `host:port`，逗号分隔。
  [EnvKey.REDIS_SENTINELS]: z
    .string()
    .refine(
      (v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
          .every((s) => /^[^:\s]+(:\d{1,5})?$/.test(s)),
      'must be a comma-separated list of host[:port]',
    )
    .optional(),
  [EnvKey.REDIS_MASTER_NAME]: z.string().min(1).optional(),
  [EnvKey.REDIS_PASSWORD]: z.string().optional(),
  [EnvKey.REDIS_SENTINEL_PASSWORD]: z.string().optional(),
  [EnvKey.RABBITMQ_URL]: rabbitMqUrl,
  // Must be a *topic* exchange: routing keys are `<domain>.<action>`.
  [EnvKey.RABBITMQ_EXCHANGE]: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]*$/, 'validation.field.invalid')
    .default('lucent.events'),
  [EnvKey.RABBITMQ_CONFIRM_TIMEOUT_SECONDS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(60)
    .default(10),

  // ── JWT (secrets in .env; TTLs non-sensitive with defaults) ─────
  [EnvKey.JWT_ACCESS_SECRET]: z.string().min(32),
  [EnvKey.JWT_REFRESH_SECRET]: z.string().min(32),
  [EnvKey.JWT_ACCESS_TTL]: z.string().default('7200'),
  [EnvKey.JWT_REFRESH_TTL]: z.string().default('2592000'),
  [EnvKey.JWT_ISSUER]: z.string().default('lucent-api'),
  [EnvKey.JWT_AUDIENCE]: z.string().default('luminous-app'),

  // ── Admin console (static SPA mount) ─────────────────────────────
  // 管理控制台 SPA:由后端同源挂载在 /admin。默认开启;设为 'false' 时不注册任何
  // 静态路由(完全托付给外部 Web 服务器)。ADMIN_CONSOLE_DIR 用于指向仓库外的
  // 构建产物,未设置时按仓库内 admin/dist 解析。
  [EnvKey.ADMIN_CONSOLE_ENABLED]: z.enum(['true', 'false']).default('true'),
  [EnvKey.ADMIN_CONSOLE_DIR]: optionalString,

  // ── AI provider (secrets in .env; base URL/model also via env) ────
  // The base URLs use `optionalEmptyUri`: every env file ships the whole AI
  // block with blank values, and blank is the intended "role not configured"
  // state. A present-but-blank value still reaches the schema as *present*, so
  // plain `z.url()` would reject the shipped template. The "all keys in a role
  // group are set, or none are" rule lives in the superRefine below.
  [EnvKey.AI_PROVIDER]: z.enum(['openai-compatible', '']).optional(),
  [EnvKey.AI_ANALYSIS_API_KEY]: optionalString,
  [EnvKey.AI_ANALYSIS_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_ANALYSIS_MODEL]: optionalString,
  [EnvKey.AI_VISION_API_KEY]: optionalString,
  [EnvKey.AI_VISION_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_VISION_MODEL]: optionalString,
  [EnvKey.AI_LANGUAGE_API_KEY]: optionalString,
  [EnvKey.AI_LANGUAGE_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_LANGUAGE_MODEL]: optionalString,
  [EnvKey.AI_CHAT_API_KEY]: optionalString,
  [EnvKey.AI_CHAT_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_CHAT_MODEL]: optionalString,
  [EnvKey.AI_CHAT_COMPRESSION_API_KEY]: optionalString,
  [EnvKey.AI_CHAT_COMPRESSION_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_CHAT_COMPRESSION_MODEL]: optionalString,
  [EnvKey.AI_EMBEDDING_API_KEY]: optionalString,
  [EnvKey.AI_EMBEDDING_BASE_URL]: optionalEmptyUri,
  [EnvKey.AI_EMBEDDING_MODEL]: optionalString,
  [EnvKey.AI_EMBEDDING_DIMENSION]: z.coerce
    .number()
    .int()
    .min(1)
    .max(4096)
    .default(1536),
  [EnvKey.AI_SAFETY_FORBIDDEN_PATTERNS]: optionalString,
  // Semantic reasoning-mode control: `auto` (default) leaves the provider
  // detection untouched, so an upgrade without these variables changes nothing.
  [EnvKey.AI_THINKING]: thinkingModeSchema.default('auto'),
  [EnvKey.AI_ANALYSIS_THINKING]: optionalThinkingMode,
  [EnvKey.AI_VISION_THINKING]: optionalThinkingMode,
  [EnvKey.AI_LANGUAGE_THINKING]: optionalThinkingMode,
  [EnvKey.AI_CHAT_THINKING]: optionalThinkingMode,
  [EnvKey.AI_CHAT_COMPRESSION_THINKING]: optionalThinkingMode,

  // ── Mail (driver/host/port/from non-sensitive; user/pass sensitive) ──
  [EnvKey.MAIL_DRIVER]: z.enum(['log', 'smtp']).default('log'),
  [EnvKey.MAIL_HOST]: z.string().default('smtp.example.com'),
  [EnvKey.MAIL_PORT]: z.coerce.number().int().min(1).default(587),
  [EnvKey.MAIL_FROM]: z.string().default('noreply@example.com'),
  [EnvKey.MAIL_USER]: optionalString,
  [EnvKey.MAIL_PASS]: optionalString,
  [EnvKey.MAIL_QUEUE_MAX_ATTEMPTS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(20)
    .default(3),
  [EnvKey.MAIL_QUEUE_BACKOFF_DELAY_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .default(5000),
  [EnvKey.MAIL_QUEUE_WORKER_CONCURRENCY]: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(3),
  [EnvKey.MAIL_QUEUE_COMPLETE_AGE_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(86400),
  [EnvKey.MAIL_QUEUE_FAIL_AGE_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(604800),
  [EnvKey.MAIL_QUEUE_COMPLETE_MAX_COUNT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(1000),
  [EnvKey.MAIL_QUEUE_FAIL_MAX_COUNT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(5000),

  // ── OAuth provider credentials (sensitive, in .env) ─────────────
  [EnvKey.WECHAT_WEB_APP_ID]: optionalString,
  [EnvKey.WECHAT_WEB_APP_SECRET]: optionalString,
  [EnvKey.WECHAT_WEB_REDIRECT_URI]: optionalEmptyUri,
  [EnvKey.WECHAT_MOBILE_APP_ID]: optionalString,
  [EnvKey.WECHAT_MOBILE_APP_SECRET]: optionalString,

  [EnvKey.APPLE_APP_ID]: optionalString,
  [EnvKey.APPLE_CLIENT_SECRET]: optionalString,
  [EnvKey.QQ_APP_ID]: optionalString,
  [EnvKey.QQ_APP_SECRET]: optionalString,
  [EnvKey.QQ_REDIRECT_URI]: optionalEmptyUri,

  [EnvKey.GOOGLE_CLIENT_ID]: optionalString,
  [EnvKey.GOOGLE_CLIENT_SECRET]: optionalString,
  [EnvKey.GOOGLE_REDIRECT_URI]: optionalUri,

  // ── Cloudflare Turnstile (human verification) ───────────────────
  // Empty = challenge disabled and every request passes. That default keeps
  // local dev and the e2e suite runnable without Cloudflare credentials;
  // production is expected to set both keys.
  [EnvKey.TURNSTILE_SECRET_KEY]: optionalString,
  [EnvKey.TURNSTILE_SITE_KEY]: optionalString,

  // ── A2UI generative surfaces ────────────────────────────────────
  // The catalog id the client advertises as the model's `createSurface.catalogId`.
  // Optional: empty means "not configured", and the prompt then avoids pinning
  // an id instead of inventing one. Deployments that publish a catalog set it.
  [EnvKey.A2UI_CATALOG_ID]: optionalString,

  // ── Tencent COS (secrets in .env; region/expiry non-sensitive defaults) ──
  [EnvKey.TENCENT_COS_SECRET_ID]: optionalString,
  [EnvKey.TENCENT_COS_SECRET_KEY]: optionalString,
  [EnvKey.TENCENT_COS_BUCKET]: optionalString,
  [EnvKey.TENCENT_COS_PUBLIC_BASE_URL]: httpUrl,
  [EnvKey.TENCENT_COS_REGION]: z.string().default('ap-guangzhou'),
  [EnvKey.TENCENT_COS_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),
  [EnvKey.TENCENT_COS_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760),
  [EnvKey.TENCENT_COS_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),

  // ── Storage provider selection ──────────────────────────────────
  [EnvKey.STORAGE_PROVIDER]: z
    .enum(['s3', 'tencent-cos', 'ali-oss'])
    .default('s3'),

  // ── Aliyun OSS dedicated SDK (secrets in .env; defaults inline) ──
  [EnvKey.ALIYUN_OSS_ACCESS_KEY_ID]: optionalString,
  [EnvKey.ALIYUN_OSS_ACCESS_KEY_SECRET]: optionalString,
  [EnvKey.ALIYUN_OSS_BUCKET]: z.string().default(''),
  [EnvKey.ALIYUN_OSS_REGION]: z.string().default('oss-cn-hangzhou'),
  [EnvKey.ALIYUN_OSS_ENDPOINT]: z.string().default(''),
  [EnvKey.ALIYUN_OSS_PUBLIC_BASE_URL]: httpUrl,
  [EnvKey.ALIYUN_OSS_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),
  [EnvKey.ALIYUN_OSS_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760),
  [EnvKey.ALIYUN_OSS_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),

  // ── S3 storage (secrets in .env; endpoint/region/expiry defaults) ──
  [EnvKey.STORAGE_S3_ENDPOINT]: z.string().default(''),
  [EnvKey.STORAGE_S3_CLIENT_ENDPOINT]: z.string().default(''),
  [EnvKey.STORAGE_S3_EXTERNAL_ENDPOINT]: z.string().default(''),
  [EnvKey.STORAGE_S3_PUBLIC_BASE_URL]: z.string().default(''),
  [EnvKey.STORAGE_S3_ACCESS_KEY]: optionalString,
  [EnvKey.STORAGE_S3_SECRET_KEY]: optionalString,
  [EnvKey.STORAGE_S3_BUCKET]: z.string().default(''),
  [EnvKey.STORAGE_S3_REGION]: z.string().default('us-east-1'),
  [EnvKey.STORAGE_S3_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),
  [EnvKey.STORAGE_S3_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760),
  [EnvKey.STORAGE_S3_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600),

  // ── JPush (secrets in .env; apns/apiBaseUrl non-sensitive defaults) ──
  [EnvKey.JPUSH_APP_KEY]: optionalString,
  [EnvKey.JPUSH_MASTER_SECRET]: optionalString,
  [EnvKey.JPUSH_APNS_PRODUCTION]: z.enum(['true', 'false']).default('false'),
  [EnvKey.JPUSH_API_BASE_URL]: z.string().default('https://api.jpush.cn'),

  // ── LightRAG sidecar client (Chinese prose retrieval) ───────────
  // 默认关闭:未开启时工具返回"未配置"信封而不报错(计划 §4.1)。
  // LIGHTRAG_API_KEY 在启用时为必填,由 assertLightragEnvironment 交叉校验。
  [EnvKey.LIGHTRAG_ENABLED]: z.enum(['true', 'false']).default('false'),
  [EnvKey.LIGHTRAG_BASE_URL]: z.string().default(LIGHTRAG_DEFAULT_BASE_URL),
  [EnvKey.LIGHTRAG_API_KEY]: optionalString,
  [EnvKey.LIGHTRAG_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(60000)
    .default(LIGHTRAG_DEFAULT_TIMEOUT_MS),
  // 图模式的独立预算。上限放到 120000（与 SEMANTICA_TIMEOUT_MS 同级）而不是
  // 复用上面那个 60000 天花板：实测最慢的 global 已到 28.5s，60s 顶格后没有余量。
  [EnvKey.LIGHTRAG_GRAPH_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(120000)
    .default(LIGHTRAG_GRAPH_DEFAULT_TIMEOUT_MS),
  // 逗号分隔的来源列表,含义是"这些来源的图已经建好了"。
  // 空串是合法值(没有任何来源建图 → 图模式全禁,回到旧行为),所以不能只做非空校验。
  [EnvKey.LIGHTRAG_GRAPH_SOURCES]: z
    .string()
    .default(LIGHTRAG_DEFAULT_GRAPH_SOURCES),
  [EnvKey.LIGHTRAG_WORKSPACE_LEAFLET]: z.string().default('leaflet'),
  [EnvKey.LIGHTRAG_WORKSPACE_QA]: z.string().default('qa'),

  // ── Semantica sidecar client (English-side OAG) ─────────────────
  // 默认关闭:未开启时 reason_ontology 返回"未配置"信封而不报错。
  // 超时下限要大于 sidecar 自己的查询超时(默认 15s),否则
  // "查询太慢"会先被客户端掐断,拿不到 sidecar 的结构化超时报错。
  [EnvKey.SEMANTICA_ENABLED]: z.enum(['true', 'false']).default('false'),
  [EnvKey.SEMANTICA_BASE_URL]: z.string().default(SEMANTICA_DEFAULT_BASE_URL),
  [EnvKey.SEMANTICA_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(120000)
    .default(SEMANTICA_DEFAULT_TIMEOUT_MS),
  // 与 sidecar 的 API_TOKEN 是同一个值。和 LightRAG 一样属于"启用即必须能鉴权":
  // 没有默认密钥,所以只在 SEMANTICA_ENABLED=true 时强制(见下方 superRefine)。
  [EnvKey.SEMANTICA_API_KEY]: optionalString,

  // ── Mem0 sidecar client (long-term memory) ──────────────────────
  // 默认关闭:未开启时记忆块为空、检索工具返回"未配置"信封而不报错。
  // API_KEY 是 Mem0 setup wizard 首启生成的 m0sk_...,只在启用时强制。
  [EnvKey.MEM0_ENABLED]: z.enum(['true', 'false']).default('false'),
  [EnvKey.MEM0_BASE_URL]: z.string().default(MEM0_DEFAULT_BASE_URL),
  [EnvKey.MEM0_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60000)
    .default(MEM0_DEFAULT_TIMEOUT_MS),
  [EnvKey.MEM0_API_KEY]: optionalString,

  // ── Neo4j 直连(业务只读图查询)────────────────────────────────
  // 全部可选:缺失即「未启用」,端点回 notConfigured 而不是启动失败。
  // CI 与本地大多没有图库,不能因为图不可达就起不来服务。
  // 口令与 SEMANTICA_API_KEY 同档:只从 `.env` 读,不进运行时快照。
  [EnvKey.NEO4J_URI]: optionalString,
  [EnvKey.NEO4J_USER]: optionalString,
  [EnvKey.NEO4J_PASSWORD]: optionalString,
  [EnvKey.NEO4J_DATABASE]: optionalString,
  [EnvKey.NEO4J_TX_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(500)
    .max(60000)
    .optional(),

  // ── Metrics auth (sensitive, in .env) ────────────────────────────
  [EnvKey.METRICS_USER]: optionalString,
  [EnvKey.METRICS_PASSWORD]: optionalString,

  // ── Runtime configuration center (rnacos) ────────────────────────
  // 关闭时零网络调用、不加载原生模块;开启时由 assertRnacosEnvironment 强制
  // SERVER_ADDR 与凭据齐全。凭据只进适配器,不进快照、不进日志(计划 §3)。
  [EnvKey.RNACOS_ENABLED]: z.enum(['true', 'false']).default('false'),
  [EnvKey.RNACOS_SERVER_ADDR]: optionalString,
  [EnvKey.RNACOS_NAMESPACE]: optionalString,
  [EnvKey.RNACOS_GROUP]: z.string().default('LUCENT_RUNTIME'),
  [EnvKey.RNACOS_DATA_ID]: z.string().default('lucent-runtime-tuning.txt'),
  [EnvKey.RNACOS_USERNAME]: optionalString,
  [EnvKey.RNACOS_PASSWORD]: optionalString,
  [EnvKey.RNACOS_REQUEST_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(60000)
    .default(5000),

  // ── Testing (sensitive, in .env) ────────────────────────────────
  [EnvKey.TESTING_SHARED_SECRET]: optionalString,

  // ── Client operations (in .env) ─────────────────────────────────
  [EnvKey.SUPPORT_EMAIL]: z.email().optional(),
  [EnvKey.MIN_CLIENT_VERSION]: optionalString,
  [EnvKey.LATEST_VERSION]: optionalString,
  [EnvKey.DOWNLOAD_URL]: optionalString,

  // ── Verification codes (non-sensitive, defaults) ────────────────
  [EnvKey.VERIFICATION_CODE_TTL_MS]: z.coerce
    .number()
    .int()
    .min(1)
    .default(300000),
  [EnvKey.VERIFICATION_COOLDOWN_MS]: z.coerce
    .number()
    .int()
    .min(0)
    .default(60000),
  [EnvKey.VERIFICATION_RATE_LIMIT_WINDOW_MS]: z.coerce
    .number()
    .int()
    .min(1)
    .default(600000),
  [EnvKey.VERIFICATION_RATE_LIMIT_MAX]: z.coerce
    .number()
    .int()
    .min(1)
    .default(20),
  [EnvKey.VERIFICATION_CODE_LENGTH]: z.coerce
    .number()
    .int()
    .min(4)
    .max(10)
    .default(6),

  // ── OAuth state TTL (non-sensitive, default) ────────────────────
  [EnvKey.OAUTH_STATE_TTL_MS]: z.coerce.number().int().min(1).default(600000),
});

/** Strongly typed shape of validated environment variables. */
export type EnvironmentVariables = z.infer<typeof envSchema>;

// ── Cross-field validation (schema-level refinements) ───────────────
//
// The cross-field assertions below are attached to the schema itself so
// that `ConfigModule.forRoot({ validationSchema })` (NestJS 12 Standard
// Schema option) carries the full validation in one declarative unit.
// `validateEnvironment` remains a thin wrapper for direct callers and
// tests, preserving the historical error format.

function addIssue(ctx: { issues: core.$ZodRawIssue[] }, message: string): void {
  ctx.issues.push({ code: 'custom', input: undefined, message });
}

/**
 * Full env schema (field validation + cross-field refinements) exposed
 * for `ConfigModule.forRoot({ validationSchema })` — NestJS 12 accepts
 * any Standard Schema compatible validator, and zod 4 implements the
 * spec natively.
 */
export const validatedEnvSchema = envSchema.check((ctx) => {
  const config = ctx.value;
  const report = (message: string): void => {
    addIssue(ctx, message);
  };
  assertProductionEnvironment(config, report);
  assertTencentCosEnvironment(config, report);
  assertJpushEnvironment(config, report);
  assertLightragEnvironment(config, report);
  assertSemanticaEnvironment(config, report);
  assertMem0Environment(config, report);
  assertAiEnvironment(config, report);
  assertRnacosEnvironment(config, report);
  assertRuntimeTunableEnvironment(report);
});

// ── Cross-field validation helpers ──────────────────────────────────

const AI_ROLE_GROUPS = [
  {
    name: 'analysis',
    keys: [
      EnvKey.AI_ANALYSIS_API_KEY,
      EnvKey.AI_ANALYSIS_BASE_URL,
      EnvKey.AI_ANALYSIS_MODEL,
    ],
  },
  {
    name: 'vision',
    keys: [
      EnvKey.AI_VISION_API_KEY,
      EnvKey.AI_VISION_BASE_URL,
      EnvKey.AI_VISION_MODEL,
    ],
  },
  {
    name: 'language',
    keys: [
      EnvKey.AI_LANGUAGE_API_KEY,
      EnvKey.AI_LANGUAGE_BASE_URL,
      EnvKey.AI_LANGUAGE_MODEL,
    ],
  },
  {
    name: 'chat',
    keys: [
      EnvKey.AI_CHAT_API_KEY,
      EnvKey.AI_CHAT_BASE_URL,
      EnvKey.AI_CHAT_MODEL,
    ],
  },
  {
    name: 'chatCompression',
    keys: [
      EnvKey.AI_CHAT_COMPRESSION_API_KEY,
      EnvKey.AI_CHAT_COMPRESSION_BASE_URL,
      EnvKey.AI_CHAT_COMPRESSION_MODEL,
    ],
  },
  {
    name: 'embedding',
    keys: [
      EnvKey.AI_EMBEDDING_API_KEY,
      EnvKey.AI_EMBEDDING_BASE_URL,
      EnvKey.AI_EMBEDDING_MODEL,
    ],
  },
] as const;

/**
 * Validates a raw environment object against the project schema.
 *
 * Only validates sensitive values and start selectors that remain in
 * `process.env`. Non-sensitive runtime configuration is read directly
 * from `process.env` by the config services with hardcoded defaults.
 *
 * Thin wrapper around {@link validatedEnvSchema} that keeps the
 * historical `Environment validation failed: ...` error format for
 * direct callers and tests. The application itself uses the schema
 * through `ConfigModule.forRoot({ validationSchema })`.
 *
 * @throws {Error} When a required or invalid value is detected.
 */
export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const parsed = validatedEnvSchema.safeParse(config);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    // Startup-time env validation, which runs before `ApiExceptionFilter` is
    // wired — the process must die with a readable message rather than a
    // Problem Details response nobody can receive.
    throw new Error(`Environment validation failed: ${issues}`);
  }

  return parsed.data;
}

function assertProductionEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.NODE_ENV] !== NodeEnvironment.Production) {
    return;
  }

  // `as const` keeps the element type to these four members: `EnvKey` as a
  // whole is wider than the schema's keys (the runtime document's metadata keys
  // are not environment variables), so an un-widened enum array would not index.
  const missingKeys = [
    EnvKey.DATABASE_URL,
    EnvKey.REDIS_URL,
    EnvKey.JWT_ACCESS_SECRET,
    EnvKey.JWT_REFRESH_SECRET,
  ] as const;

  const missing = missingKeys.filter((key) => !config[key]);

  if (missing.length > 0) {
    report(
      `Missing required production environment variables: ${missing.join(', ')}`,
    );
  }
}

function assertTencentCosEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const requiredKeys = [
    EnvKey.TENCENT_COS_SECRET_ID,
    EnvKey.TENCENT_COS_SECRET_KEY,
    EnvKey.TENCENT_COS_BUCKET,
  ] as const;
  const triggerKeys = [
    EnvKey.TENCENT_COS_SECRET_ID,
    EnvKey.TENCENT_COS_SECRET_KEY,
    EnvKey.TENCENT_COS_BUCKET,
  ] as const;
  const hasAnyTencentCosConfig = triggerKeys.some((key) =>
    (config[key] ?? '').trim(),
  );

  if (!hasAnyTencentCosConfig) {
    return;
  }

  const missingKeys = requiredKeys.filter((key) => !(config[key] ?? '').trim());

  if (missingKeys.length > 0) {
    report(
      `Incomplete Tencent COS environment variables: ${missingKeys.join(', ')}`,
    );
  }
}

function assertJpushEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const credentialKeys = [
    EnvKey.JPUSH_APP_KEY,
    EnvKey.JPUSH_MASTER_SECRET,
  ] as const;
  const hasAnyCredentials = credentialKeys.some((key) =>
    (config[key] ?? '').trim(),
  );

  if (!hasAnyCredentials) {
    return;
  }

  const missingKeys = credentialKeys.filter(
    (key) => !(config[key] ?? '').trim(),
  );
  if (missingKeys.length > 0) {
    report(`Incomplete JPush environment variables: ${missingKeys.join(', ')}`);
  }
}

/**
 * LightRAG 是"启用即必须能鉴权"的 sidecar:底座地址有默认值,但没有默认密钥,
 * 所以只有 `LIGHTRAG_ENABLED=true` 时才要求 `LIGHTRAG_API_KEY`。
 *
 * 关闭状态下即使残留了 base URL / key 也不报错——关闭是显式决定,不因残留配置
 * 阻断启动(工具在关闭时返回"未配置"信封,见计划 §4.1)。
 */
function assertLightragEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.LIGHTRAG_ENABLED] !== 'true') {
    return;
  }

  if (!(config[EnvKey.LIGHTRAG_API_KEY] ?? '').trim()) {
    report(
      `LIGHTRAG_ENABLED is true but ${EnvKey.LIGHTRAG_API_KEY} is missing`,
    );
  }
}

/**
 * Semantica 与 LightRAG 同属"启用即必须能鉴权"的 sidecar:底座地址有默认值,
 * 但没有默认密钥,所以只有 `SEMANTICA_ENABLED=true` 时才要求 `SEMANTICA_API_KEY`。
 *
 * 为什么这条校验值得存在:没有它,漏配的后果是在**第一次推理调用**时才暴露,
 * 而上层把 401 归一成 `kind: 'unauthorized'` 之后呈现给模型的是"推理服务不可用"
 * ——一个配置错误被伪装成基础设施故障,和侧车真的挂了无从区分。启动即失败把
 * 这个歧义消掉。
 *
 * 关闭状态下即使残留了 base URL / key 也不报错:关闭是显式决定,不因残留配置
 * 阻断启动(工具在关闭时返回"未配置"信封)。
 */
function assertSemanticaEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.SEMANTICA_ENABLED] !== 'true') {
    return;
  }

  if (!(config[EnvKey.SEMANTICA_API_KEY] ?? '').trim()) {
    report(
      `SEMANTICA_ENABLED is true but ${EnvKey.SEMANTICA_API_KEY} is missing`,
    );
  }
}

/**
 * Mem0 与 LightRAG / Semantica 同属"启用即必须能鉴权"的 sidecar。它的
 * `ADMIN_API_KEY` 是 setup wizard 首启生成的(`m0sk_...`,只在生成时显示一次),
 * 不可能有默认值,所以只在 `MEM0_ENABLED=true` 时要求 `MEM0_API_KEY`。
 * 关闭状态下残留配置不报错——记忆在关闭时退化为空块,不阻断启动。
 */
function assertMem0Environment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.MEM0_ENABLED] !== 'true') {
    return;
  }

  if (!(config[EnvKey.MEM0_API_KEY] ?? '').trim()) {
    report(`MEM0_ENABLED is true but ${EnvKey.MEM0_API_KEY} is missing`);
  }
}

function assertAiEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const provider = (config[EnvKey.AI_PROVIDER] ?? '').trim();
  const hasAnyAiRoleConfig = AI_ROLE_GROUPS.some((group) =>
    group.keys.some((key) => (config[key] ?? '').trim()),
  );

  if (!provider && !hasAnyAiRoleConfig) {
    return;
  }

  if (!provider) {
    report(
      `AI_PROVIDER is required when any AI role is configured; expected openai-compatible`,
    );
  }

  for (const group of AI_ROLE_GROUPS) {
    const presentKeys = group.keys.filter((key) => (config[key] ?? '').trim());

    if (presentKeys.length === 0) {
      continue;
    }

    if (presentKeys.length !== group.keys.length) {
      const missingKeys = group.keys.filter(
        (key) => !(config[key] ?? '').trim(),
      );
      report(
        `Incomplete AI ${group.name} configuration: ${missingKeys.join(', ')}`,
      );
    }
  }
}

/**
 * rnacos 是显式开关:只有 `RNACOS_ENABLED=true` 才要求地址与凭据齐全。
 * 关闭时残留任何值都不报错——关闭是决定,不因残留配置阻断启动。
 *
 * `RNACOS_SERVER_ADDR` 必须是 `host:port`,而且**写 HTTP 端口**(8848):
 * 绑定会自己走 HTTP 登录,再连 `serverAddr + 1000` 的 gRPC 端口(2026-10-19 实测,
 * 计划 §4 第 1 条)。这里校验格式,不校验端口值——换端口只要成对也是合法的。
 */
function assertRnacosEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.RNACOS_ENABLED] !== 'true') {
    return;
  }

  const serverAddr = (config[EnvKey.RNACOS_SERVER_ADDR] ?? '').trim();
  if (!/^[A-Za-z0-9.-]+:\d{1,5}$/u.test(serverAddr)) {
    report(
      `${EnvKey.RNACOS_SERVER_ADDR} must be host:port (the HTTP port, e.g. 127.0.0.1:8848)`,
    );
  }

  const credentialKeys = [
    EnvKey.RNACOS_USERNAME,
    EnvKey.RNACOS_PASSWORD,
  ] as const;
  const missingKeys = credentialKeys.filter(
    (key) => !(config[key] ?? '').trim(),
  );
  if (missingKeys.length > 0) {
    report(`RNACOS_ENABLED is true but ${missingKeys.join(', ')} is missing`);
  }
}

/**
 * 校验每一个可热更新键在 `.env` 里的取值,用的是运行时文档同一份解析器
 * (`src/config/runtime/schema/**`)——默认值与上下限只声明一次,
 * 不存在「schema 一套、文档一套」的漂移。
 *
 * 读 `process.env` 而不是上面那个校验结果对象:这份白名单里只有一部分键进了
 * `envSchema`,而 @nestjs/config 在跑校验之前已经把 `.env.*` 合并进 `process.env`。
 */
function assertRuntimeTunableEnvironment(
  report: (message: string) => void,
): void {
  const fields = RUNTIME_CONFIG_FIELDS as Record<
    string,
    RuntimeFieldSpec<unknown>
  >;

  for (const key of RUNTIME_CONFIG_KEYS) {
    const raw = process.env[key]?.trim();
    if (raw === undefined || raw === '') {
      continue;
    }

    const parsed = fields[key]?.parse(raw);
    if (parsed !== undefined && !parsed.ok) {
      report(`${key}: ${parsed.message}`);
    }
  }
}
