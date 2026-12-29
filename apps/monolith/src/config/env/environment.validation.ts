import { z } from 'zod';
import { decodeSecretBoxKey } from '../../common/helpers/infra/secret-box.js';
import type { core } from 'zod';
import { resolvePushProviderId } from '../services/push-selection.js';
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
  HYPERGRAPH_DEFAULT_GRPC_TARGET,
  HYPERGRAPH_DEFAULT_MAX_LIMIT,
  HYPERGRAPH_DEFAULT_TIMEOUT_MS,
} from './sidecar-defaults.js';
import {
  OPERATOR_AI_PROVIDER_CHOICES,
  resolveOperatorProtocol,
} from '../services/operator-ai-protocol.js';
import { AMAP_WEATHER_DEFAULT_TIMEOUT_MS } from './weather-defaults.js';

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
    .default(NodeEnvironment.Development)
    .describe(
      '运行环境：development / test / production，影响配置校验强度与日志格式默认值',
    ),
  [EnvKey.TRUST_PROXY]: z
    .enum(['true', 'false'])
    .optional()
    .describe(
      '是否信任反向代理传来的 X-Forwarded-* 头；只有确实位于可信代理之后才可开启',
    ),
  [EnvKey.REVERSE_PROXY]: z
    .enum(['none', 'caddy', 'traefik', 'nginx'])
    .default('none')
    .describe(
      '自托管边缘反代：none 直出 3000 / caddy|traefik|nginx 起对应 compose profile（自动或挂载 TLS）',
    ),
  [EnvKey.PROXY_DOMAIN]: optionalString.describe(
    '反代对外域名（ACME 与 Host）；REVERSE_PROXY≠none 时必填',
  ),
  [EnvKey.PROXY_ACME_EMAIL]: optionalString.describe(
    "Let's Encrypt 联系邮箱；caddy/traefik 建议填写，nginx 用挂载证书时可空",
  ),
  // 进程角色。缺省 `full` 保持单进程行为，因此本开关对本地开发与 e2e 完全透明。
  // 读取点在 `main.ts`（早于 ConfigService），但仍在此校验：一个拼错的
  // `WORKER_MODE=woker` 会让进程以 `full` 启动并在 api 里消费队列 —— 那是最难
  // 察觉的故障形态，必须在启动期直接拒绝。
  [EnvKey.WORKER_MODE]: z
    .enum(['full', 'api', 'worker'])
    .optional()
    .transform((value) => value ?? 'full')
    .describe(
      '本进程角色：full 同进程、api 只入队不消费、worker 只消费不监听业务 HTTP',
    ),
  [EnvKey.WORKER_PROBE_PORT]: z.coerce
    .number()
    .int()
    .min(1)
    .max(65_535)
    .default(3001)
    .describe('worker 模式下的内部探针与指标端口，仅容器网络可达'),
  [EnvKey.OPENAPI_EXPORT_SKIP_DB_CONNECT]: z
    .enum(['true', 'false'])
    .optional()
    .describe('导出 OpenAPI 时跳过真实数据库连接，仅内省不连库'),
  [EnvKey.OPENAPI_EXPORT_SKIP_REDIS]: z
    .enum(['true', 'false'])
    .optional()
    .describe('导出 OpenAPI 时跳过 Redis 连接，避免离线环境卡住导出'),
  [EnvKey.OTEL_ENABLED]: z
    .enum(['true', 'false'])
    .default('true')
    .describe('是否启用 OpenTelemetry 指标与链路；关闭后仍保留日志'),
  [EnvKey.OTEL_EXPORTER_MODE]: z
    .enum(['bundled', 'external'])
    .default('bundled')
    .describe(
      'OTLP 出口形态：bundled 起主站 observability profile（本机 collector）；external 则自备 collector/SaaS，只填 OTEL_EXPORTER_OTLP_ENDPOINT',
    ),
  [EnvKey.OBSERVABILITY_SINK]: z
    .enum(['openobserve', 'signoz', 'grafana'])
    .default('openobserve')
    .describe(
      '本机 collector 的后端：openobserve / signoz / grafana；对应 exporters/<sink>.yaml',
    ),
  // bundled：通常指向本机 OTel Collector（`http://<collector>:4318`），后端由
  // Collector 的 exporter 决定。external：直接指向运维自有 OTLP 入口。
  // 也给完整 URL（以 `/v1/traces` 结尾）留了口子，见
  // `observability.endpoint.ts` 的 `resolveTracesEndpoint`。
  [EnvKey.OTEL_EXPORTER_OTLP_ENDPOINT]: optionalEmptyUri.describe(
    'OTLP 导出端点；留空表示只采集不导出',
  ),
  // service.name 的取值。缺省时回落 `lucent-monolith`（见
  // `observability.resource.ts`）。刻意在这里补齐默认值，好让运行时配置快照
  // （rnacos）能显示"当前生效的是哪个服务名"，而不是留下一片空白。
  [EnvKey.OTEL_SERVICE_NAME]: z
    .string()
    .min(1)
    .default(DEFAULT_SERVICE_NAME)
    .describe('OTLP 资源里上报的服务名'),
  // OTel 标准的资源属性补充（`k=v,k=v`）。用它注入 deployment.environment.name
  // 与 service.version（构建期 git SHA 之类）。空串允许 —— 不设置是正常形态。
  [EnvKey.OTEL_RESOURCE_ATTRIBUTES]: z
    .string()
    .optional()
    .describe('OTLP 资源属性，逗号分隔的 key=value'),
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
    .optional()
    .describe(
      '链路采样器：always_on / always_off / traceidratio / parentbased 系列',
    ),
  // 仅当 sampler 为 `traceidratio` / `parentbased_traceidratio` 时生效。
  // 写成字符串再 coerce：环境变量天然是字符串，直接 `z.number()` 会永远校验失败。
  [EnvKey.OTEL_TRACES_SAMPLER_ARG]: z.coerce
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('采样器的参数（traceidratio 时为 0–1 之间的比例）'),
  // Langfuse 是**独立的** LLM trace 出口，与上面的 OTLP/Jaeger 链路并行：
  // `CallbackHandler` + `LangfuseSpanProcessor` 自带 exporter，不受
  // `OTEL_TRACES_SAMPLER` 管，也不会把现有 trace 后端换掉。
  // 默认关闭（与 `OTEL_ENABLED` 的默认开启相反）：没有 Cloud 凭据时开启只会
  // 让每个 span 走一遍注定失败的导出，所以必须有 key 才生效。
  [EnvKey.LANGFUSE_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否把 LLM 调用上报到 Langfuse'),
  [EnvKey.LANGFUSE_PUBLIC_KEY]: z
    .string()
    .optional()
    .describe('Langfuse 公钥；启用时必须成对提供'),
  [EnvKey.LANGFUSE_SECRET_KEY]: z
    .string()
    .optional()
    .describe('Langfuse 私钥；只从环境注入，不入库'),
  // Cloud 区域：EU `https://cloud.langfuse.com`、US `https://us.cloud.langfuse.com`、
  // JP `https://jp.cloud.langfuse.com`。留空时 SDK 自己回落 EU。
  [EnvKey.LANGFUSE_BASE_URL]: optionalEmptyUri.describe(
    'Langfuse 服务地址；留空使用官方默认',
  ),
  [EnvKey.VICTORIALOGS_URL]: optionalEmptyUri.describe(
    'VictoriaLogs 摄取地址；配置后日志除进程内输出外再发一份',
  ),

  // ── App (non-sensitive, defaults below) ─────────────────────────
  [EnvKey.HOST]: z
    .string()
    .default('0.0.0.0')
    .describe('应用监听地址；容器内默认 0.0.0.0'),
  [EnvKey.PORT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(3000)
    .describe('应用监听端口'),
  [EnvKey.CORS_ORIGIN]: z
    .string()
    .default('')
    .describe('允许的跨域来源，逗号分隔；留空表示不启用 CORS 例外'),
  [EnvKey.OAUTH_CALLBACK_SCHEMES]: z
    .string()
    .default('')
    .describe(
      'OAuth 登录 callbackUri 放行的移动端自定义 scheme 白名单，逗号分隔（如 com.devluo.luminous）；留空表示不放行自定义 scheme',
    ),
  [EnvKey.PUBLIC_BASE_URL]: z
    .string()
    .default('http://localhost:3000')
    .describe('对外可达的基础地址，用于生成回调、分享与下载链接'),

  // ── Logging / observability (non-sensitive, defaults below) ────
  // 刻意**不给默认值**:默认级别由环境决定(development=debug / test=error /
  // production=info),解析在 `src/common/logger/logger.config.ts` 的 resolveLevel。
  // 这里若写死 `.default('debug')`,校验结果会先于该解析生效,把三种环境的日志
  // 级别一起压成 debug —— 生产的 info 与测试的 error 都再也轮不到。
  [EnvKey.LOG_LEVEL]: z
    .enum(['error', 'warn', 'info', 'debug', 'verbose'])
    .optional()
    .describe('日志级别：error / warn / info / debug / verbose'),
  // 同上,刻意**不给默认值**:未设置时由环境决定格式(development=pretty,
  // 其余=json),解析在 `logger.config.ts`。写死 `.default('pretty')` 会把
  // 生产的 json 输出压成 pretty,直接影响日志采集。
  [EnvKey.LOG_FORMAT]: z
    .enum(['pretty', 'json'])
    .optional()
    .describe('日志输出格式：pretty 彩色（开发）或 json 单行（生产/测试）'),
  [EnvKey.SLOW_REQUEST_THRESHOLD_MS]: z.coerce
    .number()
    .int()
    .min(10)
    .default(2000)
    .describe('慢请求告警阈值（毫秒）'),
  [EnvKey.SLOW_QUERY_THRESHOLD_MS]: z.coerce
    .number()
    .int()
    .min(10)
    .default(500)
    .describe('慢查询告警阈值（毫秒）'),
  // Database connection budget. An unbounded pool turns one slow dependency into
  // an exhaustion cascade: every queued request holds a slot and nothing releases
  // it while PostgreSQL is unreachable. These values bound that blast radius.
  [EnvKey.DATABASE_POOL_MAX]: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .describe('Prisma 连接池最大连接数（每进程）'),
  [EnvKey.DATABASE_POOL_IDLE_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(1_000)
    .default(30_000)
    .describe('Prisma 连接池空闲连接回收阈值（毫秒）'),
  [EnvKey.DATABASE_POOL_ACQUIRE_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .default(5_000)
    .describe('等待空闲连接的时限（毫秒），超时返回依赖不可用而不是挂住请求'),
  [EnvKey.DATABASE_CONNECT_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .default(5_000)
    .describe('新建 PostgreSQL 连接的 TCP 超时（毫秒）'),
  [EnvKey.DATABASE_STATEMENT_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .default(15_000)
    .describe('PostgreSQL 侧语句超时（毫秒），由服务端中断真正慢的查询'),
  [EnvKey.METRICS_ENABLED]: z
    .enum(['true', 'false'])
    .default('true')
    .describe('是否暴露 Prometheus 指标端点'),
  // Rate-limit baseline. Bounds mirror the runtime-config ops schema so a
  // value rejected at runtime is also rejected at startup.
  [EnvKey.THROTTLE_TTL_MS]: z.coerce
    .number()
    .int()
    .min(1_000)
    .max(3_600_000)
    .default(60_000)
    .describe('全局限流窗口长度（毫秒）'),
  [EnvKey.THROTTLE_LIMIT]: z.coerce
    .number()
    .int()
    .min(1)
    .max(1_000)
    .default(100)
    .describe('全局限流窗口内允许的请求数'),
  // 压测开关：整体跳过限流守卫。**仅用于压测/故障演练环境**，默认为 false，
  // 生产必须留空。与上面的 TTL/LIMIT 是两回事：那两个只调窗口与配额，这个直接
  // 把守卫短路，故不受 schema 上下限约束。
  [EnvKey.THROTTLE_DISABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否整体关闭限流；仅供压测与本地排障使用'),
  // SSE 长连接并发上限。长连接不占 CPU 但持续占内存，无上限时单机可被拖爆
  // （每条连接持有 response 缓冲与流上下文）。上限按实例计。
  [EnvKey.SSE_MAX_CONNECTIONS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(500)
    .describe('SSE 并发连接总数上限'),
  [EnvKey.SSE_MAX_CONNECTIONS_PER_USER]: z.coerce
    .number()
    .int()
    .min(1)
    .max(1_000)
    .default(3)
    .describe('单个用户的 SSE 并发连接上限'),

  // ── Database / Redis (sensitive, in .env) ────────────────────────
  [EnvKey.DATABASE_URL]: postgresUrl.describe(
    'PostgreSQL 连接串，必须带 schema 参数',
  ),
  [EnvKey.VECTOR_PROVIDER]: z
    .enum(['pgvector', 'milvus', 'qdrant', 'chroma', 'none'])
    .default('pgvector')
    .describe(
      '助手段落向量库：pgvector（库内默认）/ milvus|qdrant|chroma（外置）/ none 关闭；外置需对应 URL',
    ),
  [EnvKey.MILVUS_URL]: optionalString.describe(
    'Milvus 地址（VECTOR_PROVIDER=milvus），如 localhost:19530',
  ),
  [EnvKey.MILVUS_USERNAME]: optionalString.describe('Milvus 用户名（可选）'),
  [EnvKey.MILVUS_PASSWORD]: optionalString.describe('Milvus 密码（可选）'),
  [EnvKey.QDRANT_URL]: optionalString.describe(
    'Qdrant HTTP 基址（VECTOR_PROVIDER=qdrant），如 http://localhost:6333',
  ),
  [EnvKey.QDRANT_API_KEY]: optionalString.describe('Qdrant API key（可选）'),
  [EnvKey.CHROMA_URL]: optionalString.describe(
    'Chroma HTTP 基址（VECTOR_PROVIDER=chroma），如 http://localhost:8000',
  ),
  // PostgreSQL identifier rules; the checkpointer quotes it, but rejecting a
  // malformed name here keeps a typo from silently creating a stray schema.
  [EnvKey.LANGGRAPH_CHECKPOINTER_SCHEMA]: z
    .string()
    .regex(/^[a-z_][a-z0-9_]*$/, 'validation.field.invalid')
    .default('langgraph')
    .describe(
      'LangGraph 检查点表所在 schema；独立于 public，避免绕过 Prisma 迁移',
    ),
  [EnvKey.REDIS_URL]: redisUrl.describe('Redis 连接串；启用 Sentinel 时可留空'),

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
    .optional()
    .describe(
      'Sentinel 地址表，逗号分隔的 host:port；非空即启用 Sentinel 模式',
    ),
  [EnvKey.REDIS_MASTER_NAME]: z
    .string()
    .min(1)
    .optional()
    .describe('Sentinel 监控的 master 名'),
  [EnvKey.REDIS_PASSWORD]: z
    .string()
    .optional()
    .describe('Redis 口令；Sentinel 模式下通常留空并入下面的数据节点口令'),
  [EnvKey.REDIS_SENTINEL_PASSWORD]: z
    .string()
    .optional()
    .describe('Sentinel 节点口令'),
  [EnvKey.RABBITMQ_URL]: rabbitMqUrl.describe(
    'RabbitMQ 连接串；未配置时跨服务投递退回进程内事件',
  ),
  // Must be a *topic* exchange: routing keys are `<domain>.<action>`.
  [EnvKey.RABBITMQ_EXCHANGE]: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]*$/, 'validation.field.invalid')
    .default('lucent.events')
    .describe('RabbitMQ 交换机名'),
  [EnvKey.RABBITMQ_CONFIRM_TIMEOUT_SECONDS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(60)
    .default(10)
    .describe('发布确认超时（秒）；超时即视为投递失败'),

  // ── JWT (secrets in .env; TTLs non-sensitive with defaults) ─────
  [EnvKey.JWT_ACCESS_SECRET]: z
    .string()
    .min(32)
    .describe('访问令牌签名密钥，至少 32 字符'),
  [EnvKey.JWT_REFRESH_SECRET]: z
    .string()
    .min(32)
    .describe('刷新令牌签名密钥，至少 32 字符；必须与访问令牌不同'),
  [EnvKey.JWT_ACCESS_TTL]: z
    .string()
    .default('7200')
    .describe('访问令牌有效期（秒）'),
  [EnvKey.JWT_REFRESH_TTL]: z
    .string()
    .default('2592000')
    .describe('刷新令牌有效期（秒）；轮换后旧令牌立即作废'),
  [EnvKey.JWT_ISSUER]: z
    .string()
    .default('lucent-api')
    .describe('令牌签发方标识'),
  [EnvKey.JWT_AUDIENCE]: z
    .string()
    .default('luminous-app')
    .describe('令牌受众标识'),

  // ── Admin console (static SPA mount) ─────────────────────────────
  // 管理控制台 SPA:由后端同源挂载在 /admin。默认开启;设为 'false' 时不注册任何
  // 静态路由(完全托付给外部 Web 服务器)。ADMIN_CONSOLE_DIR 用于指向仓库外的
  // 构建产物,未设置时按仓库内 admin/dist 解析。
  [EnvKey.ADMIN_CONSOLE_ENABLED]: z
    .enum(['true', 'false'])
    .default('true')
    .describe('是否由本进程托管 /admin 静态产物'),
  [EnvKey.ADMIN_CONSOLE_DIR]: optionalString.describe(
    '控制台构建产物目录；指向仓库外构建时使用',
  ),
  // Admin HTTP API (`/api/v1/admin/*`). Independent of the SPA mount so a
  // self-host can keep the API while serving the UI elsewhere, or drop both.
  [EnvKey.ADMIN_API_ENABLED]: z
    .enum(['true', 'false'])
    .default('true')
    .describe('是否装载 AdminModule（/api/v1/admin）'),
  // GraphQL 用户面 API 总开关（`/api/v1/graphql`）。打开即通过生成器暴露
  // OpenAPI 过滤后的全量用户能力；关闭时模块不进入依赖图。
  [EnvKey.GRAPHQL_ENABLED]: z
    .enum(['true', 'false'])
    .default('true')
    .describe('是否装载 GraphQL 用户面 API（/api/v1/graphql）'),

  // ── AI provider (secrets in .env; base URL/model also via env) ────
  // The base URLs use `optionalEmptyUri`: every env file ships the whole AI
  // block with blank values, and blank is the intended "role not configured"
  // state. A present-but-blank value still reaches the schema as *present*, so
  // plain `z.url()` would reject the shipped template. The "all keys in a role
  // group are set, or none are" rule lives in the superRefine below.
  [EnvKey.AI_PROVIDER]: z
    .enum(OPERATOR_AI_PROVIDER_CHOICES)
    .optional()
    .describe(
      '运营角色线协议：空=关闭；openai-compatible（别名 openai-completions）或 MODEL_PROTOCOLS 之一',
    ),
  [EnvKey.AI_ANALYSIS_API_KEY]: optionalString.describe('分析角色的 API key'),
  [EnvKey.AI_ANALYSIS_BASE_URL]: optionalEmptyUri.describe(
    '分析角色的接入地址；留空则不启用该角色',
  ),
  [EnvKey.AI_ANALYSIS_MODEL]: optionalString.describe(
    '分析角色的模型名；缺失时今日分析与报告摘要退回确定性文案',
  ),
  [EnvKey.AI_VISION_API_KEY]: optionalString.describe(
    '视觉角色的 API key（餐食与药盒识别）',
  ),
  [EnvKey.AI_VISION_BASE_URL]: optionalEmptyUri.describe('视觉角色的接入地址'),
  [EnvKey.AI_VISION_MODEL]: optionalString.describe('视觉角色的模型名'),
  [EnvKey.AI_LANGUAGE_API_KEY]: optionalString.describe(
    '语言角色的 API key（自然语言转结构化记录）',
  ),
  [EnvKey.AI_LANGUAGE_BASE_URL]:
    optionalEmptyUri.describe('语言角色的接入地址'),
  [EnvKey.AI_LANGUAGE_MODEL]: optionalString.describe('语言角色的模型名'),
  [EnvKey.AI_CHAT_API_KEY]: optionalString.describe(
    '对话角色的 API key（助手与图查询生成）',
  ),
  [EnvKey.AI_CHAT_BASE_URL]: optionalEmptyUri.describe('对话角色的接入地址'),
  [EnvKey.AI_CHAT_MODEL]: optionalString.describe('对话角色的模型名'),
  [EnvKey.AI_CHAT_COMPRESSION_API_KEY]:
    optionalString.describe('会话压缩角色的 API key'),
  [EnvKey.AI_CHAT_COMPRESSION_BASE_URL]:
    optionalEmptyUri.describe('会话压缩角色的接入地址'),
  [EnvKey.AI_CHAT_COMPRESSION_MODEL]:
    optionalString.describe('会话压缩角色的模型名'),
  [EnvKey.AI_EMBEDDING_API_KEY]: optionalString.describe('嵌入角色的 API key'),
  [EnvKey.AI_EMBEDDING_BASE_URL]:
    optionalEmptyUri.describe('嵌入角色的接入地址'),
  [EnvKey.AI_EMBEDDING_MODEL]: optionalString.describe('嵌入角色的模型名'),
  [EnvKey.AI_EMBEDDING_DIMENSION]: z.coerce
    .number()
    .int()
    .min(1)
    .max(4096)
    .default(1536)
    .describe('嵌入向量维度；必须与已建索引的维度一致，改维度需重建索引'),
  [EnvKey.AI_SAFETY_FORBIDDEN_PATTERNS]:
    optionalString.describe('内容安全策略的额外禁用词表，逗号分隔'),
  // Semantic reasoning-mode control: `auto` (default) leaves the provider
  // detection untouched, so an upgrade without these variables changes nothing.
  [EnvKey.AI_THINKING]: thinkingModeSchema
    .default('auto')
    .describe('是否允许模型启用思考模式的总开关；流式工具调用链路会自动关闭'),
  [EnvKey.AI_ANALYSIS_THINKING]:
    optionalThinkingMode.describe('分析角色是否启用思考模式'),
  [EnvKey.AI_VISION_THINKING]:
    optionalThinkingMode.describe('视觉角色是否启用思考模式'),
  [EnvKey.AI_LANGUAGE_THINKING]:
    optionalThinkingMode.describe('语言角色是否启用思考模式'),
  [EnvKey.AI_CHAT_THINKING]:
    optionalThinkingMode.describe('对话角色是否启用思考模式'),
  [EnvKey.AI_CHAT_COMPRESSION_THINKING]:
    optionalThinkingMode.describe('会话压缩角色是否启用思考模式'),

  // ── Mail (driver/host/port/from non-sensitive; user/pass sensitive) ──
  [EnvKey.MAIL_DRIVER]: z
    .enum(['log', 'smtp'])
    .default('log')
    .describe('邮件发送通道：smtp 或 log（只打日志不真发）'),
  [EnvKey.MAIL_HOST]: z
    .string()
    .default('smtp.example.com')
    .describe('SMTP 主机'),
  [EnvKey.MAIL_PORT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(587)
    .describe('SMTP 端口'),
  [EnvKey.MAIL_FROM]: z
    .string()
    .default('noreply@example.com')
    .describe('发件人地址'),
  [EnvKey.MAIL_USER]: optionalString.describe('SMTP 用户名'),
  [EnvKey.MAIL_PASS]: optionalString.describe('SMTP 口令；只从环境注入'),
  [EnvKey.MAIL_QUEUE_MAX_ATTEMPTS]: z.coerce
    .number()
    .int()
    .min(1)
    .max(20)
    .default(3)
    .describe('邮件队列任务的最大重试次数'),
  [EnvKey.MAIL_QUEUE_BACKOFF_DELAY_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .default(5000)
    .describe('邮件重试的退避基准间隔（毫秒）'),
  [EnvKey.MAIL_QUEUE_WORKER_CONCURRENCY]: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(3)
    .describe('邮件队列 worker 并发数'),
  [EnvKey.MAIL_QUEUE_COMPLETE_AGE_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(86400)
    .describe('已完成任务在队列里的保留时长（秒）'),
  [EnvKey.MAIL_QUEUE_FAIL_AGE_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(604800)
    .describe('失败任务在队列里的保留时长（秒）'),
  [EnvKey.MAIL_QUEUE_COMPLETE_MAX_COUNT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(1000)
    .describe('已完成任务的保留条数上限'),
  [EnvKey.MAIL_QUEUE_FAIL_MAX_COUNT]: z.coerce
    .number()
    .int()
    .min(1)
    .default(5000)
    .describe('失败任务的保留条数上限'),

  // ── OAuth provider credentials (sensitive, in .env) ─────────────
  [EnvKey.WECHAT_WEB_APP_ID]: optionalString.describe('微信网页登录的 AppID'),
  [EnvKey.WECHAT_WEB_APP_SECRET]: optionalString.describe(
    '微信网页登录的 AppSecret；只从环境注入',
  ),
  [EnvKey.WECHAT_WEB_REDIRECT_URI]: optionalEmptyUri.describe(
    '微信网页登录回调地址，必须与控制台配置一致',
  ),
  [EnvKey.WECHAT_MOBILE_APP_ID]:
    optionalString.describe('微信移动端登录的 AppID'),
  [EnvKey.WECHAT_MOBILE_APP_SECRET]:
    optionalString.describe('微信移动端登录的 AppSecret'),

  [EnvKey.APPLE_APP_ID]: optionalString.describe(
    'Sign in with Apple 的 Service ID',
  ),
  [EnvKey.APPLE_CLIENT_SECRET]: optionalString.describe(
    'Sign in with Apple 的客户端密钥（JWT 形式，需定期轮换）',
  ),
  [EnvKey.QQ_APP_ID]: optionalString.describe('QQ 互联 AppID'),
  [EnvKey.QQ_APP_SECRET]: optionalString.describe('QQ 互联 AppKey'),
  [EnvKey.QQ_REDIRECT_URI]: optionalEmptyUri.describe('QQ 登录回调地址'),

  [EnvKey.GOOGLE_CLIENT_ID]: optionalString.describe('Google OAuth 客户端 ID'),
  [EnvKey.GOOGLE_CLIENT_SECRET]:
    optionalString.describe('Google OAuth 客户端密钥'),
  [EnvKey.GOOGLE_REDIRECT_URI]: optionalUri.describe('Google 登录回调地址'),

  // ── OIDC upstreams: Logto (OAuth aggregation) / Pocket ID (passkey) ──
  [EnvKey.LOGTO_ISSUER]: optionalEmptyUri.describe('Logto OIDC issuer URL'),
  [EnvKey.LOGTO_CLIENT_ID]: optionalString.describe('Logto OIDC client ID'),
  [EnvKey.LOGTO_CLIENT_SECRET]: optionalString.describe(
    'Logto OIDC client secret；只从环境注入',
  ),
  [EnvKey.LOGTO_REDIRECT_URI]: optionalEmptyUri.describe(
    'Logto 默认回调地址（客户端未传 callbackUri 时使用）',
  ),
  [EnvKey.POCKET_ID_ISSUER]: optionalEmptyUri.describe(
    'Pocket ID OIDC issuer URL',
  ),
  [EnvKey.POCKET_ID_CLIENT_ID]: optionalString.describe(
    'Pocket ID OIDC client ID',
  ),
  [EnvKey.POCKET_ID_CLIENT_SECRET]: optionalString.describe(
    'Pocket ID OIDC client secret；只从环境注入',
  ),
  [EnvKey.POCKET_ID_REDIRECT_URI]: optionalEmptyUri.describe(
    'Pocket ID 默认回调地址（客户端未传 callbackUri 时使用）',
  ),

  // ── Cloudflare Turnstile (human verification) ───────────────────
  // Empty = challenge disabled and every request passes. That default keeps
  // local dev and the e2e suite runnable without Cloudflare credentials;
  // production is expected to set both keys.
  [EnvKey.TURNSTILE_SECRET_KEY]: optionalString.describe(
    'Cloudflare Turnstile 服务端校验密钥；留空则不启用',
  ),
  [EnvKey.TURNSTILE_SITE_KEY]: optionalString.describe(
    'Turnstile 站点公钥，由 GET /auth/captcha 下发给客户端',
  ),

  // ── A2UI generative surfaces ────────────────────────────────────
  // The catalog id the client advertises as the model's `createSurface.catalogId`.
  // Optional: empty means "not configured", and the prompt then avoids pinning
  // an id instead of inventing one. Deployments that publish a catalog set it.
  [EnvKey.A2UI_CATALOG_ID]: optionalString.describe(
    '生成式界面词汇表的目录标识，客户端按它取受限词汇表',
  ),

  // ── Tencent COS (secrets in .env; region/expiry non-sensitive defaults) ──
  [EnvKey.TENCENT_COS_SECRET_ID]: optionalString.describe(
    '腾讯云 COS SecretId（图片直传签名）',
  ),
  [EnvKey.TENCENT_COS_SECRET_KEY]: optionalString.describe(
    '腾讯云 COS SecretKey；只从环境注入',
  ),
  [EnvKey.TENCENT_COS_BUCKET]: optionalString.describe('腾讯云 COS 存储桶名'),
  [EnvKey.TENCENT_COS_PUBLIC_BASE_URL]: httpUrl.describe(
    'COS 对外访问的基础地址，用于拼接下载链接',
  ),
  [EnvKey.TENCENT_COS_REGION]: z
    .string()
    .default('ap-guangzhou')
    .describe('腾讯云 COS 地域'),
  [EnvKey.TENCENT_COS_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('COS 上传签名有效期（秒）'),
  [EnvKey.TENCENT_COS_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760)
    .describe('COS 单次上传体积上限（字节）'),
  [EnvKey.TENCENT_COS_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('COS 下载签名有效期（秒）'),

  // ── Storage provider selection ──────────────────────────────────
  [EnvKey.STORAGE_PROVIDER]: z
    .enum(['s3', 'tencent-cos', 'ali-oss', 'local'])
    .default('s3')
    .describe(
      '对象存储实现：s3 / tencent-cos / ali-oss / local；决定启用哪一组密钥',
    ),
  [EnvKey.STORAGE_LOCAL_DIR]: z
    .string()
    .default('./data/object-storage')
    .describe('STORAGE_PROVIDER=local 时的磁盘根目录'),
  [EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL]: z
    .string()
    .default('')
    .describe(
      'local 对象的对外基址（如 http://host:3000/local-objects）；启用 local 时必填',
    ),
  [EnvKey.STORAGE_LOCAL_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10_485_760)
    .describe('local 单次上传体积上限（字节）'),
  [EnvKey.STORAGE_LOCAL_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('local 上传签名有效期（秒）'),
  [EnvKey.STORAGE_LOCAL_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('local 下载签名有效期（秒）'),

  // ── Aliyun OSS dedicated SDK (secrets in .env; defaults inline) ──
  [EnvKey.ALIYUN_OSS_ACCESS_KEY_ID]: optionalString.describe(
    '阿里云 OSS AccessKeyId',
  ),
  [EnvKey.ALIYUN_OSS_ACCESS_KEY_SECRET]: optionalString.describe(
    '阿里云 OSS AccessKeySecret；只从环境注入',
  ),
  [EnvKey.ALIYUN_OSS_BUCKET]: z
    .string()
    .default('')
    .describe('阿里云 OSS 存储桶名'),
  [EnvKey.ALIYUN_OSS_REGION]: z
    .string()
    .default('oss-cn-hangzhou')
    .describe('阿里云 OSS 地域'),
  [EnvKey.ALIYUN_OSS_ENDPOINT]: z
    .string()
    .default('')
    .describe('阿里云 OSS 服务端点'),
  [EnvKey.ALIYUN_OSS_PUBLIC_BASE_URL]:
    httpUrl.describe('OSS 对外访问的基础地址'),
  [EnvKey.ALIYUN_OSS_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('OSS 上传签名有效期（秒）'),
  [EnvKey.ALIYUN_OSS_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760)
    .describe('OSS 单次上传体积上限（字节）'),
  [EnvKey.ALIYUN_OSS_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('OSS 下载签名有效期（秒）'),

  // ── S3 storage (secrets in .env; endpoint/region/expiry defaults) ──
  [EnvKey.STORAGE_S3_ENDPOINT]: z
    .string()
    .default('')
    .describe('S3 兼容存储的服务端端点（容器内部访问）'),
  [EnvKey.STORAGE_S3_CLIENT_ENDPOINT]: z
    .string()
    .default('')
    .describe('S3 客户端端点，用于生成浏览器可用的签名地址'),
  [EnvKey.STORAGE_S3_EXTERNAL_ENDPOINT]: z
    .string()
    .default('')
    .describe('S3 外部端点，跨网络访问时使用'),
  [EnvKey.STORAGE_S3_PUBLIC_BASE_URL]: z
    .string()
    .default('')
    .describe('S3 对外访问的基础地址'),
  [EnvKey.STORAGE_S3_ACCESS_KEY]: optionalString.describe('S3 Access Key'),
  [EnvKey.STORAGE_S3_SECRET_KEY]: optionalString.describe(
    'S3 Secret Key；只从环境注入',
  ),
  [EnvKey.STORAGE_S3_BUCKET]: z.string().default('').describe('S3 存储桶名'),
  [EnvKey.STORAGE_S3_REGION]: z
    .string()
    .default('us-east-1')
    .describe('S3 地域，签名计算需要'),
  [EnvKey.STORAGE_S3_UPLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('S3 上传签名有效期（秒）'),
  [EnvKey.STORAGE_S3_MAX_UPLOAD_BYTES]: z.coerce
    .number()
    .int()
    .min(1)
    .default(10485760)
    .describe('S3 单次上传体积上限（字节）'),
  [EnvKey.STORAGE_S3_DOWNLOAD_EXPIRES_SECONDS]: z.coerce
    .number()
    .int()
    .min(60)
    .default(600)
    .describe('S3 下载签名有效期（秒）'),

  // ── Push provider (JPush secrets when selected) ─────────────────
  [EnvKey.PUSH_PROVIDER]: z
    .enum(['none', 'log', 'jpush'])
    .default('none')
    .describe(
      '推送实现：none 关闭 / log 仅记日志 / jpush 极光；选 jpush 时才要求密钥',
    ),
  [EnvKey.JPUSH_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe(
      '遗留开关：PUSH_PROVIDER 为 none 且本项为 true 时仍选用 jpush；新部署请用 PUSH_PROVIDER',
    ),
  [EnvKey.JPUSH_APP_KEY]: optionalString.describe(
    '极光推送 AppKey；留空则远程推送静默关闭',
  ),
  [EnvKey.JPUSH_MASTER_SECRET]: optionalString.describe(
    '极光推送 MasterSecret；只从环境注入',
  ),
  [EnvKey.JPUSH_APNS_PRODUCTION]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('推送是否走 APNs 生产环境'),
  [EnvKey.JPUSH_API_BASE_URL]: z
    .string()
    .default('https://api.jpush.cn')
    .describe('极光推送 API 地址；自建或代理时覆盖'),

  // ── LightRAG sidecar client (Chinese prose retrieval) ───────────
  // 默认关闭:未开启时工具返回"未配置"信封而不报错(计划 §4.1)。
  // LIGHTRAG_API_KEY 在启用时为必填,由 assertLightragEnvironment 交叉校验。
  [EnvKey.LIGHTRAG_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否启用中文说明书语义检索旁路'),
  [EnvKey.LIGHTRAG_BASE_URL]: z
    .string()
    .default(LIGHTRAG_DEFAULT_BASE_URL)
    .describe('LightRAG 服务地址'),
  [EnvKey.LIGHTRAG_API_KEY]: optionalString.describe('LightRAG 接入令牌'),
  [EnvKey.LIGHTRAG_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(60000)
    .default(LIGHTRAG_DEFAULT_TIMEOUT_MS)
    .describe('LightRAG 普通检索超时（毫秒）'),
  // 图模式的独立预算。上限放到 120000（与 SEMANTICA_TIMEOUT_MS 同级）而不是
  // 复用上面那个 60000 天花板：实测最慢的 global 已到 28.5s，60s 顶格后没有余量。
  [EnvKey.LIGHTRAG_GRAPH_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(120000)
    .default(LIGHTRAG_GRAPH_DEFAULT_TIMEOUT_MS)
    .describe('LightRAG 图模式检索超时（毫秒）'),
  // 逗号分隔的来源列表,含义是"这些来源的图已经建好了"。
  // 空串是合法值(没有任何来源建图 → 图模式全禁,回到旧行为),所以不能只做非空校验。
  [EnvKey.LIGHTRAG_GRAPH_SOURCES]: z
    .string()
    .default(LIGHTRAG_DEFAULT_GRAPH_SOURCES)
    .describe('图模式允许的来源清单，逗号分隔'),
  [EnvKey.LIGHTRAG_WORKSPACE_LEAFLET]: z
    .string()
    .default('leaflet')
    .describe('说明书语料所在 workspace 名'),
  [EnvKey.LIGHTRAG_WORKSPACE_QA]: z
    .string()
    .default('qa')
    .describe('医学问答语料所在 workspace 名；仅助手对话可用'),

  // ── Semantica sidecar client (English-side OAG) ─────────────────
  // 默认关闭:未开启时 reason_ontology 返回"未配置"信封而不报错。
  // 超时下限要大于 sidecar 自己的查询超时(默认 15s),否则
  // "查询太慢"会先被客户端掐断,拿不到 sidecar 的结构化超时报错。
  [EnvKey.SEMANTICA_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否启用英文本体推理侧车'),
  [EnvKey.SEMANTICA_BASE_URL]: z
    .string()
    .default(SEMANTICA_DEFAULT_BASE_URL)
    .describe('semantica-service 地址'),
  [EnvKey.SEMANTICA_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(120000)
    .default(SEMANTICA_DEFAULT_TIMEOUT_MS)
    .describe('本体推理超时（毫秒）'),
  // 与 sidecar 的 API_TOKEN 是同一个值。和 LightRAG 一样属于"启用即必须能鉴权":
  // 没有默认密钥,所以只在 SEMANTICA_ENABLED=true 时强制(见下方 superRefine)。
  [EnvKey.SEMANTICA_API_KEY]: optionalString.describe('本体推理接入令牌'),

  // ── Hypergraph sidecar client (TypeDB knowledge hypergraph) ─────
  // 与上面那条并存:那是本体图谱,这是知识超图谱。默认关闭,关闭时
  // query_hypergraph 返回"未配置"信封而不报错。
  [EnvKey.HYPERGRAPH_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否启用知识超图谱侧车'),
  [EnvKey.HYPERGRAPH_GRPC_TARGET]: z
    .string()
    .default(HYPERGRAPH_DEFAULT_GRPC_TARGET)
    .describe('hypergraph 服务 gRPC 目标(host:port)'),
  [EnvKey.HYPERGRAPH_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(120000)
    .default(HYPERGRAPH_DEFAULT_TIMEOUT_MS)
    .describe('超图查询超时（毫秒）'),
  [EnvKey.HYPERGRAPH_MAX_LIMIT]: z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(HYPERGRAPH_DEFAULT_MAX_LIMIT)
    .describe('单次超图查询返回给模型的行数上界'),
  [EnvKey.HYPERGRAPH_API_TOKEN]: optionalString.describe('超图服务接入令牌'),

  // ── Mem0 sidecar client (long-term memory) ──────────────────────
  // 默认关闭:未开启时记忆块为空、检索工具返回"未配置"信封而不报错。
  // API_KEY 是 Mem0 setup wizard 首启生成的 m0sk_...,只在启用时强制。
  [EnvKey.MEM0_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否启用 mem0 记忆侧车'),
  [EnvKey.MEM0_BASE_URL]: z
    .string()
    .default(MEM0_DEFAULT_BASE_URL)
    .describe('mem0 服务地址'),
  [EnvKey.MEM0_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(1000)
    .max(60000)
    .default(MEM0_DEFAULT_TIMEOUT_MS)
    .describe('mem0 调用超时（毫秒）'),
  [EnvKey.MEM0_API_KEY]: optionalString.describe('mem0 接入令牌'),
  // 用户连接器凭据的 AES-256-GCM 密钥（base64，解码后 32 字节）。
  // 生产环境强制；其它环境缺省时连接器只能以无凭据模式安装。
  [EnvKey.CONNECTOR_ENCRYPTION_KEY]: optionalString.describe(
    '连接器凭据加密密钥（base64，32 字节）',
  ),
  // 用户自配助手模型凭据的 AES-256-GCM 密钥（base64，32 字节），独立于连接器密钥。
  [EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY]: optionalString.describe(
    '助手模型凭据加密密钥（base64，32 字节）',
  ),
  [EnvKey.ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS]: optionalString.describe(
    '是否允许用户模型端点指向私网/回环地址（true/false）',
  ),
  [EnvKey.ASSISTANT_MODEL_OAUTH_CALLBACK_URL]:
    optionalString.describe('助手模型 OAuth 服务端回调地址'),
  [EnvKey.ASSISTANT_MODEL_OAUTH_APPS]: optionalString.describe(
    '助手模型 OAuth 应用 client id/secret 的 JSON 配置',
  ),

  // ── Neo4j 直连(业务只读图查询)────────────────────────────────
  // 全部可选:缺失即「未启用」,端点回 notConfigured 而不是启动失败。
  // CI 与本地大多没有图库,不能因为图不可达就起不来服务。
  // 口令与 SEMANTICA_API_KEY 同档:只从 `.env` 读,不进运行时快照。
  [EnvKey.NEO4J_URI]: optionalString.describe(
    'Neo4j Bolt 地址；业务只读图查询直连此处',
  ),
  [EnvKey.NEO4J_USER]: optionalString.describe('Neo4j 用户名'),
  [EnvKey.NEO4J_PASSWORD]: optionalString.describe('Neo4j 口令；只从环境注入'),
  [EnvKey.NEO4J_DATABASE]: optionalString.describe('Neo4j 数据库名'),
  [EnvKey.NEO4J_TX_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(500)
    .max(60000)
    .optional()
    .describe(
      '图查询事务级超时（毫秒）；驱动层超时不被服务端执行，必须设在事务层',
    ),

  // ── Amap weather (environment snapshot live source) ──────────────
  // Default off so the public snapshot stays on bundled static reference
  // values until an operator provides an Amap Web Service key. When enabled,
  // the snapshot endpoint uses live temperature/humidity for complete
  // coordinates and falls back to the static reference on upstream failure.
  [EnvKey.AMAP_WEATHER_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('环境快照是否使用高德天气 API 的实况温度与湿度'),
  [EnvKey.AMAP_WEATHER_KEY]: optionalString.describe(
    '高德 Web 服务 Key（天气查询与逆地理编码）；开启实况天气时必填',
  ),
  [EnvKey.AMAP_WEATHER_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(500)
    .max(15000)
    .default(AMAP_WEATHER_DEFAULT_TIMEOUT_MS)
    .describe('高德天气 API 单次请求超时（毫秒）'),

  // ── Metrics auth (sensitive, in .env) ────────────────────────────
  [EnvKey.METRICS_USER]: optionalString.describe(
    '指标端点的 Basic Auth 用户名；留空则不启用鉴权',
  ),
  [EnvKey.METRICS_PASSWORD]: optionalString.describe(
    '指标端点的 Basic Auth 口令',
  ),

  // ── Runtime configuration center (rnacos) ────────────────────────
  // 关闭时零网络调用、不加载原生模块;开启时由 assertRnacosEnvironment 强制
  // SERVER_ADDR 与凭据齐全。凭据只进适配器,不进快照、不进日志(计划 §3)。
  [EnvKey.RNACOS_ENABLED]: z
    .enum(['true', 'false'])
    .default('false')
    .describe('是否启用 rnacos 运行时配置中心'),
  [EnvKey.RNACOS_SERVER_ADDR]: optionalString.describe('rnacos 服务地址'),
  [EnvKey.RNACOS_NAMESPACE]: optionalString.describe('配置所在命名空间'),
  [EnvKey.RNACOS_GROUP]: z
    .string()
    .default('LUCENT_RUNTIME')
    .describe('配置分组名'),
  [EnvKey.RNACOS_DATA_ID]: z
    .string()
    .default('lucent-runtime-tuning.txt')
    .describe('配置文档标识'),
  [EnvKey.RNACOS_USERNAME]: optionalString.describe('rnacos 用户名'),
  [EnvKey.RNACOS_PASSWORD]: optionalString.describe('rnacos 口令'),
  [EnvKey.RNACOS_REQUEST_TIMEOUT_MS]: z.coerce
    .number()
    .int()
    .min(100)
    .max(60000)
    .default(5000)
    .describe(
      '配置中心请求超时（毫秒）；超时只影响本次能否改配置，不影响服务运行',
    ),

  // ── Testing (sensitive, in .env) ────────────────────────────────
  [EnvKey.TESTING_SHARED_SECRET]: optionalString.describe(
    '测试支撑端点的共享密钥；仅测试运行时设置，生产必须留空',
  ),
  [EnvKey.CHANNEL_SIDECAR_SECRET]: optionalString.describe(
    'apps/channel 侧车调用内部渠道 API 的共享密钥；未部署侧车时可留空',
  ),
  [EnvKey.CHANNEL_SIDECAR_BASE_URL]: optionalString.describe(
    'Lucent → apps/channel 出站基址（如 http://127.0.0.1:8787）；主动推送时需要',
  ),
  [EnvKey.CHANNEL_ENCRYPTION_KEY]: optionalString.describe(
    'IM 渠道 bot 凭证 AES-256-GCM 密钥（base64 32 字节）；未设时回退 CONNECTOR_ENCRYPTION_KEY',
  ),

  // ── Client operations (in .env) ─────────────────────────────────
  [EnvKey.SUPPORT_EMAIL]: z.email().optional().describe('应用内展示的支持邮箱'),
  [EnvKey.MIN_CLIENT_VERSION]: optionalString.describe(
    '允许访问的最低客户端版本；低于此版本由客户端提示升级',
  ),
  [EnvKey.LATEST_VERSION]: optionalString.describe(
    '客户端最新版本号，供关于页与升级提示使用',
  ),
  [EnvKey.DOWNLOAD_URL]:
    optionalString.describe('客户端下载地址，供关于页展示'),

  // ── Verification codes (non-sensitive, defaults) ────────────────
  [EnvKey.VERIFICATION_CODE_TTL_MS]: z.coerce
    .number()
    .int()
    .min(1)
    .default(300000)
    .describe('邮箱验证码有效期（毫秒）'),
  [EnvKey.VERIFICATION_COOLDOWN_MS]: z.coerce
    .number()
    .int()
    .min(0)
    .default(60000)
    .describe('同一邮箱再次发送验证码的冷却时间（毫秒）'),
  [EnvKey.VERIFICATION_RATE_LIMIT_WINDOW_MS]: z.coerce
    .number()
    .int()
    .min(1)
    .default(600000)
    .describe('验证码发送限流的窗口长度（毫秒）'),
  [EnvKey.VERIFICATION_RATE_LIMIT_MAX]: z.coerce
    .number()
    .int()
    .min(1)
    .default(20)
    .describe('验证码发送限流窗口内的最大次数'),
  [EnvKey.VERIFICATION_CODE_LENGTH]: z.coerce
    .number()
    .int()
    .min(4)
    .max(10)
    .default(6)
    .describe('验证码位数'),

  // ── OAuth state TTL (non-sensitive, default) ────────────────────
  [EnvKey.OAUTH_STATE_TTL_MS]: z.coerce
    .number()
    .int()
    .min(1)
    .default(600000)
    .describe('OAuth state 参数有效期（毫秒）；超时即拒绝回调'),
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
  assertConnectorEncryptionKey(config, report);
  assertChannelEncryptionKey(config, report);
  validateAssistantModelKey(config, report);
  assertStorageProviderEnvironment(config, report);
  assertJpushEnvironment(config, report);
  assertLightragEnvironment(config, report);
  assertSemanticaEnvironment(config, report);
  assertMem0Environment(config, report);
  assertAmapWeatherEnvironment(config, report);
  assertAiEnvironment(config, report);
  assertRnacosEnvironment(config, report);
  assertReverseProxyEnvironment(config, report);
  assertVectorProviderEnvironment(config, report);
  assertOidcEnvironment(config, report);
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

function assertConnectorEncryptionKey(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const raw = config[EnvKey.CONNECTOR_ENCRYPTION_KEY]?.trim() ?? '';
  if (raw.length === 0) return;
  if (decodeSecretBoxKey(raw) == null) {
    report(
      `${EnvKey.CONNECTOR_ENCRYPTION_KEY} must be base64 that decodes to 32 bytes`,
    );
  }
}

function assertChannelEncryptionKey(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const raw = config[EnvKey.CHANNEL_ENCRYPTION_KEY]?.trim() ?? '';
  if (raw.length === 0) return;
  if (decodeSecretBoxKey(raw) == null) {
    report(
      `${EnvKey.CHANNEL_ENCRYPTION_KEY} must be base64 that decodes to 32 bytes`,
    );
  }
}

function validateAssistantModelKey(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const raw = config[EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY]?.trim() ?? '';
  if (raw.length > 0 && decodeSecretBoxKey(raw) == null) {
    report(
      `${EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY} must be base64 that decodes to 32 bytes`,
    );
  }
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
    EnvKey.CONNECTOR_ENCRYPTION_KEY,
    EnvKey.ASSISTANT_MODEL_ENCRYPTION_KEY,
  ] as const;

  const missing = missingKeys.filter((key) => !config[key]);

  if (missing.length > 0) {
    report(
      `Missing required production environment variables: ${missing.join(', ')}`,
    );
  }
}

/**
 * Choice slot: only the selected STORAGE_PROVIDER's secrets are required.
 * Leftover keys for other providers are ignored so templates can ship all
 * blocks blank without failing validation.
 */
function assertStorageProviderEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const provider = config[EnvKey.STORAGE_PROVIDER];

  if (provider === 'tencent-cos') {
    const requiredKeys = [
      EnvKey.TENCENT_COS_SECRET_ID,
      EnvKey.TENCENT_COS_SECRET_KEY,
      EnvKey.TENCENT_COS_BUCKET,
    ] as const;
    const missingKeys = requiredKeys.filter(
      (key) => !(config[key] ?? '').trim(),
    );
    if (missingKeys.length > 0) {
      report(
        `STORAGE_PROVIDER=tencent-cos but missing: ${missingKeys.join(', ')}`,
      );
    }
    return;
  }

  if (provider === 'ali-oss') {
    const requiredKeys = [
      EnvKey.ALIYUN_OSS_ACCESS_KEY_ID,
      EnvKey.ALIYUN_OSS_ACCESS_KEY_SECRET,
      EnvKey.ALIYUN_OSS_BUCKET,
    ] as const;
    const missingKeys = requiredKeys.filter(
      (key) => !(config[key] ?? '').trim(),
    );
    if (missingKeys.length > 0) {
      report(`STORAGE_PROVIDER=ali-oss but missing: ${missingKeys.join(', ')}`);
    }
    return;
  }

  if (provider === 'local') {
    if (!config[EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL].trim()) {
      report(
        `STORAGE_PROVIDER=local but ${EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL} is missing`,
      );
    }
    return;
  }

  // s3 (default): require access keys + bucket when any S3 secret is present,
  // or always in production — keep soft for local/dev blank templates.
  const s3Keys = [
    EnvKey.STORAGE_S3_ACCESS_KEY,
    EnvKey.STORAGE_S3_SECRET_KEY,
    EnvKey.STORAGE_S3_BUCKET,
  ] as const;
  const hasAny = s3Keys.some((key) => (config[key] ?? '').trim());
  if (!hasAny) {
    return;
  }
  const missingKeys = s3Keys.filter((key) => !(config[key] ?? '').trim());
  if (missingKeys.length > 0) {
    report(`STORAGE_PROVIDER=s3 but incomplete: ${missingKeys.join(', ')}`);
  }
}

function assertJpushEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (
    resolvePushProviderId({
      [EnvKey.PUSH_PROVIDER]: config[EnvKey.PUSH_PROVIDER],
      [EnvKey.JPUSH_ENABLED]: config[EnvKey.JPUSH_ENABLED],
    }) !== 'jpush'
  ) {
    return;
  }

  const credentialKeys = [
    EnvKey.JPUSH_APP_KEY,
    EnvKey.JPUSH_MASTER_SECRET,
  ] as const;
  const missingKeys = credentialKeys.filter(
    (key) => !(config[key] ?? '').trim(),
  );
  if (missingKeys.length > 0) {
    report(
      `PUSH_PROVIDER=jpush (or legacy JPUSH_ENABLED) but missing: ${missingKeys.join(', ')}`,
    );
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

/**
 * Amap weather is an external public data source: disabled by default, and
 * enabling it without a key would silently keep serving static reference data
 * while the operator believes live weather is on. Fail fast instead.
 */
function assertAmapWeatherEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  if (config[EnvKey.AMAP_WEATHER_ENABLED] !== 'true') {
    return;
  }

  if (!(config[EnvKey.AMAP_WEATHER_KEY] ?? '').trim()) {
    report(
      `AMAP_WEATHER_ENABLED is true but ${EnvKey.AMAP_WEATHER_KEY} is missing`,
    );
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
      `AI_PROVIDER is required when any AI role is configured; expected openai-compatible or a MODEL_PROTOCOLS value`,
    );
  } else if (resolveOperatorProtocol(provider) == null) {
    report(
      `AI_PROVIDER=${provider} is not a supported operator protocol (openai-compatible or MODEL_PROTOCOLS)`,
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
 * Reverse proxy / TLS: when `REVERSE_PROXY` is not `none`, the edge terminates
 * TLS (or HTTP) and Nest must trust `X-Forwarded-*`. Domain is required for
 * Host / ACME. We do not require ACME email (Caddy can omit it); nginx uses
 * mounted certificates under `infra/proxy/certs/`.
 */
function assertReverseProxyEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const proxy = config[EnvKey.REVERSE_PROXY].trim();
  if (proxy === 'none') {
    return;
  }

  if (!(config[EnvKey.PROXY_DOMAIN] ?? '').trim()) {
    report(
      `REVERSE_PROXY=${proxy} requires ${EnvKey.PROXY_DOMAIN} (public hostname for Host / ACME)`,
    );
  }

  if ((config[EnvKey.TRUST_PROXY] ?? '').trim() !== 'true') {
    report(
      `REVERSE_PROXY=${proxy} requires ${EnvKey.TRUST_PROXY}=true (Nest must trust X-Forwarded-* from the edge)`,
    );
  }
}

/**
 * External vector stores need a reachable URL; pgvector/none use DATABASE_URL
 * or soft-disable and do not require extra keys here (extension presence is
 * probed at runtime, not at zod boot).
 */
function assertVectorProviderEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const provider = config[EnvKey.VECTOR_PROVIDER];
  if (provider === 'milvus' && !(config[EnvKey.MILVUS_URL] ?? '').trim()) {
    report(`VECTOR_PROVIDER=milvus requires ${EnvKey.MILVUS_URL}`);
  }
  if (provider === 'qdrant' && !(config[EnvKey.QDRANT_URL] ?? '').trim()) {
    report(`VECTOR_PROVIDER=qdrant requires ${EnvKey.QDRANT_URL}`);
  }
  if (provider === 'chroma' && !(config[EnvKey.CHROMA_URL] ?? '').trim()) {
    report(`VECTOR_PROVIDER=chroma requires ${EnvKey.CHROMA_URL}`);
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
 * Logto / Pocket ID OIDC 配置成组出现：要么三项凭证齐全，要么整组留空
 * （provider 不启用）。只填一部分属于配置错误，启动期直接报出缺哪个键。
 */
function assertOidcEnvironment(
  config: EnvironmentVariables,
  report: (message: string) => void,
): void {
  const groups = [
    {
      name: 'Logto',
      keys: [
        EnvKey.LOGTO_ISSUER,
        EnvKey.LOGTO_CLIENT_ID,
        EnvKey.LOGTO_CLIENT_SECRET,
      ] as const,
    },
    {
      name: 'Pocket ID',
      keys: [
        EnvKey.POCKET_ID_ISSUER,
        EnvKey.POCKET_ID_CLIENT_ID,
        EnvKey.POCKET_ID_CLIENT_SECRET,
      ] as const,
    },
  ] as const;
  for (const group of groups) {
    const present = group.keys.filter(
      (key) => (config[key] ?? '').trim() !== '',
    );
    if (present.length === 0 || present.length === group.keys.length) continue;
    const missing = group.keys.filter(
      (key) => (config[key] ?? '').trim() === '',
    );
    report(
      `Incomplete ${group.name} OIDC configuration: ${missing.join(', ')}`,
    );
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
