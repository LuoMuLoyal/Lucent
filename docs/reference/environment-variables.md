---
type: reference
title: 环境变量
description: 环境变量与本地基线。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-owner: backend
---

# Environment Variables

本文件是环境变量完整参考(唯一事实源);本地环境与运行时基线也在此文件。
所有运行时配置统一通过环境变量管理,敏感值在 `.env.*` 文件中,非敏感值附带默认值。

## 自托管能力声明（toggle / choice）

可插拔组件只允许两种声明（目录：`apps/monolith/src/config/capabilities/catalog.ts`；
`GET /api/v1/admin/dependencies` 的 `capabilities` 数组按此解析）：

| 形态       | env 形状                                  | 例子                                                                                                                      |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **toggle** | `FOO_ENABLED=true\|false`                 | `LIGHTRAG_ENABLED`、`MEM0_ENABLED`、`MCP_ENABLED`、`ADMIN_API_ENABLED`、`OTEL_ENABLED`                                    |
| **choice** | `FOO_PROVIDER` / `FOO_DRIVER` / mode 枚举 | `STORAGE_PROVIDER`、`MAIL_DRIVER`、`AI_PROVIDER`、`VECTOR_PROVIDER`、`PUSH_PROVIDER`、`OTEL_EXPORTER_MODE`、`WORKER_MODE` |

所有权：

- **lucent**：Nest 绑定实现（如对象存储、推送）；compose 用 `profilesByChoice`（例：仅
  `STORAGE_PROVIDER=s3` 对应 `rustfs`）。
- **sidecar**：Lucent 只开关 / 调 HTTP；后端在 `infra/<sidecar>/.env`（例：LightRAG
  的 `LIGHTRAG_*_STORAGE`，官方变体见 `infra/lightrag/.env.example` 与
  `.env.neo4j.example` / `.env.memgraph.example`）。

规则：

- 只有声明为启用 / 选中的实现，才强制对应密钥；其它实现的残留键忽略。
- Compose 主站可选进程用 **profile** 对齐声明（`compose.yaml` 文件头）；`mq` /
  `orchestrator` / `sentinel` 为 catalog 豁免 profile。默认 `docker compose up -d`
  只起 postgres / redis / app（`WORKER_MODE` 默认 `full`）。
- `OTEL_EXPORTER_MODE=bundled` 且 `OTEL_ENABLED=true` 才起 `observability`；
  `external` 时自备 OTLP 端点。
- `PUSH_PROVIDER`：`none` / `log` / `jpush`。遗留 `JPUSH_ENABLED=true` 仅在
  `PUSH_PROVIDER` 为默认 `none` 时仍选用 jpush。
- `VECTOR_PROVIDER`：`pgvector`（默认，需 `CREATE EXTENSION vector`）/
  `milvus` / `qdrant` / `chroma` / `none`。外置时分别要求 `MILVUS_URL` /
  `QDRANT_URL` / `CHROMA_URL`。LightRAG 自有向量库仍在 sidecar env。
- `ADMIN_CONSOLE_ENABLED` 只管 `/admin` SPA 挂载；`ADMIN_API_ENABLED` 控制是否装载
  `AdminModule`（`/api/v1/admin/*`）。

## 配置加载方式

Env 文件仅本地使用、不入库(`.env.development|production|test` 及对应 `.local` 覆盖);
模板为 `.env.development.example` / `.env.test.example` / `.env.production.example`；
自托管最小集另有 `.env.lite.example`（对齐 `capabilities.json` 的 `presets.lite`）。
加载优先级从高到低:`.env.<NODE_ENV>.local` → `.env.<NODE_ENV>`,没有根 `.env` 回退;
运行时、Prisma CLI 与药品导入脚本共用同一解析顺序(`src/config/env/env-file-paths.ts`)。

**全部配置均从环境变量读取**,非敏感默认值统一定义在 zod 校验层
(`src/config/env/environment.validation.ts` 的 `.default()`);敏感值
(API key、数据库 URL、secret)经 `.env.*` 注入。
业务代码统一通过 `configService.get(EnvKey.X)` 读取(启动早期引导代码除外),
未设置的键自动使用 zod 校验层定义的默认值,无需额外配置文件。

## 本地开发基线

- Development DB:`postgres/postgres@127.0.0.1:5432/lucent`;Test/e2e DB:
  `postgres/postgres@127.0.0.1:5432/test`(同实例、独立 database);Redis:`redis://127.0.0.1:6379`;
  RabbitMQ:`amqp://lucent:lucent-dev-rabbit@127.0.0.1:5672`(管理台 15672)
- Global prefix `/api`,URI 版本默认 `1`;管理控制台 `/admin`(SPA,由后端同源挂载)
- 健康探针:`/api/v1/health/live`(纯进程存活,容器 healthcheck 用它)、
  `/api/v1/health/ready`(进程 + PostgreSQL + Redis,关键依赖不可用返回 503)、
  `/api/v1/health/deep`(诊断,含逐组件耗时)。存活与就绪分开:容器探针只应打 live,
  否则依赖故障会被误判为进程故障。
- 启动顺序:`pnpm dev:stack` → `pnpm db:migrate` → `pnpm start:dev`
- `pnpm dev:stack`(`compose.dev.yaml`)以 `pgvector/pgvector:pg18` 启动
  **一个** postgres-dev 实例,它同时承载 `lucent`(开发)与 `test`(e2e)两个
  database——Assistant RAG 的向量索引与查询依赖 `CREATE EXTENSION vector`;
  同时启动 RustFS(S3 兼容自建对象存储,S3 API 端口 9000、
  管理控制台 9001,`STORAGE_PROVIDER=s3` 启用)。若本地卷由旧版
  纯 Postgres 镜像创建,重建 dev/test 卷即可补齐扩展二进制
- 其余 sidecar **全部**在 profile 内,`pnpm dev:stack` 默认一个都不起:

  | profile     | 服务                  | 何时需要                                                    |
  | ----------- | --------------------- | ----------------------------------------------------------- |
  | `lightrag`  | lightrag              | 中文散文检索(需模型 key,拖慢启动)                           |
  | `semantica` | semantica(+ 图后端)   | 英文侧 OAG;需另开 `neo4j` 或 `falkordb`（按 GRAPH_BACKEND） |
  | `neo4j`     | neo4j                 | 默认图库;与 `semantica` 同开（GRAPH_BACKEND=neo4j）         |
  | `falkordb`  | falkordb              | Semantica 轻量图后端（GRAPH_BACKEND=falkordb；端口 6379）   |
  | `memgraph`  | memgraph              | LightRAG `MemgraphStorage`；勿与 neo4j 同开（同 Bolt 端口） |
  | `mem0`      | mem0 + mem0-dashboard | 长期记忆                                                    |
  | `rnacos`    | rnacos                | 运行时配置中心                                              |
  | `mq`        | rabbitmq              | 跨服务领域事件                                              |

  起法:`docker compose -f compose.dev.yaml --profile <name> up -d`。
  Jaeger 与 dev 的 redis/rustfs 一样**无 profile**,默认随栈启动(OTLP 追踪后端)

## 常用脚本

- `pnpm check` — 一键校验:lint、format、typecheck、build、单测、e2e
- `pnpm typecheck` / `typecheck:tools` — 全量 TS 检查(`src/`、spec、`test/`;`scripts/` 助手)
- `pnpm start:dev` / `start:test:dev` / `start:prod` — development / test / production 运行时
- `pnpm test` / `test:ci` / `test:e2e` — 单测、eslint-plugins 测试与 e2e(CI 变体串行执行)
- `pnpm test:runtime:start` / `test:runtime:stop` — 全栈 lane 的 test 运行时启动/停止
- `pnpm export:openapi` — build 后导出 `docs/reference/generated/openapi.json` 与 `openapi.yaml`(生成物,禁手改)
- `pnpm dev:stack:down` / `dev:stack:reset` — 停止 / 重建本地 Docker dev 栈
- `pnpm db:reset:dev` / `db:reset:test` — 重置对应数据库(`prisma migrate reset --force`)
- `pnpm import:medicine:all` — 药品知识库默认导入序列(数据源细节见模块 README 与导入脚本)
- `pnpm import:onsides:reactions` / `pnpm import:onsides` — OnSIDES 不良反应两张表(先字典后事实表)
- 导入脚本读的是**仓库旁边**的 `DrugDataBase/`(解压件与派生 parquet 都不入库),默认按
  `<workspace>/{Lucent,DrugDataBase}` 平铺布局解析;数据集在别处时用 `DRUG_DATA_ROOT` 指向它。
  OnSIDES 另有 `ONSIDES_DATA_DIR`(默认 `$DRUG_DATA_ROOT/raw/onsides`),路径下按 `<版本>/csv` 找文件。
  Python 解析器用 `PYTHON_BIN` 指定解释器(默认 `python`),需要装有 duckdb / pyarrow 的那个 venv
- 部署见 [deployment.md](deployment.md) 与 [../howto/deploy.md](../howto/deploy.md):
  推荐三机部署,各跑一份仓库内 compose(主站 / 图库机 Neo4j+semantica / 监控机),
  用 `docker compose up -d` 直接管理;三台之间不假定内网互通,访问控制由来源白名单承担
- **生产侧 env 模板按机器分三份**(ADR-0023 的 2026-10-12 修订):`.env.production.example`
  (主站,`compose.yaml`)、`.env.graph.example`(图库机,`compose.graph.yaml`)、
  `.env.monitoring.example`(监控机,`compose.monitoring.yaml`)。服务器上各拷成自己那份
  `.env`。⚠️ 不要把三台的变量合到一份:compose 对整个文件插值,合表会让图库机也必须
  凑齐主站的口令才能启动
- 非 development 目标的 Prisma 命令须显式指定 NODE_ENV,例如
  `NODE_ENV=test pnpm exec prisma migrate deploy`

## 完整变量表（生成）

本表由 `apps/monolith/scripts/docs/env-reference.ts` 从 zod schema 的 `.describe()` 生成，
覆盖全部键的**必填、默认值与说明**。为什么这些键存在、按哪个家族生效，见下文的散文小节。

不要在表内手改：改 schema 或 `.describe()`，然后 `pnpm docs:env`。

<!-- gen:env-reference:start -->

| 变量                                      | 必填 | 默认值                      | 说明                                                                                                                                    |
| ----------------------------------------- | ---- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `A2UI_CATALOG_ID`                         | 否   | —                           | 生成式界面词汇表的目录标识，客户端按它取受限词汇表                                                                                      |
| `ADMIN_API_ENABLED`                       | 否   | `true`                      | 是否装载 AdminModule（/api/v1/admin）                                                                                                   |
| `ADMIN_CONSOLE_DIR`                       | 否   | —                           | 控制台构建产物目录；指向仓库外构建时使用                                                                                                |
| `ADMIN_CONSOLE_ENABLED`                   | 否   | `true`                      | 是否由本进程托管 /admin 静态产物                                                                                                        |
| `AI_ANALYSIS_API_KEY`                     | 否   | —                           | 分析角色的 API key                                                                                                                      |
| `AI_ANALYSIS_BASE_URL`                    | 否   | —                           | 分析角色的接入地址；留空则不启用该角色                                                                                                  |
| `AI_ANALYSIS_MODEL`                       | 否   | —                           | 分析角色的模型名；缺失时今日分析与报告摘要退回确定性文案                                                                                |
| `AI_ANALYSIS_THINKING`                    | 是   | —                           | 分析角色是否启用思考模式                                                                                                                |
| `AI_CHAT_API_KEY`                         | 否   | —                           | 对话角色的 API key（助手与图查询生成）                                                                                                  |
| `AI_CHAT_BASE_URL`                        | 否   | —                           | 对话角色的接入地址                                                                                                                      |
| `AI_CHAT_COMPRESSION_API_KEY`             | 否   | —                           | 会话压缩角色的 API key                                                                                                                  |
| `AI_CHAT_COMPRESSION_BASE_URL`            | 否   | —                           | 会话压缩角色的接入地址                                                                                                                  |
| `AI_CHAT_COMPRESSION_MODEL`               | 否   | —                           | 会话压缩角色的模型名                                                                                                                    |
| `AI_CHAT_COMPRESSION_THINKING`            | 是   | —                           | 会话压缩角色是否启用思考模式                                                                                                            |
| `AI_CHAT_MODEL`                           | 否   | —                           | 对话角色的模型名                                                                                                                        |
| `AI_CHAT_THINKING`                        | 是   | —                           | 对话角色是否启用思考模式                                                                                                                |
| `AI_EMBEDDING_API_KEY`                    | 否   | —                           | 嵌入角色的 API key                                                                                                                      |
| `AI_EMBEDDING_BASE_URL`                   | 否   | —                           | 嵌入角色的接入地址                                                                                                                      |
| `AI_EMBEDDING_DIMENSION`                  | 否   | `1536`                      | 嵌入向量维度；必须与已建索引的维度一致，改维度需重建索引                                                                                |
| `AI_EMBEDDING_MODEL`                      | 否   | —                           | 嵌入角色的模型名                                                                                                                        |
| `AI_LANGUAGE_API_KEY`                     | 否   | —                           | 语言角色的 API key（自然语言转结构化记录）                                                                                              |
| `AI_LANGUAGE_BASE_URL`                    | 否   | —                           | 语言角色的接入地址                                                                                                                      |
| `AI_LANGUAGE_MODEL`                       | 否   | —                           | 语言角色的模型名                                                                                                                        |
| `AI_LANGUAGE_THINKING`                    | 是   | —                           | 语言角色是否启用思考模式                                                                                                                |
| `AI_PROVIDER`                             | 否   | —                           | 运营角色线协议：空=关闭；openai-compatible（别名 openai-completions）或 MODEL_PROTOCOLS 之一                                            |
| `AI_SAFETY_FORBIDDEN_PATTERNS`            | 否   | —                           | 内容安全策略的额外禁用词表，逗号分隔                                                                                                    |
| `AI_THINKING`                             | 否   | `auto`                      | 是否允许模型启用思考模式的总开关；流式工具调用链路会自动关闭                                                                            |
| `AI_VISION_API_KEY`                       | 否   | —                           | 视觉角色的 API key（餐食与药盒识别）                                                                                                    |
| `AI_VISION_BASE_URL`                      | 否   | —                           | 视觉角色的接入地址                                                                                                                      |
| `AI_VISION_MODEL`                         | 否   | —                           | 视觉角色的模型名                                                                                                                        |
| `AI_VISION_THINKING`                      | 是   | —                           | 视觉角色是否启用思考模式                                                                                                                |
| `ALIYUN_OSS_ACCESS_KEY_ID`                | 否   | —                           | 阿里云 OSS AccessKeyId                                                                                                                  |
| `ALIYUN_OSS_ACCESS_KEY_SECRET`            | 否   | —                           | 阿里云 OSS AccessKeySecret；只从环境注入                                                                                                |
| `ALIYUN_OSS_BUCKET`                       | 否   | 空串                        | 阿里云 OSS 存储桶名                                                                                                                     |
| `ALIYUN_OSS_DOWNLOAD_EXPIRES_SECONDS`     | 否   | `600`                       | OSS 下载签名有效期（秒）                                                                                                                |
| `ALIYUN_OSS_ENDPOINT`                     | 否   | 空串                        | 阿里云 OSS 服务端点                                                                                                                     |
| `ALIYUN_OSS_MAX_UPLOAD_BYTES`             | 否   | `10485760`                  | OSS 单次上传体积上限（字节）                                                                                                            |
| `ALIYUN_OSS_PUBLIC_BASE_URL`              | 否   | —                           | OSS 对外访问的基础地址                                                                                                                  |
| `ALIYUN_OSS_REGION`                       | 否   | `oss-cn-hangzhou`           | 阿里云 OSS 地域                                                                                                                         |
| `ALIYUN_OSS_UPLOAD_EXPIRES_SECONDS`       | 否   | `600`                       | OSS 上传签名有效期（秒）                                                                                                                |
| `AMAP_WEATHER_ENABLED`                    | 否   | `false`                     | 环境快照是否使用高德天气 API 的实况温度与湿度                                                                                           |
| `AMAP_WEATHER_KEY`                        | 否   | —                           | 高德 Web 服务 Key（天气查询与逆地理编码）；开启实况天气时必填                                                                           |
| `AMAP_WEATHER_TIMEOUT_MS`                 | 否   | `4000`                      | 高德天气 API 单次请求超时（毫秒）                                                                                                       |
| `APPLE_APP_ID`                            | 否   | —                           | Sign in with Apple 的 Service ID                                                                                                        |
| `APPLE_CLIENT_SECRET`                     | 否   | —                           | Sign in with Apple 的客户端密钥（JWT 形式，需定期轮换）                                                                                 |
| `ASSISTANT_MODEL_ALLOW_PRIVATE_ENDPOINTS` | 否   | —                           | 是否允许用户模型端点指向私网/回环地址（true/false）                                                                                     |
| `ASSISTANT_MODEL_ENCRYPTION_KEY`          | 否   | —                           | 助手模型凭据加密密钥（base64，32 字节）                                                                                                 |
| `ASSISTANT_MODEL_OAUTH_APPS`              | 否   | —                           | 助手模型 OAuth 应用 client id/secret 的 JSON 配置                                                                                       |
| `ASSISTANT_MODEL_OAUTH_CALLBACK_URL`      | 否   | —                           | 助手模型 OAuth 服务端回调地址                                                                                                           |
| `CHANNEL_ENCRYPTION_KEY`                  | 否   | —                           | IM 渠道 bot 凭证 AES-256-GCM 密钥（base64 32 字节）；未设时回退 CONNECTOR_ENCRYPTION_KEY                                                |
| `CHANNEL_SIDECAR_BASE_URL`                | 否   | —                           | Lucent → apps/channel 出站基址（如 http://127.0.0.1:8787）；主动推送时需要                                                              |
| `CHANNEL_SIDECAR_SECRET`                  | 否   | —                           | apps/channel 侧车调用内部渠道 API 的共享密钥；未部署侧车时可留空                                                                        |
| `CHROMA_URL`                              | 否   | —                           | Chroma HTTP 基址（VECTOR_PROVIDER=chroma），如 http://localhost:8000                                                                    |
| `CONNECTOR_ENCRYPTION_KEY`                | 否   | —                           | 连接器凭据加密密钥（base64，32 字节）                                                                                                   |
| `CORS_ORIGIN`                             | 否   | 空串                        | 允许的跨域来源，逗号分隔；留空表示不启用 CORS 例外                                                                                      |
| `DATABASE_CONNECT_TIMEOUT_MS`             | 否   | `5000`                      | 新建 PostgreSQL 连接的 TCP 超时（毫秒）                                                                                                 |
| `DATABASE_POOL_ACQUIRE_TIMEOUT_MS`        | 否   | `5000`                      | 等待空闲连接的时限（毫秒），超时返回依赖不可用而不是挂住请求                                                                            |
| `DATABASE_POOL_IDLE_TIMEOUT_MS`           | 否   | `30000`                     | Prisma 连接池空闲连接回收阈值（毫秒）                                                                                                   |
| `DATABASE_POOL_MAX`                       | 否   | `10`                        | Prisma 连接池最大连接数（每进程）                                                                                                       |
| `DATABASE_STATEMENT_TIMEOUT_MS`           | 否   | `15000`                     | PostgreSQL 侧语句超时（毫秒），由服务端中断真正慢的查询                                                                                 |
| `DATABASE_URL`                            | 否   | —                           | PostgreSQL 连接串，必须带 schema 参数                                                                                                   |
| `DOWNLOAD_URL`                            | 否   | —                           | 客户端下载地址，供关于页展示                                                                                                            |
| `GOOGLE_CLIENT_ID`                        | 否   | —                           | Google OAuth 客户端 ID                                                                                                                  |
| `GOOGLE_CLIENT_SECRET`                    | 否   | —                           | Google OAuth 客户端密钥                                                                                                                 |
| `GOOGLE_REDIRECT_URI`                     | 否   | —                           | Google 登录回调地址                                                                                                                     |
| `GRAPHQL_ENABLED`                         | 否   | `true`                      | 是否装载 GraphQL 用户面 API（/api/v1/graphql）                                                                                          |
| `HOST`                                    | 否   | `0.0.0.0`                   | 应用监听地址；容器内默认 0.0.0.0                                                                                                        |
| `HYPERGRAPH_API_TOKEN`                    | 否   | —                           | 超图服务接入令牌                                                                                                                        |
| `HYPERGRAPH_ENABLED`                      | 否   | `false`                     | 是否启用知识超图谱侧车                                                                                                                  |
| `HYPERGRAPH_GRPC_TARGET`                  | 否   | `hypergraph:1730`           | hypergraph 服务 gRPC 目标(host:port)                                                                                                    |
| `HYPERGRAPH_MAX_LIMIT`                    | 否   | `100`                       | 单次超图查询返回给模型的行数上界                                                                                                        |
| `HYPERGRAPH_TIMEOUT_MS`                   | 否   | `25000`                     | 超图查询超时（毫秒）                                                                                                                    |
| `JPUSH_API_BASE_URL`                      | 否   | `https://api.jpush.cn`      | 极光推送 API 地址；自建或代理时覆盖                                                                                                     |
| `JPUSH_APNS_PRODUCTION`                   | 否   | `false`                     | 推送是否走 APNs 生产环境                                                                                                                |
| `JPUSH_APP_KEY`                           | 否   | —                           | 极光推送 AppKey；留空则远程推送静默关闭                                                                                                 |
| `JPUSH_ENABLED`                           | 否   | `false`                     | 遗留开关：PUSH_PROVIDER 为 none 且本项为 true 时仍选用 jpush；新部署请用 PUSH_PROVIDER                                                  |
| `JPUSH_MASTER_SECRET`                     | 否   | —                           | 极光推送 MasterSecret；只从环境注入                                                                                                     |
| `JWT_ACCESS_SECRET`                       | 是   | —                           | 访问令牌签名密钥，至少 32 字符                                                                                                          |
| `JWT_ACCESS_TTL`                          | 否   | `7200`                      | 访问令牌有效期（秒）                                                                                                                    |
| `JWT_AUDIENCE`                            | 否   | `luminous-app`              | 令牌受众标识                                                                                                                            |
| `JWT_ISSUER`                              | 否   | `lucent-api`                | 令牌签发方标识                                                                                                                          |
| `JWT_REFRESH_SECRET`                      | 是   | —                           | 刷新令牌签名密钥，至少 32 字符；必须与访问令牌不同                                                                                      |
| `JWT_REFRESH_TTL`                         | 否   | `2592000`                   | 刷新令牌有效期（秒）；轮换后旧令牌立即作废                                                                                              |
| `LANGFUSE_BASE_URL`                       | 否   | —                           | Langfuse 服务地址；留空使用官方默认                                                                                                     |
| `LANGFUSE_ENABLED`                        | 否   | `false`                     | 是否把 LLM 调用上报到 Langfuse                                                                                                          |
| `LANGFUSE_PUBLIC_KEY`                     | 否   | —                           | Langfuse 公钥；启用时必须成对提供                                                                                                       |
| `LANGFUSE_SECRET_KEY`                     | 否   | —                           | Langfuse 私钥；只从环境注入，不入库                                                                                                     |
| `LANGGRAPH_CHECKPOINTER_SCHEMA`           | 否   | `langgraph`                 | LangGraph 检查点表所在 schema；独立于 public，避免绕过 Prisma 迁移                                                                      |
| `LATEST_VERSION`                          | 否   | —                           | 客户端最新版本号，供关于页与升级提示使用                                                                                                |
| `LIGHTRAG_API_KEY`                        | 否   | —                           | LightRAG 接入令牌                                                                                                                       |
| `LIGHTRAG_BASE_URL`                       | 否   | `http://lightrag:9621`      | LightRAG 服务地址                                                                                                                       |
| `LIGHTRAG_ENABLED`                        | 否   | `false`                     | 是否启用中文说明书语义检索旁路                                                                                                          |
| `LIGHTRAG_GRAPH_SOURCES`                  | 否   | `leaflet`                   | 图模式允许的来源清单，逗号分隔                                                                                                          |
| `LIGHTRAG_GRAPH_TIMEOUT_MS`               | 否   | `60000`                     | LightRAG 图模式检索超时（毫秒）                                                                                                         |
| `LIGHTRAG_TIMEOUT_MS`                     | 否   | `8000`                      | LightRAG 普通检索超时（毫秒）                                                                                                           |
| `LIGHTRAG_WORKSPACE_LEAFLET`              | 否   | `leaflet`                   | 说明书语料所在 workspace 名                                                                                                             |
| `LIGHTRAG_WORKSPACE_QA`                   | 否   | `qa`                        | 医学问答语料所在 workspace 名；仅助手对话可用                                                                                           |
| `LOG_FORMAT`                              | 否   | —                           | 日志输出格式：pretty 彩色（开发）或 json 单行（生产/测试）                                                                              |
| `LOG_LEVEL`                               | 否   | —                           | 日志级别：error / warn / info / debug / verbose                                                                                         |
| `MAIL_DRIVER`                             | 否   | `log`                       | 邮件发送通道：smtp 或 log（只打日志不真发）                                                                                             |
| `MAIL_FROM`                               | 否   | `noreply@example.com`       | 发件人地址                                                                                                                              |
| `MAIL_HOST`                               | 否   | `smtp.example.com`          | SMTP 主机                                                                                                                               |
| `MAIL_PASS`                               | 否   | —                           | SMTP 口令；只从环境注入                                                                                                                 |
| `MAIL_PORT`                               | 否   | `587`                       | SMTP 端口                                                                                                                               |
| `MAIL_QUEUE_BACKOFF_DELAY_MS`             | 否   | `5000`                      | 邮件重试的退避基准间隔（毫秒）                                                                                                          |
| `MAIL_QUEUE_COMPLETE_AGE_SECONDS`         | 否   | `86400`                     | 已完成任务在队列里的保留时长（秒）                                                                                                      |
| `MAIL_QUEUE_COMPLETE_MAX_COUNT`           | 否   | `1000`                      | 已完成任务的保留条数上限                                                                                                                |
| `MAIL_QUEUE_FAIL_AGE_SECONDS`             | 否   | `604800`                    | 失败任务在队列里的保留时长（秒）                                                                                                        |
| `MAIL_QUEUE_FAIL_MAX_COUNT`               | 否   | `5000`                      | 失败任务的保留条数上限                                                                                                                  |
| `MAIL_QUEUE_MAX_ATTEMPTS`                 | 否   | `3`                         | 邮件队列任务的最大重试次数                                                                                                              |
| `MAIL_QUEUE_WORKER_CONCURRENCY`           | 否   | `3`                         | 邮件队列 worker 并发数                                                                                                                  |
| `MAIL_USER`                               | 否   | —                           | SMTP 用户名                                                                                                                             |
| `MEM0_API_KEY`                            | 否   | —                           | mem0 接入令牌                                                                                                                           |
| `MEM0_BASE_URL`                           | 否   | `http://mem0:8000`          | mem0 服务地址                                                                                                                           |
| `MEM0_ENABLED`                            | 否   | `false`                     | 是否启用 mem0 记忆侧车                                                                                                                  |
| `MEM0_TIMEOUT_MS`                         | 否   | `5000`                      | mem0 调用超时（毫秒）                                                                                                                   |
| `METRICS_ENABLED`                         | 否   | `true`                      | 是否暴露 Prometheus 指标端点                                                                                                            |
| `METRICS_PASSWORD`                        | 否   | —                           | 指标端点的 Basic Auth 口令                                                                                                              |
| `METRICS_USER`                            | 否   | —                           | 指标端点的 Basic Auth 用户名；留空则不启用鉴权                                                                                          |
| `MILVUS_PASSWORD`                         | 否   | —                           | Milvus 密码（可选）                                                                                                                     |
| `MILVUS_URL`                              | 否   | —                           | Milvus 地址（VECTOR_PROVIDER=milvus），如 localhost:19530                                                                               |
| `MILVUS_USERNAME`                         | 否   | —                           | Milvus 用户名（可选）                                                                                                                   |
| `MIN_CLIENT_VERSION`                      | 否   | —                           | 允许访问的最低客户端版本；低于此版本由客户端提示升级                                                                                    |
| `NEO4J_DATABASE`                          | 否   | —                           | Neo4j 数据库名                                                                                                                          |
| `NEO4J_PASSWORD`                          | 否   | —                           | Neo4j 口令；只从环境注入                                                                                                                |
| `NEO4J_TX_TIMEOUT_MS`                     | 否   | —                           | 图查询事务级超时（毫秒）；驱动层超时不被服务端执行，必须设在事务层                                                                      |
| `NEO4J_URI`                               | 否   | —                           | Neo4j Bolt 地址；业务只读图查询直连此处                                                                                                 |
| `NEO4J_USER`                              | 否   | —                           | Neo4j 用户名                                                                                                                            |
| `NODE_ENV`                                | 否   | `development`               | 运行环境：development / test / production，影响配置校验强度与日志格式默认值                                                             |
| `OAUTH_CALLBACK_SCHEMES`                  | 否   | 空串                        | OAuth 登录 callbackUri 放行的移动端自定义 scheme 白名单，逗号分隔（如 com.devluo.luminous）；留空表示不放行自定义 scheme                |
| `OAUTH_STATE_TTL_MS`                      | 否   | `600000`                    | OAuth state 参数有效期（毫秒）；超时即拒绝回调                                                                                          |
| `OBSERVABILITY_SINK`                      | 否   | `openobserve`               | 本机 collector 的后端：openobserve / signoz / grafana；对应 exporters/<sink>.yaml                                                       |
| `OPENAPI_EXPORT_SKIP_DB_CONNECT`          | 否   | —                           | 导出 OpenAPI 时跳过真实数据库连接，仅内省不连库                                                                                         |
| `OPENAPI_EXPORT_SKIP_REDIS`               | 否   | —                           | 导出 OpenAPI 时跳过 Redis 连接，避免离线环境卡住导出                                                                                    |
| `OTEL_ENABLED`                            | 否   | `true`                      | 是否启用 OpenTelemetry 指标与链路；关闭后仍保留日志                                                                                     |
| `OTEL_EXPORTER_MODE`                      | 否   | `bundled`                   | OTLP 出口形态：bundled 起主站 observability profile（本机 collector）；external 则自备 collector/SaaS，只填 OTEL_EXPORTER_OTLP_ENDPOINT |
| `OTEL_EXPORTER_OTLP_ENDPOINT`             | 否   | —                           | OTLP 导出端点；留空表示只采集不导出                                                                                                     |
| `OTEL_RESOURCE_ATTRIBUTES`                | 否   | —                           | OTLP 资源属性，逗号分隔的 key=value                                                                                                     |
| `OTEL_SERVICE_NAME`                       | 否   | `lucent-monolith`           | OTLP 资源里上报的服务名                                                                                                                 |
| `OTEL_TRACES_SAMPLER`                     | 否   | —                           | 链路采样器：always_on / always_off / traceidratio / parentbased 系列                                                                    |
| `OTEL_TRACES_SAMPLER_ARG`                 | 否   | —                           | 采样器的参数（traceidratio 时为 0–1 之间的比例）                                                                                        |
| `PORT`                                    | 否   | `3000`                      | 应用监听端口                                                                                                                            |
| `PROXY_ACME_EMAIL`                        | 否   | —                           | Let's Encrypt 联系邮箱；caddy/traefik 建议填写，nginx 用挂载证书时可空                                                                  |
| `PROXY_DOMAIN`                            | 否   | —                           | 反代对外域名（ACME 与 Host）；REVERSE_PROXY≠none 时必填                                                                                 |
| `PUBLIC_BASE_URL`                         | 否   | `http://localhost:3000`     | 对外可达的基础地址，用于生成回调、分享与下载链接                                                                                        |
| `PUSH_PROVIDER`                           | 否   | `none`                      | 推送实现：none 关闭 / log 仅记日志 / jpush 极光；选 jpush 时才要求密钥                                                                  |
| `QDRANT_API_KEY`                          | 否   | —                           | Qdrant API key（可选）                                                                                                                  |
| `QDRANT_URL`                              | 否   | —                           | Qdrant HTTP 基址（VECTOR_PROVIDER=qdrant），如 http://localhost:6333                                                                    |
| `QQ_APP_ID`                               | 否   | —                           | QQ 互联 AppID                                                                                                                           |
| `QQ_APP_SECRET`                           | 否   | —                           | QQ 互联 AppKey                                                                                                                          |
| `QQ_REDIRECT_URI`                         | 否   | —                           | QQ 登录回调地址                                                                                                                         |
| `RABBITMQ_CONFIRM_TIMEOUT_SECONDS`        | 否   | `10`                        | 发布确认超时（秒）；超时即视为投递失败                                                                                                  |
| `RABBITMQ_EXCHANGE`                       | 否   | `lucent.events`             | RabbitMQ 交换机名                                                                                                                       |
| `RABBITMQ_URL`                            | 否   | —                           | RabbitMQ 连接串；未配置时跨服务投递退回进程内事件                                                                                       |
| `REDIS_MASTER_NAME`                       | 否   | —                           | Sentinel 监控的 master 名                                                                                                               |
| `REDIS_PASSWORD`                          | 否   | —                           | Redis 口令；Sentinel 模式下通常留空并入下面的数据节点口令                                                                               |
| `REDIS_SENTINEL_PASSWORD`                 | 否   | —                           | Sentinel 节点口令                                                                                                                       |
| `REDIS_SENTINELS`                         | 否   | —                           | Sentinel 地址表，逗号分隔的 host:port；非空即启用 Sentinel 模式                                                                         |
| `REDIS_URL`                               | 否   | —                           | Redis 连接串；启用 Sentinel 时可留空                                                                                                    |
| `REVERSE_PROXY`                           | 否   | `none`                      | 自托管边缘反代：none 直出 3000 / caddy                                                                                                  | traefik | nginx 起对应 compose profile（自动或挂载 TLS） |
| `RNACOS_DATA_ID`                          | 否   | `lucent-runtime-tuning.txt` | 配置文档标识                                                                                                                            |
| `RNACOS_ENABLED`                          | 否   | `false`                     | 是否启用 rnacos 运行时配置中心                                                                                                          |
| `RNACOS_GROUP`                            | 否   | `LUCENT_RUNTIME`            | 配置分组名                                                                                                                              |
| `RNACOS_NAMESPACE`                        | 否   | —                           | 配置所在命名空间                                                                                                                        |
| `RNACOS_PASSWORD`                         | 否   | —                           | rnacos 口令                                                                                                                             |
| `RNACOS_REQUEST_TIMEOUT_MS`               | 否   | `5000`                      | 配置中心请求超时（毫秒）；超时只影响本次能否改配置，不影响服务运行                                                                      |
| `RNACOS_SERVER_ADDR`                      | 否   | —                           | rnacos 服务地址                                                                                                                         |
| `RNACOS_USERNAME`                         | 否   | —                           | rnacos 用户名                                                                                                                           |
| `SEMANTICA_API_KEY`                       | 否   | —                           | 本体推理接入令牌                                                                                                                        |
| `SEMANTICA_BASE_URL`                      | 否   | `http://semantica:8099`     | semantica-service 地址                                                                                                                  |
| `SEMANTICA_ENABLED`                       | 否   | `false`                     | 是否启用英文本体推理侧车                                                                                                                |
| `SEMANTICA_TIMEOUT_MS`                    | 否   | `20000`                     | 本体推理超时（毫秒）                                                                                                                    |
| `SLOW_QUERY_THRESHOLD_MS`                 | 否   | `500`                       | 慢查询告警阈值（毫秒）                                                                                                                  |
| `SLOW_REQUEST_THRESHOLD_MS`               | 否   | `2000`                      | 慢请求告警阈值（毫秒）                                                                                                                  |
| `SSE_MAX_CONNECTIONS`                     | 否   | `500`                       | SSE 并发连接总数上限                                                                                                                    |
| `SSE_MAX_CONNECTIONS_PER_USER`            | 否   | `3`                         | 单个用户的 SSE 并发连接上限                                                                                                             |
| `STORAGE_LOCAL_DIR`                       | 否   | `./data/object-storage`     | STORAGE_PROVIDER=local 时的磁盘根目录                                                                                                   |
| `STORAGE_LOCAL_DOWNLOAD_EXPIRES_SECONDS`  | 否   | `600`                       | local 下载签名有效期（秒）                                                                                                              |
| `STORAGE_LOCAL_MAX_UPLOAD_BYTES`          | 否   | `10485760`                  | local 单次上传体积上限（字节）                                                                                                          |
| `STORAGE_LOCAL_PUBLIC_BASE_URL`           | 否   | 空串                        | local 对象的对外基址（如 http://host:3000/local-objects）；启用 local 时必填                                                            |
| `STORAGE_LOCAL_UPLOAD_EXPIRES_SECONDS`    | 否   | `600`                       | local 上传签名有效期（秒）                                                                                                              |
| `STORAGE_PROVIDER`                        | 否   | `s3`                        | 对象存储实现：s3 / tencent-cos / ali-oss / local；决定启用哪一组密钥                                                                    |
| `STORAGE_S3_ACCESS_KEY`                   | 否   | —                           | S3 Access Key                                                                                                                           |
| `STORAGE_S3_BUCKET`                       | 否   | 空串                        | S3 存储桶名                                                                                                                             |
| `STORAGE_S3_CLIENT_ENDPOINT`              | 否   | 空串                        | S3 客户端端点，用于生成浏览器可用的签名地址                                                                                             |
| `STORAGE_S3_DOWNLOAD_EXPIRES_SECONDS`     | 否   | `600`                       | S3 下载签名有效期（秒）                                                                                                                 |
| `STORAGE_S3_ENDPOINT`                     | 否   | 空串                        | S3 兼容存储的服务端端点（容器内部访问）                                                                                                 |
| `STORAGE_S3_EXTERNAL_ENDPOINT`            | 否   | 空串                        | S3 外部端点，跨网络访问时使用                                                                                                           |
| `STORAGE_S3_MAX_UPLOAD_BYTES`             | 否   | `10485760`                  | S3 单次上传体积上限（字节）                                                                                                             |
| `STORAGE_S3_PUBLIC_BASE_URL`              | 否   | 空串                        | S3 对外访问的基础地址                                                                                                                   |
| `STORAGE_S3_REGION`                       | 否   | `us-east-1`                 | S3 地域，签名计算需要                                                                                                                   |
| `STORAGE_S3_SECRET_KEY`                   | 否   | —                           | S3 Secret Key；只从环境注入                                                                                                             |
| `STORAGE_S3_UPLOAD_EXPIRES_SECONDS`       | 否   | `600`                       | S3 上传签名有效期（秒）                                                                                                                 |
| `SUPPORT_EMAIL`                           | 否   | —                           | 应用内展示的支持邮箱                                                                                                                    |
| `TENCENT_COS_BUCKET`                      | 否   | —                           | 腾讯云 COS 存储桶名                                                                                                                     |
| `TENCENT_COS_DOWNLOAD_EXPIRES_SECONDS`    | 否   | `600`                       | COS 下载签名有效期（秒）                                                                                                                |
| `TENCENT_COS_MAX_UPLOAD_BYTES`            | 否   | `10485760`                  | COS 单次上传体积上限（字节）                                                                                                            |
| `TENCENT_COS_PUBLIC_BASE_URL`             | 否   | —                           | COS 对外访问的基础地址，用于拼接下载链接                                                                                                |
| `TENCENT_COS_REGION`                      | 否   | `ap-guangzhou`              | 腾讯云 COS 地域                                                                                                                         |
| `TENCENT_COS_SECRET_ID`                   | 否   | —                           | 腾讯云 COS SecretId（图片直传签名）                                                                                                     |
| `TENCENT_COS_SECRET_KEY`                  | 否   | —                           | 腾讯云 COS SecretKey；只从环境注入                                                                                                      |
| `TENCENT_COS_UPLOAD_EXPIRES_SECONDS`      | 否   | `600`                       | COS 上传签名有效期（秒）                                                                                                                |
| `TESTING_SHARED_SECRET`                   | 否   | —                           | 测试支撑端点的共享密钥；仅测试运行时设置，生产必须留空                                                                                  |
| `THROTTLE_DISABLED`                       | 否   | `false`                     | 是否整体关闭限流；仅供压测与本地排障使用                                                                                                |
| `THROTTLE_LIMIT`                          | 否   | `100`                       | 全局限流窗口内允许的请求数                                                                                                              |
| `THROTTLE_TTL_MS`                         | 否   | `60000`                     | 全局限流窗口长度（毫秒）                                                                                                                |
| `TRUST_PROXY`                             | 否   | —                           | 是否信任反向代理传来的 X-Forwarded-* 头；只有确实位于可信代理之后才可开启                                                               |
| `TURNSTILE_SECRET_KEY`                    | 否   | —                           | Cloudflare Turnstile 服务端校验密钥；留空则不启用                                                                                       |
| `TURNSTILE_SITE_KEY`                      | 否   | —                           | Turnstile 站点公钥，由 GET /auth/captcha 下发给客户端                                                                                   |
| `VECTOR_PROVIDER`                         | 否   | `pgvector`                  | 助手段落向量库：pgvector（库内默认）/ milvus                                                                                            | qdrant  | chroma（外置）/ none 关闭；外置需对应 URL      |
| `VERIFICATION_CODE_LENGTH`                | 否   | `6`                         | 验证码位数                                                                                                                              |
| `VERIFICATION_CODE_TTL_MS`                | 否   | `300000`                    | 邮箱验证码有效期（毫秒）                                                                                                                |
| `VERIFICATION_COOLDOWN_MS`                | 否   | `60000`                     | 同一邮箱再次发送验证码的冷却时间（毫秒）                                                                                                |
| `VERIFICATION_RATE_LIMIT_MAX`             | 否   | `20`                        | 验证码发送限流窗口内的最大次数                                                                                                          |
| `VERIFICATION_RATE_LIMIT_WINDOW_MS`       | 否   | `600000`                    | 验证码发送限流的窗口长度（毫秒）                                                                                                        |
| `VICTORIALOGS_URL`                        | 否   | —                           | VictoriaLogs 摄取地址；配置后日志除进程内输出外再发一份                                                                                 |
| `WECHAT_MOBILE_APP_ID`                    | 否   | —                           | 微信移动端登录的 AppID                                                                                                                  |
| `WECHAT_MOBILE_APP_SECRET`                | 否   | —                           | 微信移动端登录的 AppSecret                                                                                                              |
| `WECHAT_WEB_APP_ID`                       | 否   | —                           | 微信网页登录的 AppID                                                                                                                    |
| `WECHAT_WEB_APP_SECRET`                   | 否   | —                           | 微信网页登录的 AppSecret；只从环境注入                                                                                                  |
| `WECHAT_WEB_REDIRECT_URI`                 | 否   | —                           | 微信网页登录回调地址，必须与控制台配置一致                                                                                              |
| `WORKER_MODE`                             | 是   | —                           | 本进程角色：full 同进程、api 只入队不消费、worker 只消费不监听业务 HTTP                                                                 |
| `WORKER_PROBE_PORT`                       | 否   | `3001`                      | worker 模式下的内部探针与指标端口，仅容器网络可达                                                                                       |

<!-- gen:env-reference:end -->

## Required Production Variables

Lucent app runtime in production requires:

```text
DATABASE_URL
REDIS_URL
JWT_ACCESS_SECRET
JWT_REFRESH_SECRET
METRICS_USER
METRICS_PASSWORD
```

生产(`compose.yaml`,服务器 `/opt/lucent/.env`)下 `DATABASE_URL` / `REDIS_URL` 由
`compose.yaml` 按 `POSTGRES_PASSWORD` / `REDIS_PASSWORD` 拼接注入,不需要单独填写。

## Redis 高可用（Sentinel，可选）

默认单实例：只配 `REDIS_URL` 即可，不写下面任何一项。

启用 Sentinel 时，四个 Redis 消费方（BullMQ、限流、缓存、`RedisService`）会统一
走哨兵发现——**不要直连主库 IP**，否则故障切换后仍指向旧主（旧主降为 replica，
写入报 `READONLY`）。

| 变量                      | 说明                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REDIS_SENTINELS`         | 逗号分隔的 **Sentinel 进程**地址（非 Redis 主从地址），如 `10.0.0.1:26379,10.0.0.2:26379`。**非空即启用 Sentinel 模式**，此时 `REDIS_URL` 可留空（仅用于取 `db`）。 |
| `REDIS_MASTER_NAME`       | Sentinel 监控的 master 名，默认 `mymaster`。                                                                                                                        |
| `REDIS_PASSWORD`          | 数据节点口令。Sentinel 模式下 `REDIS_URL` 通常不带口令，需单填。                                                                                                    |
| `REDIS_SENTINEL_PASSWORD` | Sentinel 自身口令；与数据节点口令不同时才需要。                                                                                                                     |

> ⚠️ **BullMQ worker 必须保留 `maxRetriesPerRequest: null`**：Sentinel 切换期间它
> 会一直重连等待新主——这正是期望行为。producer 与限流侧保持
> `maxRetriesPerRequest: 1` 快速失败，避免请求悬挂。
>
> ⚠️ **BullMQ worker 连接必须关闭 ioredis `commandTimeout`**：worker 用
> `BRPOPLPUSH` / `BZPOPMIN` 等阻塞命令在服务端等任务（默认 `drainDelay` 5 秒），
> 套用请求/响应的 3 秒命令超时会把每次空闲等待报成 `Command timed out`。
> Queue、`RedisService` 与限流连接仍保留该超时。
>
> ⚠️ **单机 Sentinel 只防 Redis 进程级故障**（OOM kill / 容器崩溃 / 主节点只读），
> 防不了整机故障。真高可用需要把 replica 与 sentinel 拆到独立故障域。
> 编排与取舍见 `infra/redis/sentinel.conf`。

`LANGGRAPH_CHECKPOINTER_SCHEMA`(默认 `langgraph`)决定 assistant 的 LangGraph
checkpoint 表落在哪个 schema。取值须符合 PostgreSQL 标识符规则(小写字母/数字/下划线,
首字符非数字)。**不要设成 `public`**:`public` 只由 `prisma/models/**` 管理,而
`PostgresSaver.setup()` 会在首次启动时自建 `checkpoints` / `checkpoint_blobs` /
`checkpoint_writes` / `checkpoint_migrations` 并跑它自己的迁移——放在 `public` 就是
全仓唯一绕过 Prisma 迁移的表结构。独立 schema 由 checkpointer 自己
`CREATE SCHEMA IF NOT EXISTS`,无需手工 DDL。切到非 `public` 后,旧位置的历史
checkpoint 不再被读取,assistant 会从空会话起步。

`ADMIN_CONSOLE_ENABLED`(`'true'` / `'false'`,默认 `'true'`)控制管理控制台 SPA 是否由后端同源挂载在 `/admin`;设为 `'false'` 时后端不注册任何静态路由,须由外部 Web 服务器
托管构建产物。`ADMIN_CONSOLE_DIR` 覆盖构建产物目录,留空按仓库内 `admin/dist` 解析,
容器内为 `/app/admin/dist`。构建产物缺失时后端只记一条 warn 并跳过挂载,不影响其它路由。
控制台没有独立凭据:登录使用真实 Lucent 账号,权限来自 `AdminUser` 角色矩阵。

`PUBLIC_BASE_URL`(默认 `http://localhost:3000`)同时决定 **Helmet 的 HTTPS 专属响应头是否下发**:
只有它是 `https://` 时才带 `Strict-Transport-Security` 与 CSP 的
`upgrade-insecure-requests`。纯 HTTP 部署(如运行基线里的 `http://<主站IP>:3000`)必须
保持 `http://`,否则浏览器会把 `/admin/assets/*.js|css` 全部改写成 `https://` 同端口,
TLS 握手失败后管理端只剩空白页(回环地址被视为可信来源,本地开发复现不出)。

主站上 `DATABASE_URL` / `REDIS_URL` 由 `compose.yaml` 的 `environment` 块用
`POSTGRES_PASSWORD` / `REDIS_PASSWORD` 拼接注入(容器名寻址,不写回环),
所以 `.env` 里内嵌的密码必须与 `POSTGRES_PASSWORD` / `REDIS_PASSWORD` 一致
(改密码要改两处);`TRUST_PROXY`(当前无反代 → `false`)与 `VICTORIALOGS_URL`
也是主站必填项。

非敏感运行时参数(host/port/日志级别/阈值/各业务开关)均通过环境变量配置,未设置时使用
代码内默认值(见下文各节);全部可覆盖项见 `.env.production.example` 注释。

`METRICS_USER` and `METRICS_PASSWORD` protect the `/metrics` Prometheus endpoint
with HTTP Basic Auth. Both must be set together; if either is missing, `/metrics`
is served without authentication (not recommended for production). VictoriaMetrics
scrape config (`monitoring/victoriametrics/vmscraper.yml`)用 `%{METRICS_USER}` /
`%{METRICS_PASSWORD}` 占位符从容器环境变量注入同名凭据。

GitHub Actions `release.yml` 构建并推送 multi-arch 镜像到发布者自有 registry
(仓库级 secrets):

```text
REGISTRY_IMAGE
DOCKERHUB_USERNAME
DOCKERHUB_TOKEN
```

`REGISTRY_IMAGE` 是 app 镜像完整引用(如 `docker.io/<用户名>/lucent`);DB 镜像由它
派生出同命名空间的 `<namespace>/lucent-db`,**不需要单独配 secret**。

镜像只在服务器侧被消费:更新目标主机 `.env` 里的 `LUCENT_IMAGE` / `LUCENT_DB_IMAGE`
引用后 `docker compose pull && docker compose up -d --force-recreate <service>`。
tag 形如 `sha-<短sha>`,指向 multi-arch manifest,故不含架构、跨机器通用。

`CORS_ORIGIN` may be left empty for App-only production deployments with no browser cross-origin
traffic. If you do expose browser clients from another origin, set it explicitly.

**Cookie sessions require explicit origins.** The CORS layer answers with
`Access-Control-Allow-Credentials: true` so that httpOnly session cookies
(`lucent_session` / `lucent_refresh`, set by `/auth/session/*`) are sent on
cross-origin requests. Browsers reject credentialed responses from a wildcard
origin, so when a cookie-session client is involved `CORS_ORIGIN` must list
concrete origins — the web host plus the desktop dev origin:

```
CORS_ORIGIN=https://devluo.com,http://localhost:1420
```

Leaving it empty (or unset) while a browser client exists produces requests
that never reach the server: the preflight fails and **nothing appears in the
Lucent logs**, because the request was never sent. That is the single most
time-consuming failure mode to diagnose here.

JWT and admin secrets are required in every runtime now; keep them in the env
files, not in code defaults. The checked-in dev/test templates already provide
local values.

## Optional Integrations

WeChat OAuth:

```text
WECHAT_WEB_APP_ID
WECHAT_WEB_APP_SECRET
WECHAT_WEB_REDIRECT_URI
WECHAT_MOBILE_APP_ID
WECHAT_MOBILE_APP_SECRET
```

QQ OAuth:

```text
QQ_APP_ID
QQ_APP_SECRET
QQ_REDIRECT_URI
```

Google OAuth:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REDIRECT_URI
```

All OAuth provider variables are optional. When unset, the provider logs a warning
at startup but does not block application launch. QQ and Google each use
the standard OAuth 2.0 authorization-code flow; WeChat additionally supports a
mobile SDK path.

Cloudflare Turnstile (human verification on register / login / verification-code
requests):

```text
TURNSTILE_SECRET_KEY
TURNSTILE_SITE_KEY
```

Both are optional, and the feature is off unless **both** are set — an empty
secret makes the guard treat every request as human, which is the local-dev and
e2e default. TURNSTILE_SECRET_KEY is server-only; TURNSTILE_SITE_KEY is public
by design and is served to clients through GET /api/v1/auth/captcha, so
clients never hardcode it. Verification queries
https://challenges.cloudflare.com/turnstile/v0/siteverify; a network failure
there fails **open** (logged, request allowed) so a Cloudflare outage cannot lock
users out of sign-in.

JPush notification delivery:

```text
JPUSH_APP_KEY
JPUSH_MASTER_SECRET
JPUSH_APNS_PRODUCTION
JPUSH_API_BASE_URL
```

All four variables are optional. `JPUSH_APP_KEY` and `JPUSH_MASTER_SECRET` must be
configured as a pair: if both are empty, push delivery stays silently disabled
(production logs a startup `warn`); setting only one of the pair fails startup —
the pair must always be set together. `JPUSH_APNS_PRODUCTION` accepts `true` or
`false` and defaults to `false`; `JPUSH_API_BASE_URL` defaults to `https://api.jpush.cn`.
The Master Secret is sensitive and must not be committed.

**0.1.0 发布门槛**：生产环境必须配齐 `JPUSH_APP_KEY` / `JPUSH_MASTER_SECRET`（经
生产环境变量注入,即服务器上的 `/opt/lucent/.env`）并完成真机验证。缺失时服务静默禁用推送并在启动日志
`warn`;最低上线检查见 [deployment.md](deployment.md)。

Daily-record image uploads through object storage (Tencent COS or S3):

```text
TENCENT_COS_SECRET_ID
TENCENT_COS_SECRET_KEY
TENCENT_COS_BUCKET
TENCENT_COS_REGION
TENCENT_COS_PUBLIC_BASE_URL
TENCENT_COS_UPLOAD_EXPIRES_SECONDS
TENCENT_COS_MAX_UPLOAD_BYTES
TENCENT_COS_DOWNLOAD_EXPIRES_SECONDS
```

`TENCENT_COS_REGION` may keep its default template value alone. COS is treated as truly configured
only after at least one of `TENCENT_COS_SECRET_ID`, `TENCENT_COS_SECRET_KEY`, or
`TENCENT_COS_BUCKET` is set; from that point, all of `TENCENT_COS_SECRET_ID`,
`TENCENT_COS_SECRET_KEY`, `TENCENT_COS_BUCKET`, and `TENCENT_COS_REGION` must be set together.

Aliyun OSS dedicated SDK (provider: `ali-oss`) — set `STORAGE_PROVIDER=ali-oss` to use:

```text
STORAGE_PROVIDER=ali-oss
ALIYUN_OSS_ACCESS_KEY_ID
ALIYUN_OSS_ACCESS_KEY_SECRET
ALIYUN_OSS_BUCKET
ALIYUN_OSS_REGION
ALIYUN_OSS_ENDPOINT            # optional; defaults to the region's standard endpoint
ALIYUN_OSS_PUBLIC_BASE_URL
ALIYUN_OSS_UPLOAD_EXPIRES_SECONDS
ALIYUN_OSS_MAX_UPLOAD_BYTES
ALIYUN_OSS_DOWNLOAD_EXPIRES_SECONDS
```

`ALIYUN_OSS_REGION` defaults to `oss-cn-hangzhou`; `ALIYUN_OSS_ENDPOINT` is optional and, when
set, overrides the region-derived endpoint (use for custom domains / VPC). OSS is treated as
truly configured only after `ALIYUN_OSS_ACCESS_KEY_ID`, `ALIYUN_OSS_ACCESS_KEY_SECRET`, and
`ALIYUN_OSS_BUCKET` are all set. Like COS, OSS signed URLs are not audience-specific: the
external audience (e.g. meal-analysis vision model) receives the same URL as the client.

S3-compatible object storage (self-hosted RustFS, same image in dev and prod) — set `STORAGE_PROVIDER=s3` to use:

```text
STORAGE_PROVIDER=s3
STORAGE_S3_ENDPOINT
STORAGE_S3_CLIENT_ENDPOINT
STORAGE_S3_EXTERNAL_ENDPOINT
STORAGE_S3_PUBLIC_BASE_URL
STORAGE_S3_ACCESS_KEY
STORAGE_S3_SECRET_KEY
STORAGE_S3_BUCKET
STORAGE_S3_REGION
STORAGE_S3_UPLOAD_EXPIRES_SECONDS
STORAGE_S3_MAX_UPLOAD_BYTES
STORAGE_S3_DOWNLOAD_EXPIRES_SECONDS
```

`STORAGE_PROVIDER` defaults to `s3`; when set to `s3`, all of `STORAGE_S3_ENDPOINT`,
`STORAGE_S3_ACCESS_KEY`, `STORAGE_S3_SECRET_KEY`, and `STORAGE_S3_BUCKET` must be set together.
`STORAGE_S3_CLIENT_ENDPOINT` defaults to `STORAGE_S3_ENDPOINT` when empty.
`STORAGE_S3_EXTERNAL_ENDPOINT` is optional; when absent, requests for external-audience URLs
(e.g. meal-analysis vision model) will fail with a clear configuration error.

自建 RustFS(`rustfs/rustfs:1.0.6`)同时承载 dev 与生产：dev 由 `compose.dev.yaml` 起在
宿主回环(`http://127.0.0.1:9000`)，生产由 `compose.yaml` 起在与 app 同一 compose 网络里。
生产的三处端点分两种受众，不能填成同一个值：

- `STORAGE_S3_ENDPOINT` 是**服务端**视角，写容器名 `http://rustfs:9000`；
- `STORAGE_S3_CLIENT_ENDPOINT` 与 `STORAGE_S3_EXTERNAL_ENDPOINT` 要由手机客户端与外部
  识图模型从公网访问，必须写宿主公网地址(当前无域名、无 TLS，形如
  `http://<主站公网IP>:9000`)。写容器名会让这两条链路全部超时。

RustFS 未配置 `RUSTFS_SERVER_DOMAINS` 时只支持路径式寻址，而
`S3StorageRuntime` 已固定 `forcePathStyle: true`，因此 `STORAGE_S3_PUBLIC_BASE_URL`
留空即可 —— 运行时会按路径式补上 `/<bucket>` 段。

`STORAGE_S3_REGION` 与 RustFS 容器的 `RUSTFS_REGION` 保持一致即可。实测 RustFS **不校验**
SigV4 签名里的区域串(用 `z2`、`cn-north-1`、甚至任意乱串签名都能通过),它只校验凭据与
签名本身,所以区域填错不会导致失败 —— 这与之前接七牛 Kodo 时"区域错配即静默 403"的
行为不同,那段事故记录对本部署不适用。凭据同源：`STORAGE_S3_ACCESS_KEY` /
`STORAGE_S3_SECRET_KEY` 就是容器读取的 `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY`，
compose 里不另存一份。

Mail:

```text
MAIL_DRIVER
MAIL_HOST
MAIL_PORT
MAIL_FROM
MAIL_USER
MAIL_PASS
```

AI provider configuration:

```text
AI_PROVIDER
AI_ANALYSIS_API_KEY
AI_ANALYSIS_BASE_URL
AI_ANALYSIS_MODEL
AI_VISION_API_KEY
AI_VISION_BASE_URL
AI_VISION_MODEL
AI_LANGUAGE_API_KEY
AI_LANGUAGE_BASE_URL
AI_LANGUAGE_MODEL
AI_CHAT_API_KEY
AI_CHAT_BASE_URL
AI_CHAT_MODEL
AI_CHAT_COMPRESSION_API_KEY
AI_CHAT_COMPRESSION_BASE_URL
AI_CHAT_COMPRESSION_MODEL
AI_EMBEDDING_API_KEY
AI_EMBEDDING_BASE_URL
AI_EMBEDDING_MODEL
AI_THINKING
AI_ANALYSIS_THINKING
AI_VISION_THINKING
AI_LANGUAGE_THINKING
AI_CHAT_THINKING
AI_CHAT_COMPRESSION_THINKING
```

AI safety configuration (optional):

```text
AI_SAFETY_FORBIDDEN_PATTERNS
```

- Comma- or newline-separated regex strings used by `LlmSafetyPolicyService`.
- If unset or empty, a hardcoded medical-advice baseline is used.
- Example: `AI_SAFETY_FORBIDDEN_PATTERNS=诊断,确诊,停药,\bprescription\b`

Reasoning ("thinking") mode (optional):

```text
AI_THINKING                    # 默认 auto；全局默认值
AI_ANALYSIS_THINKING           # 按角色覆盖，未设则继承 AI_THINKING
AI_VISION_THINKING
AI_LANGUAGE_THINKING
AI_CHAT_THINKING
AI_CHAT_COMPRESSION_THINKING
```

- Values are semantic, not vendor payloads: `auto` | `enabled` | `disabled`.
  Anything else is rejected at startup (a typo must not silently fall back to
  `auto` and leave the operator believing the switch is on).
- **`auto` preserves pre-existing behaviour** and is the default. It applies the
  legacy detection — DeepSeek host (`api.deepseek.com`), or an Aliyun-compatible
  host serving a `qwen3*` model — and emits nothing anywhere else. Upgrading
  without setting these variables therefore cannot change a single request.
- An explicit `enabled` / `disabled` **is** honoured on the recognized families
  even when `auto` would have stayed quiet. That is the point of the switch:
  production used to run a DeepSeek model through an Aliyun MaaS gateway, which
  matched neither legacy branch, so thinking was uncontrolled there.
- How the intent reaches the wire is decided from the role's `BASE_URL`
  (`src/llm-runtime/llm-runtime.service.ts`): DeepSeek gets
  `thinking: { type }`, Aliyun-compatible gateways get `enable_thinking`.
  An unrecognized gateway receives nothing rather than a guessed field, because
  an unknown reasoning parameter is a request-validation error on strict
  OpenAI-compatible servers.

AI 家族的运行时覆盖（配置中心，见下文 rnacos 小节）：

- `AI_<ROLE>_MODEL` / `_BASE_URL` / `_THINKING` 与 `AI_<ROLE>_TEMPERATURE` /
  `_MAX_RETRIES` / `_TIMEOUT_MS` 都是热键，在**每次调用时**解析，优先级为
  **远程文档 > 调用点参数 > 环境基线**。远程值必须压过调用点，否则代码里给生成器的
  采样常量（0.2 温度、30s 超时等）会让这些开关失效。
- `AI_*_API_KEY` 与 `AI_EMBEDDING_DIMENSION` 不在白名单：密钥只从 `.env` 读，
  向量维度是 schema 不变量（换维度等于换向量空间）。角色到键名的映射只在
  `LLM_ROLE_KEYS`（`src/config/services/llm.config.ts`）声明一次，单测会校验它与
  中心白名单、AI 字段表三者一致。
- 提示词覆盖由 `PROMPT_*` 九个键承担，注册表是
  `src/config/runtime/prompt-registry.ts`：发布文本必须保留该键声明的占位符
  （`PROMPT_ASSISTANT_SYSTEM` → `{{tools}}` `{{toolAvailability}}`，
  `PROMPT_MEAL_ANALYSIS_SYSTEM` / `_USER` → `{{language}}`，
  `PROMPT_SUGGESTION_COPY` → `{{tone}}`），缺占位符或超过 8000 字符整份拒绝。
  占位符用当次请求的值填充；日志只记 12 位 sha256 指纹，不记提示词正文。
- Embedding has no chat model, so no `AI_EMBEDDING_THINKING` exists.

检索与助手预算家族的运行时覆盖：

- 19 个 `LIGHTRAG_*` / `SEMANTICA_*` / `ASSISTANT_*` 预算键同样是热键，在**每次调用时**
  解析，远程文档优先于调用点参数与代码常量。两个 sidecar 的 `*_API_KEY` 不在白名单，
  密钥仍只从 `.env` 读。
- 工具参数 schema 与执行侧夹紧读同一份快照：`buildToolDefinitions(names, budgets)` 每次
  构建时按当前预算生成 `maximum` 与描述里的 `(1-N)`，模型看到的窗口与服务端实际接受的
  窗口因此一致；发布更小的上限后，下一次请求即可生效。
- `ASSISTANT_NODE_TIMEOUT_MS`（默认 80s）是单个 agent 节点的整体上限，须大于该节点可能
  触发的最大工具预算（默认 65s）加模型超时（10s）。调大任一工具超时要同步调大本键，
  否则节点先取消，得到的是节点级失败而非工具级信封。
- `LIGHTRAG_ENABLED` / `SEMANTICA_ENABLED` 也可热关：关闭后下一次检索直接返回"未配置"
  信封，`GET /admin/dependencies` 同步反映当前发布值。
- `ASSISTANT_MAX_TOOL_LOOPS`（默认 8，min 1 / max 32）是一轮对话内 agent↔tools
  循环的轮数上限。它是本轮对话唯一的成本边界：路由层删除后没有第二次模型调用来收窄
  工具集，模型可以连续调工具直到自己停下。触顶不静默截断——`stopReason` 为
  `tool_cap_reached`，回复会说明工具轮次已用尽。它与 `ASSISTANT_NODE_TIMEOUT_MS`
  是两个独立约束：轮数够但每轮都慢，仍会先撞节点超时。
- `ASSISTANT_AGENT_RUNTIME`（默认 `graph`）选择本轮的 agent 运行时底座：
  `graph` 为手写 ReAct 循环，`deepagents` 为 createDeepAgent 装配（write_todos
  规划 / 文件系统 / `task` 子智能体委派）。按轮读取、rnacos 发布即生效。未知值
  一律当 `graph`（笔误必须落在已验证路径上）。候选集含 `*_draft` 工具的轮次走
  `graph`：提案确认回路（interrupt → confirm → resume）实现在 graph 上，deepagents
  侧未对接。`deepagents` 路径运行失败时该轮自动回落 `graph`（打 warn 日志），
  不会变成用户可见错误。

队列与餐食清扫家族的运行时覆盖：

- 12 个队列各有一个并发键，映射在 `src/common/queue/queue-runtime.registry.ts` 的
  `QUEUE_CONCURRENCY_KEYS`（类型上覆盖全部 `QUEUE_NAMES`，漏一个编译不过）。发布后
  直接改写运行中 worker 的 `concurrency`，不重建 Queue/Worker、不打断在跑的任务；
  进程重启后回到环境基线。默认值与代码声明一致：cron / report-summary /
  suggestion-explanation 为 2，suggestion-copy-generation 为 3，其余为 1。
- 邮件队列的 `MAIL_QUEUE_MAX_ATTEMPTS` / `BACKOFF_DELAY_MS` / 保留策略在**入队时**
  取快照：已入队任务保留它们创建时的值，只有新任务读新发布值。
- `MEAL_ANALYSIS_REAP_CRON` 变化时按 scheduler id 原地 `upsertJobScheduler`，旧计划
  同时被替换；重排失败只告警，原计划继续触发。`MEAL_ANALYSIS_STALE_AFTER_MS` /
  `REAP_BATCH_SIZE` 在每轮清扫开始时读取。

缓存家族的运行时覆盖：

- 四个 TTL（`MEDICINES_SEARCH_CACHE_TTL_MS` / `MEDICINES_DETAIL_CACHE_TTL_MS` /
  `MEDICINES_SAFETY_TIPS_CACHE_TTL_MS` / `ASYNC_JOB_RESULT_CACHE_TTL_MS`）在**写入
  缓存时**读取快照：已写入的条目保留它自己的寿命，不会被追溯修改；只有下一次 miss
  写入的条目用新值。想让新 TTL 立刻作用于存量数据，必须主动失效对应缓存。
- 药品缓存服务在启动时打一行 `Medicine cache TTLs in force: ...`，发版后可用它确认
  实际生效值；`cache.schema.ts` 的默认值与 `store.constants.ts`、`DEFAULT_RESULT_TTL_MS`
  保持一致，单测守漂移。
- 验证码、登录会话、分享令牌的 TTL 不在这一族：它们由签发/校验逻辑自己持有，属于
  正确性而非调参项。

认证、存储与应用元信息的运行时覆盖：

- 认证家族的七个键（验证码 TTL/冷却/限流窗口与上限/码长、OAuth state TTL、JWT 两个
  TTL）在**签发或校验的当次**读取快照：JWT 只影响新签发的令牌，已在客户端手里的
  access/refresh token 保留自身 `exp`；验证码只影响新码，已发出的码保留原 TTL。
  密钥（`JWT_*_SECRET`）不在白名单。
- `VERIFICATION_CODE_LENGTH` 允许 4-8：请求侧 DTO 因此接受 4-8 位数字而非固定 6 位，
  否则热改码长会让登录/改邮箱/重置密码的校验先拒绝用户刚收到的码。冷却时间若发布得比
  码 TTL 长，服务端按码 TTL 夹紧。
- 存储家族覆盖 bucket / region / `publicBaseUrl` / 签名有效期 / 上传上限；SecretId、
  AccessKey、endpoint 仍只从 `.env` 读。改动只影响**此后签出**的 URL 与上传：已写入
  的对象留在原 bucket，已签出的 URL 保留原有效期。S3 与 OSS 的 SDK 客户端在 bucket 或
  region 变化时惰性重建。
- 应用元信息四个键改为**逐请求**读取，`MIN_CLIENT_VERSION` / `DOWNLOAD_URL` 发布后
  下一次调用即返回新值；发布空字符串视为未配置，回退 `.env`。

运维家族的运行时覆盖：

- `LOG_LEVEL` 发布后立即改写 pino 根 logger 的 `level`（`PinoLogger.root.level`），无需
  重启；启动时按 `NODE_ENV` 解析出的级别是基线。
- `SLOW_REQUEST_THRESHOLD_MS` / `SLOW_QUERY_THRESHOLD_MS` 在**每次观测**读取快照：
  改动只影响之后的请求与查询，已记录的慢日志不受影响。
- `METRICS_ENABLED` 逐次判定：关闭后 `/metrics` 返回 404，各 `record*` 调用变成空操作；
  重新打开时默认采集器无需再次启动（见上文 `METRICS_ENABLED`）。
- `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` 在每个请求进入限流 guard 时读取快照；Redis 里
  已存在的计数键保留原窗口，新值从下一次计数开始生效。路由级 `@Throttle(...)` 的
  更严格设置仍然优先。

`AI_PROVIDER` selects the **operator-role** wire protocol for `AI_*_BASE_URL` /
`API_KEY` / `MODEL`. Allowed values:

- empty — operator AI off
- `openai-compatible` — legacy alias for `openai-completions` (presets keep this)
- any entry in `MODEL_PROTOCOLS` (same vocabulary as user models; see
  `capabilities.json` → `modelProtocols`)

Operator and user paths both execute through pi-ai for non-OpenAI protocols;
`openai-completions` (and the alias) still use LangChain `ChatOpenAI` for
operator generators that need DeepSeek/Aliyun thinking quirks and
`withStructuredOutput`. Embeddings always use the OpenAI embeddings HTTP shape.

User-configured models still pick protocol **per provider** in the models
module; that choice is independent of `AI_PROVIDER`.

Each operator role is independent. If a role is configured, that role must provide
all of `BASE_URL`, `API_KEY`, and `MODEL`. Partial role configuration is rejected
at startup.

DeepSeek compatibility note:

- When an AI role points to `https://api.deepseek.com`, Lucent disables DeepSeek `thinking`
  mode by default for LangChain OpenAI-compatible chat runtime creation. This prevents Today/Report
  streaming tool-use requests from failing on `tool_choice`.
- That default is now `AI_THINKING=auto` behaviour and can be overridden per deployment or per
  role with `AI_<ROLE>_THINKING` (see the reasoning-mode section above).

Recommended role split:

- `AI_ANALYSIS_MODEL`: 今日分析、周报、月报等长文本分析生成
- `AI_VISION_MODEL`: 食物图片识别、睡眠检测截图理解等视觉入口
- `AI_LANGUAGE_MODEL`: 自然语言记一笔、口语化结构提取
- `AI_CHAT_MODEL`: 轻聊天页的主对话模型
- `AI_CHAT_COMPRESSION_MODEL`: 长对话摘要、压缩历史上下文的低成本模型
- `AI_EMBEDDING_MODEL`: RAG 检索向量化、知识库分片索引和查询向量生成

LightRAG sidecar — 中文散文检索(说明书字段级语义检索 + 医学问答):

```text
LIGHTRAG_ENABLED            # 默认 false；关闭时检索工具返回"未配置"信封，不抛错
LIGHTRAG_BASE_URL           # 默认 http://lightrag:9621
LIGHTRAG_API_KEY            # 启用时必填（sidecar 调用密钥）
LIGHTRAG_TIMEOUT_MS         # 默认 8000；`naive` 模式的客户端超时
LIGHTRAG_GRAPH_TIMEOUT_MS   # 默认 60000；图模式的客户端超时（见下方说明）
LIGHTRAG_GRAPH_SOURCES      # 默认 leaflet；逗号分隔，含义是"这些来源的图已建好"
LIGHTRAG_WORKSPACE_LEAFLET  # 默认 leaflet
LIGHTRAG_WORKSPACE_QA       # 默认 qa
```

`LIGHTRAG_ENABLED=true` 时启动校验要求 `LIGHTRAG_API_KEY` 非空；关闭状态下残留的
base URL / key 不阻断启动。**这几个变量与上面的 `AI_*` 完全独立**：LightRAG 侧用自己的
变量名与自己的凭据，即使指向同一家厂商也是两套配置、两个 key、各自轮换、各自限流。

> **图模式（`local`/`global`/`hybrid`/`mix`）与这两个变量**：图模式每次查询要现调 LLM
> 做关键词抽取、再遍历图，实测 16–29 秒（`naive` 是 352ms），因此需要一个远大于 8 秒的
> 预算。`LIGHTRAG_GRAPH_SOURCES` 决定**哪些来源允许**图模式——它是"**索引建没建**"的
> 运维事实，不是代码分支：没建图却放行图模式的后果**不是报错，是空结果**（图模式拿不到
> 实体，`coverage.reason` 会如实说明）。设成空串即回到"图模式全禁"。
>
> 超时是三层嵌套的，改动时三个值要一起看：
> 客户端 `LIGHTRAG_GRAPH_TIMEOUT_MS`(60s) < 工具级
> `RETRIEVAL_TOOL_EXECUTION_TIMEOUT_MS`(65s) < 图节点
> `ASSISTANT_NODE_TIMEOUT_MS`。客户端必须是最小的那个，超时信封里才会是
> "检索超时"而不是工具层那句笼统的 "Tool execution timed out."。
>
> 依据见 `lightrag-eval/results/mode-comparison.md`（line 132-134 与结论 5）。

关闭时 `search_cn_knowledge` 在 `GET /assistant/capabilities` 上报
`disabledReason: 'retrieval_unavailable'`——中文散文检索没有降级路径，必须让客户端
看见"检索暂不可用"而不是"确实没有证据"。

> **`LIGHTRAG_WORKSPACE_*` 的当前实情**：上游 #2527 确认单实例仅支持单 workspace，
> 实测 `LIGHTRAG-WORKSPACE` 头并不改变实际读写位置（`get_workspace_from_request`
> 只被 `/health` 调用）。两个 workspace 变量仍然保留在契约里，但**同一 sidecar 实例上
> `leaflet` 与 `qa` 实际落在同一命名空间**，靠灌入时写入的 doc id 前缀
> （`leaflet:` / `qa:`）区分来源。需要真正隔离时应另起一个 sidecar 实例。

**sidecar 自身的配置不在这里。** LightRAG 进程（Python 容器）读它自己那份独立 env
文件：模板位于 `infra/lightrag/`（默认 `.env.example` = PG 四件套；图变体见
`.env.neo4j.example` / `.env.memgraph.example`），使用时同目录复制去掉 `.example`
后缀；其中包含存储四件套（`LIGHTRAG_*_STORAGE`）、独立 `POSTGRES_*` 与按角色分离的
模型变量。图后端：`PGTableGraphStorage`（最轻，默认）/
`Neo4JStorage` / `MemgraphStorage`（上游官方；勿与 neo4j 同机同开）。单独一份文件的
理由是**凭据暴露面**：共用 Lucent 的 `.env` 会让那个 Python 容器读到 `JWT_*` /
`DATABASE_URL` / 微信密钥，而这一点靠变量覆盖解决不了。

两处唯一共享的值是 `LIGHTRAG_API_KEY` —— Lucent 侧的调用密钥与 sidecar env 里的同名项
**必须一致**（鉴权握手，不是模型配置复用）。

> **抽取/关键词必须用便宜的非 thinking 模型，查询才用强模型**（2026-09-21 更正）。
> 按角色分离的变量就是为此存在的：`EXTRACT_LLM_MODEL` / `KEYWORD_LLM_MODEL` 与
> `QUERY_LLM_MODEL`。若三者配成同一个强模型且不关 thinking，建图会慢一个数量级，
> 而且**抽出的实体名会带上剂量单位**（实测 `2 Tablets`、`20mg Per Kilogram`
> 被当成实体）。两条纪律：
>
> - **关 thinking** 走 role 级 provider option，变量名是
>   `{ROLE}_{BINDING}_{FIELD}`，值为 JSON：`EXTRACT_OPENAI_LLM_EXTRA_BODY={"enable_thinking": false}`
>   （`KEYWORD_*` 同理）。实测同一句话默认调用返回 999 字符 reasoning、耗时 4644ms，
>   关掉后无 reasoning、486ms。
> - **并发闸门是 `MAX_ASYNC_LLM`**（每角色 LLM 调用并发，默认仅 4），
>   不是 `MAX_PARALLEL_INSERT`（那只管文档级 / PG 写入并发）。只调后者等于调错管道。
>
> 另外 `SUMMARY_LANGUAGE` 默认 `English`（会把实体描述写成英文），中文语料要显式设
> `Chinese`；默认实体本体是 `Person`/`Organization`/`Location` 那套通用类型，对药品
> 说明书不对口，用 `ENTITY_TYPE_PROMPT_FILE` 指定领域 profile（`PROMPT_DIR` 默认
> `./prompts`，只认裸文件名 + 固定子目录 `entity_type/`，**不接受绝对路径**）。
> 完整清单与实测数据见 `infra/lightrag/.env.example` 与
> `lightrag-eval/results/mode-comparison.md` §九。

> **嵌入维度是「声明」与「投递」两个变量，只设一个会写入失败**（2026-10-02 实测）。
> `EMBEDDING_DIM` 只声明期望维度并据此建向量表（如 `..._768d`）；真正把维度作为
> `dimensions` 参数发给 API 的是 `EMBEDDING_SEND_DIM`，其**默认值为 `false`**
> （jina/gemini 会被强制为 `true`，OpenAI 兼容端点必须显式打开）。文本向量模型普遍
> 支持动态降维且**默认输出不等于你要的维度**：`text-embedding-v4` 支持 64–2048，
> 不传 `dimensions` 时返回 1024。于是 LightRAG 按 768 建表、API 返回 1024，
> 10 条 embeddings 共 10240 个数除不尽 768，`PGVectorStorage[entities]` flush 失败、
> 整批文档标 `failed`：
>
> ```
> Embedding dimension mismatch detected: total elements (10240) cannot be
> evenly divided by expected dimension (768)
> ```
>
> 启动日志里可提前核对，不必等报错：
> `Send embedding dimension: True by env var (dimensions=768, has_param=True, binding=openai)`
> —— 若是 `False`，无论 `EMBEDDING_DIM` 填多少都不会生效。

启用步骤（复制模板 → 填模型 key → 起 profile，见模板头注释）：

```bash
cp infra/lightrag/.env.example infra/lightrag/.env   # 填入模型 key 与 LIGHTRAG_API_KEY
docker compose -f compose.dev.yaml --profile lightrag up -d lightrag
# 然后在 .env.development 里设 LIGHTRAG_ENABLED=true 与同名 LIGHTRAG_API_KEY
```

`LIGHTRAG_BASE_URL` 在 dev 走 `http://127.0.0.1:9621`（compose profile 发布到回环），
在 production 走默认的容器名地址（同 compose 网络）。

### A2UI generative surfaces — 客户端目录标识

```text
A2UI_CATALOG_ID
```

可选。它是客户端在 `capabilities` 里广播的 catalog 标识，也是模型应当写进
`createSurface.catalogId` 的值（`POST /layouts/:surface/generate` 与 `/turn`）。

A2UI 规范只把 `catalogId` 当作字符串标识，不要求它能解析出内容，所以它不必是
真实 URL。但它**是对外发布的标识符**：命名空间了这个客户端能渲染的组件词汇表，
并出现在模型产出的每一条 `createSurface` 里。因此它是**部署事实**，不是代码常量
——fork、白标或自建实例不需要打补丁就能用自己的标识。

留空是**受支持的状态**：提示词不写具体 id，而是要求模型照抄客户端 `capabilities`
里给的那个，而不是自己编一个。自建部署通常保持留空即可。

**不要**把某个域名直接写进代码充当这个值——那样等于替部署方选定了它可能并不
拥有的域名。

### Semantica sidecar — 英文侧 OAG（本体推理）

```text
SEMANTICA_ENABLED    # 默认 false；关闭时 reason_ontology 返回"未配置"信封，不抛错
SEMANTICA_BASE_URL   # 默认 http://semantica:8099
SEMANTICA_TIMEOUT_MS # 默认 20000；须大于 sidecar 的查询超时（默认 15s）
SEMANTICA_API_KEY    # 与 sidecar 的 API_TOKEN 必须一致；仅 ENABLED=true 时强制
```

**两侧共享一个握手凭据。** `SEMANTICA_API_KEY`（本侧）与 `API_TOKEN`（sidecar 侧）是
同一个值：sidecar 除 `/health` 外的每个端点都要求 `Authorization: Bearer <它>`。

早期版本没有这一项，理由是 sidecar 只在内网 compose 网络上、不发布宿主端口。分机部署
（app 在主站、Neo4j + sidecar 在图库机）之后该前提不成立，于是补上 —— sidecar 会按调用方
的要求执行只读 Cypher，仅靠安全组白名单收口不够。

**启动期交叉校验**：`SEMANTICA_ENABLED=true` 而 `SEMANTICA_API_KEY` 缺失（含空白串）时
校验直接失败，进程起不来。没有这条校验，漏配要到第一次推理调用才暴露，而上层把 401 归一
成 `kind: 'unauthorized'` 后呈现的是"推理服务不可用"——一个配置错误被伪装成基础设施故障。
关闭状态下即便残留了 base URL / key 也不报错。

### 用户连接器凭据

```text
CONNECTOR_ENCRYPTION_KEY              # base64，解码后恰好 32 字节。生产环境必填
CONNECTOR_DEFAULT_TIMEOUT_MS          # 默认 10000
CONNECTOR_MAX_TOOLS_PER_SERVER        # 默认 50
CONNECTOR_MAX_SERVERS_PER_USER        # 默认 20
CONNECTOR_CATALOG_SUMMARY_MAX_LENGTH  # 默认 160
```

`CONNECTOR_ENCRYPTION_KEY` 是密钥，只存在于 `.env`，不进运行时快照。生产环境缺失，或任何环境里给了一个解码后不是 32 字节的值，进程拒绝启动。开发与测试可以不设；不设时只能安装不带凭据的连接器，带 token 或 OAuth 密钥的写入会失败，不会改成明文。

其余四个键是热键，管单次调用超时、每个 server 放进目录的工具数、每个用户能装的 server 数，以及提示词里每条工具摘要的截断长度。

### IM 渠道侧车与 bot 凭证

```text
CHANNEL_SIDECAR_SECRET     # apps/channel ↔ monolith 内部 API 共享密钥
CHANNEL_ENCRYPTION_KEY     # 渠道 bot secrets AES-GCM；缺省回退 CONNECTOR_ENCRYPTION_KEY
```

侧车用请求头 `x-channel-sidecar-secret` 调
`POST /api/v1/channels/internal/resolve|turn` 与
`GET /api/v1/channels/internal/sidecar-config`。两边必须同一字符串；未设时
开发环境内部接口拒绝侧车调用（不要用空串当「关闭」）。

`CHANNEL_ENCRYPTION_KEY` 只加密用户在 Settings 里保存的渠道 bot 密钥
（飞书 appSecret 等），不进运行时快照。缺省时与连接器共用
`CONNECTOR_ENCRYPTION_KEY`；生产建议单独设一把，避免轮换连接器密钥时误伤
渠道 bot。解码后必须恰好 32 字节（`openssl rand -base64 32`）。

### MCP 端点 — 把知识检索暴露为外部协议

```text
MCP_ENABLED          # 默认 false；关闭时整个端点不注册（不是返回 404）
MCP_API_KEY          # bearer token；未设置时端点无鉴权，启动会 warn
MCP_ALLOWED_ORIGINS  # 逗号分隔的允许来源（防 DNS rebinding）
```

**三个键都是运行时热键**（`retrieval.schema.ts` 的 `booleanField` /
`stringField`），读取顺序与其它 sidecar 一致：**运行时快照 → env 基线 → 兜底**。
`MCP_ENABLED` 走快照是必要的——它是开关，改开关不该要重启。

⚠️ **但热更只作用于新会话**：路由在 `onModuleInit` 注册，发布 `false` 之后不再创建
会话，已注册的 `POST`/`GET` 路由要到重启才消失（中途摘路由会掐断在途的 SSE 流）。
操作顺序：置 `false` → 排空 → 重启。

路径 `/api/v1/mcp`，**单一端点同时接受 `POST` / `GET` / `DELETE`**（MCP
Streamable HTTP 要求单端点）。只在 `MCP_ENABLED=true` 时由
`McpRegistrationService.onModuleInit` 注册路由——关闭是「不存在」，不是
「存在但拒绝」。

**安全三条是规范强制的，不是可选项**（[MCP 2025-06-18 ·
Transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)）：

1. **`Origin` 必须校验**（`MCP_ALLOWED_ORIGINS`）。缺了它，远端页面可以用 DNS
   rebinding 驱动本地服务。**不带 `Origin` 的请求放行**——CLI 与其它服务不发这个头，
   拒绝它们会切断主要用例。
2. **只绑回环**：监听地址由 Fastify 实例决定，部署侧配置，不默认 `0.0.0.0`。
3. **所有连接必须鉴权**。`MCP_API_KEY` 未设置时端点开放，启动日志会 `warn` ——
   静默的无鉴权模式正是内网端点被暴露到公网的方式。

**会话**：`Mcp-Session-Id` 走响应头。无会话 id 的非 `initialize` 请求回 `400`；
未知会话 id 回 `404`。`DELETE` 终止会话。

**暴露范围是领域决策，不是过滤器**。`domain/mcp/exposure.ts` 手写 8 个知识检索工具，
**不**导出用户私有数据（`get_records_*` 等，跨进程只会放大越权面）与写入提案
（`propose_*`，离开 confirm 端点就没有意义）。该文件同时断言这些工具的
`requiredSources` 全为空——这是「MCP 只认证服务、不认证带数据的用户」成立的前提。

**工具名是 `lucent__<rawName>`**，纯函数，不掺任何运行时值：会话历史、权限规则与
客户端缓存都挂在这个字符串上。

### Mem0 sidecar — 跨会话长期记忆

```text
MEM0_ENABLED    # 默认 false；关闭时记忆块为空、检索工具返回"未配置"信封，不抛错
MEM0_BASE_URL   # dev http://127.0.0.1:8888；生产 http://mem0:8000（compose 服务名）
MEM0_API_KEY    # 与 sidecar 的 ADMIN_API_KEY 必须一致；仅 ENABLED=true 时强制
MEM0_TIMEOUT_MS # 默认 5000；记忆读写都在请求路径上
```

**sidecar 自己的配置不在本文件。** 它读 `infra/mem0/.env`（模板见该目录），
与 lightrag / semantica 同一处置：独立进程、独立镜像、独立升级周期。
两侧唯一共享的值是 `MEM0_API_KEY` ↔ `ADMIN_API_KEY`。

**存储是两个独立 database，不是两个 schema。** 复用既有 Postgres 容器，但
`mem0`（pgvector 记忆表）与 `mem0_app`（它自己的 `users` / `api_keys` /
`request_logs`，Alembic 首启建表）必须是独立库：它的 `users` 表与 Prisma 的
`User` 同名，同库必然撞名。两个库都要 `CREATE EXTENSION vector`。

**建库是启动时自动做的，不是运维手动步骤。**
`apps/monolith/scripts/db/ensure-mem0-databases.ts` 在 `MEM0_ENABLED=true` 时由
`entrypoint.sh` 调用（在 `prisma migrate deploy` 之后、应用启动之前），建好两个库
并 `CREATE EXTENSION IF NOT EXISTS vector`。每条语句先做存在性检查，重复启动是
空操作；`MEM0_ENABLED` 不为 `true` 时脚本直接返回，不碰数据库。

不放 `docker/postgres` 的 initdb 目录，是因为那套**只在数据目录为空时执行**——
存量卷（dev 与生产机）都已初始化，放那里会被静默跳过，正是最需要它的地方失效。
本地要单独跑：`pnpm db:ensure:mem0`（需 `MEM0_ENABLED=true` 与 `DATABASE_URL`）。

`CREATE DATABASE` 与 `CREATE EXTENSION vector` 都需要超级用户。`DATABASE_URL` 用的是
部署自己的角色，官方 Postgres 镜像在设置 `POSTGRES_USER` 时把它建成超级用户，
dev（`postgres`）与生产（`lucent`）都满足。

**镜像不是上游那个。** 官方 `mem0/mem0-api-server:latest` **只有 arm64**
（实测 `no matching manifest for linux/amd64`），amd64 宿主拉不下来；而且它自
2025-09 后再未推送，早于 auth 与 dashboard 的加入。两个 compose 因此 pin 到
`amerenda/mem0-server` 的具体 digest——官方 `server/` 源码的 amd64 重建
（`Dockerfile` / `requirements.txt` 与上游逐字一致），持有 `JWT_SECRET` 与数据库
口令的镜像必须锁 digest，不能跟 `latest`。

**healthcheck 打 `/docs` 而不是 `/health`。** 这个服务没有 `/health` 端点（实测
404）；`/docs` 是 FastAPI 自带的 OpenAPI 页面，不需要鉴权，且只有应用真正完成
startup 才会 200。

**`/app/history` 必须挂卷。** Mem0 的变更历史是容器内 SQLite
（`HISTORY_DB_PATH`，默认 `/app/history/history.db`），不在 Postgres 里。不挂卷
会在首次启动直接 `unable to open database file`，重建容器还会丢历史。

**provider 白名单写死在 sidecar 里。** `server/main.py` 的
`BUNDLED_LLM_PROVIDERS` / `BUNDLED_EMBEDDER_PROVIDERS` 只接受
openai / anthropic / gemini，白名单外的 provider 在 `POST /configure` 阶段即
400。但 `openai` provider 支持 `baseURL`（`mem0ai` 的
`baseURL: config.baseURL || config.url`），所以模型池只要是 OpenAI 兼容的，
配 `provider: openai` + 自建 `baseURL` 即可零改造接入，不必改它的 Python。

**`AUTH_DISABLED` 不得为 true**（`JWT_SECRET` 缺失时 auth 端点直接 500）。
`MEM0_TELEMETRY` 默认 true 会向 Mem0 上报 install UUID 与邮件域，两个 compose
都已设成 `false`。

### Neo4j 直连 — 业务只读图查询

```text
NEO4J_URI           # 例如 bolt://127.0.0.1:7687；缺失即视为「未启用」
NEO4J_USER          # 默认 neo4j
NEO4J_PASSWORD      # 仅有 .env；缺失即视为「未启用」
NEO4J_DATABASE      # 默认 neo4j
NEO4J_TX_TIMEOUT_MS # 默认 8000；同时用作 driver 的 connectionTimeout
```

**和 semantica 是两条路径，不是二选一。** semantica 继续负责 agent 生成 Cypher 与
`/reason` 规则推理；这组键服务的是**业务只读图查询**（`/medicines/relations/*` 的 9 个
多跳查询）。选择直连的理由是超时预算：sidecar 的对端 `statement_timeout` 是 15 秒，
多跳机制查询容易逼近它，而直连可以自己设事务超时。

**全部可选，缺失即「未启用」。** `NEO4J_URI` 或 `NEO4J_PASSWORD` 任一为空都不算启用：
端点返回 `status: "notConfigured"` 而不是启动失败——CI 与大多数本地环境没有图库，
不能因为图不可达就起不来服务。口令只从 `.env` 读，不进运行时快照、不进日志。

**失败是可区分的状态，不是空结果。** 9 个端点统一返回
`{ status: 'ok' | 'notConfigured' | 'unavailable' | 'timeout', ... }`：
`ok` + 空数组表示「图上确实没有」，其余表示「我们无法回答」。客户端必须把这两类
分开显示——把知识缺口渲染成「无风险」是用药场景里最危险的静默降级。

**无向匹配是排查时的第一个坑。** `INTERACTS_WITH` 在 Neo4j 里只存了单向的 2,534 条边；
反向边原本由 semantica 的 `graph/orientation.py` 在**出图时**合成，直连走不到那条路径。
所以涉及相互作用的查询必须写 `-[r]-`；写成 `->` 会返回 0 条且看起来完全正常。

服务**不可达**（配了 key 但对方没起来）仍属运行时问题：表现为工具返回"推理不可用"信封，
而不是进程起不来。

`SEMANTICA_TIMEOUT_MS` 的下限要高于 sidecar 自己的查询超时（默认 15s）：
否则"查询太慢"会先被客户端掐断，拿不到 sidecar 的结构化超时报错，重试回路也就收不到
"收窄查询"这个可执行的提示。

可用性判定：`reason_ontology` 在 sidecar 关闭时上报
`disabledReason: 'retrieval_unavailable'`——与 LightRAG 那条线同一条纪律（没有降级路径，
必须让客户端看见"暂不可用"而不是"确实没有证据"）。两条线**各自独立判定**：一个 sidecar
挂掉不会把另一个的工具也标成不可用。

**sidecar 自身的配置不在这里**：图后端选择与连接参数在它自己的 env 文件里（模板
`infra/semantica/.env.example`；FalkorDB 另见 `.env.falkordb.example`），与 Lucent 的
`DATABASE_URL` 完全独立（图**不进 Prisma 迁移域**）。

```text
GRAPH_BACKEND          # neo4j（默认）| falkordb | apache-age | amazon-neptune
NEO4J_* / FALKORDB_* / AGE_* / NEPTUNE_*   # 按 GRAPH_BACKEND 填对应一组
```

官方 Semantica GraphStore 四后端均已接入 sidecar；AGE / Neptune 为 BYO（无本仓
compose 服务）。换后端须空库重灌，不能热切换。dev 也可以直接在本机跑（不起容器）：

```bash
cd apps/ontology && uv run uvicorn semantica_service.main:app --port 8099
# 然后在 .env.development 里设 SEMANTICA_ENABLED=true 与
# SEMANTICA_BASE_URL=http://127.0.0.1:8099
```

**图库容器由编排提供**（图库机 `compose.graph.yaml`；主站可 `include` 同一批 yaml）：

```text
NEO4J_PASSWORD   # neo4j profile 必填（按 :?required 硬失败）
NEO4J_IMAGE      # 可选，默认 neo4j:5.26.31-community（钉补丁号）
FALKORDB_IMAGE   # 可选，默认 falkordb/falkordb:6.4.0
```

`semantica` 对 `neo4j` / `falkordb` 的 `depends_on` 均为 `required: false`，按
`GRAPH_BACKEND` 只起对应 profile 即可。

> **⚠️ Neo4j 容器的环境变量有硬约束**：除 `NEO4J_AUTH` 外，任何 `NEO4J_` 前缀的变量
> 都被当作配置键解析，**未声明的键会让容器拒绝启动**（`Failed to read config:
Unrecognized setting`）。因此：
> ① 口令**不能**再用一个 `NEO4J_PASSWORD` 环境变量传给 Neo4j 容器（会被解析成
> `server.password` 而报错），编排改用非该前缀的 `LUCENT_NEO4J_PASSWORD` 承载裸口令
> 供 `cypher-shell` 探针使用；
> ② 只写 5.26 真实存在的内存设置（`heap.initial_size` / `heap.max_size` /
> `pagecache.size`）。`server.memory.recovery_policy` 在 5.26 **不存在**，照抄会让库起不来。

> **`semantica` 服务**定义在 `compose.graph.yaml`（图库机）与 `compose.dev.yaml`
> （本地，profile 门控）里。它**不在主站的 `compose.yaml` 里** —— 分文件后主站的
> `docker compose up -d` 看不到它，不需要再用 profile 防止误起
> （拆分理由见 `docs/reference/deployment.md` 与 ADR-0023 的 2026-10-12 修订）。

Observability:

```text
LOG_LEVEL
LOG_FORMAT
SLOW_REQUEST_THRESHOLD_MS
SLOW_QUERY_THRESHOLD_MS
METRICS_ENABLED
WORKER_MODE
WORKER_PROBE_PORT
THROTTLE_TTL_MS
THROTTLE_LIMIT
THROTTLE_DISABLED
SSE_MAX_CONNECTIONS
SSE_MAX_CONNECTIONS_PER_USER
METRICS_USER
METRICS_PASSWORD
OTEL_ENABLED
OTEL_EXPORTER_OTLP_ENDPOINT
OTEL_SERVICE_NAME
OTEL_RESOURCE_ATTRIBUTES
OTEL_METRICS_EXPORTER
OTEL_TRACES_SAMPLER
OTEL_TRACES_SAMPLER_ARG
LANGFUSE_ENABLED
LANGFUSE_PUBLIC_KEY
LANGFUSE_SECRET_KEY
LANGFUSE_BASE_URL
VICTORIALOGS_URL
```

- `LOG_LEVEL` — pino log level (`error` / `warn` / `info` / `debug` / `verbose`).
  **未设置**时按环境取默认（在 `src/common/logger/logger.config.ts` 的 `resolveLevel` 解析）：
  development = `debug`、test = `error`、production = `info`。显式设置的值总是优先。
  校验层刻意**不**给它默认值 —— 写死默认值会让该校验结果先于按环境解析生效，
  把三种环境的日志级别压成同一个。
- `LOG_FORMAT` — 日志格式（`pretty` = 人读 / `json` = 机器采集）。**未设置**时按环境取默认：
  development 用 `pretty`，其余环境用 `json`（在 `logger.config.ts` 解析）。
  与 `LOG_LEVEL` 同理，校验层刻意**不**给它默认值 —— 写死 `.default('pretty')` 会让
  生产输出 pretty 而不是 JSON，直接影响日志采集。
- `SLOW_REQUEST_THRESHOLD_MS` — requests exceeding this duration (in ms) trigger a `warn` log
  via `SlowRequestInterceptor`. Default: `2000`. Range: 10–300000.
- `SLOW_QUERY_THRESHOLD_MS` — Prisma queries exceeding this duration (in ms) emit a
  `warn` log. Default: `500`. Range: 10–600000.
- `METRICS_ENABLED` — enable/disable Prometheus metrics collection (`prom-client`).
  Default: `true`. Set to `false` in test environment. When enabled, the `/metrics`
  endpoint exposes Prometheus exposition format for scraping. Default collectors are
  registered at bootstrap even when disabled, so enabling the switch later takes
  effect on the next scrape without a restart. See ADR-0006 for the full
  observability strategy.
- `WORKER_MODE` — 本进程在 Queue/Worker 进程分离中的角色。取值 `full`（缺省，
  Range 内唯一向后兼容值）/ `api` / `worker`。
  - `full`：Queue + Worker + 队列深度轮询同进程 —— 本地开发、e2e、单机部署的唯一形态。
  - `api`：建 Queue 与入队侧，**不建 Worker**，仍做队列深度轮询。此进程永不消费，
    也**永不执行重活**（Redis 不可用时直接返回 503，而不是回退同步执行）。
  - `worker`：建 Queue + Worker 消费，**不监听业务 HTTP**（不注册 `/api`、`/admin`），
    只暴露 `WORKER_PROBE_PORT` 上的 `/healthz` 与 `/metrics`；不做队列深度轮询
    （深度是全局事实，由 api 进程单一读取）。
  - 它属于**进程引导键**：在 Nest/ConfigService 之前经 `process.env` 读取，但不进
    运行时快照（角色不能热切换）。拼错的值在启动期被 schema 拒绝 —— 否则进程会以
    `full` 起来并在 api 里消费队列，是最难察觉的故障形态。
  - 生产拆分时由 `compose.yaml` 按 service 注入，**不要写进 `.env`**：两个 service
    共用同一份 `env_file`，写进去会让两边读到同一个值。
- `WORKER_PROBE_PORT` — `worker` 模式下的探针与指标端口。Default: `3001`，
  Range: 1–65535。`api` 与 `full` 模式不监听该端口。默认只在容器网络内可达；
  若要让跨机监控抓 worker 的 `/metrics`（`bullmq_jobs_total` 只在消费进程累加），
  需显式发布该端口并用安全组按来源 IP 收口，与 `9100` 同一处置。
- `THROTTLE_TTL_MS` — global rate-limit window in ms. Default: `60000`.
  Range: 1000–3600000.
- `THROTTLE_LIMIT` — requests allowed per window per client. Default: `100`.
  Range: 1–1000. Route-level `@Throttle(...)` overrides still win over this value.
- `THROTTLE_DISABLED` — 整体跳过限流守卫。Default: `false`。
  `true` 时 `RuntimeThrottlerGuard.canActivate` 直接返回 `true`，请求不再计数、不再返回
  429。**只允许在压测 / 故障演练环境开启**：它与上面两项是两回事——`THROTTLE_TTL_MS` /
  `THROTTLE_LIMIT` 只调窗口与配额（`limit` 的 schema 上限是 1000，因此靠它们无法真正
  "无限"），而本项把守卫短路，不受 schema 上下限约束。当前拓扑无反代，置 `true` 后
  唯一的流量防线只剩云安全组，故生产必须保持 `false`。
  与运行时文档（`THROTTLE_*` 可经 rnacos 热更新）不同，本项**只从环境变量读**、
  不进运行时快照，避免压测脚本同时依赖两处状态。
- `SSE_MAX_CONNECTIONS` — 单实例允许同时打开的 SSE 连接总数。Default: `500`，
  Range: 1–100000。超限时新连接在写响应头之前即被拒绝，返回 `503`（Problem Details
  码 `DEPENDENCY_UNAVAILABLE`），不排队。长连接不耗 CPU 但每条都持有 response 缓冲
  与上游流引用，无上限时几百条连接即可把进程内存顶到数 GB。
- `SSE_MAX_CONNECTIONS_PER_USER` — 单用户允许同时打开的 SSE 连接数。Default: `3`，
  Range: 1–1000。防止单个账号刷爆实例总配额、把其他用户挡在门外。
  当前连接数经 `sse_active_connections` Prometheus gauge 暴露。
- `METRICS_USER` — Basic Auth username for `/metrics`. When set together with
  `METRICS_PASSWORD`, the `/metrics` endpoint requires HTTP Basic Auth.
- `METRICS_PASSWORD` — Basic Auth password for `/metrics`. Must be set together
  with `METRICS_USER`.
- `OTEL_ENABLED` — **默认开启**：未设置即启动 OpenTelemetry SDK，仅显式 `false` 时关闭。
  开启后自动插桩 HTTP/DB/Redis **与 Prisma query**（`@prisma/instrumentation`）；所有日志
  带 `trace_id` / `span_id`。BullMQ Worker 与 Cron Job span 由 `bullmq-otel` 遥测产生，
  异步任务日志同样带 `trace_id`。默认值在 `src/tracing.ts`（在 ConfigModule 之前运行、
  读裸 `process.env`）与校验层（`z.enum(['true','false']).default('true')`）**两处必须
  一致**。未起 collector 时导出失败走静默丢弃路径，不阻断业务。见 ADR-0010。
- `OTEL_EXPORTER_OTLP_ENDPOINT` — OTLP HTTP trace reporting endpoint. Default:
  `http://127.0.0.1:4318/v1/traces`。**一律填本机 otel-collector 的基地址**
  （`http://<collector>:4318`，不带 `/v1/traces`）：后端（VictoriaTraces / OpenObserve）
  只由 `monitoring/otel-collector/config.yaml` 的 `exporters` 决定，换后端改那份配置
  - 热加载，**不必改这里、不必重启 app**。
  * 归一化逻辑在 `src/config/env/observability.endpoint.ts` 的 `resolveTracesEndpoint`：
    基地址自动补 `/v1/traces`，去掉结尾斜杠避免拼出 `//v1/traces`；已经是
    `/v1/traces` 结尾的完整 URL 原样使用（增量迁移期指向非标准后端时的写法）。
  * ⚠️ **容器里填 `127.0.0.1` 指的是 app 容器自己**，不是宿主机。app 与 collector
    不在同一网络命名空间时必须填 `host.docker.internal` 或宿主机内网地址，否则
    **一个 span 都到不了 collector 且不会有任何报错**（导出失败是静默丢弃的）。
  * 该地址在 `src/tracing.ts` 里读取（早于 ConfigModule），读的是裸 `process.env`。
  * 未起 collector 时导出失败走静默丢弃路径，不阻断业务。见 ADR-0010。
- `OTEL_SERVICE_NAME` — OTel 语义约定的 `service.name`。Default: `lucent-monolith`
  （`src/config/env/observability.resource.ts` 的 `DEFAULT_SERVICE_NAME`）。空白串按
  「未设置」处理并回落默认值。
  ⚠️ 缺这项或填空串时，SDK 会把它变成 `unknown_service:node`，平台侧的服务过滤与
  归组**静默失效** —— 不报错，只是查不到。
- `OTEL_RESOURCE_ATTRIBUTES` — OTel 标准的附加资源属性（`k=v,k=v`）。用它可以注入
  `deployment.environment.name` 与 `service.version`（建议填构建期 git 短 SHA，
  不要写静态字符串）。`deployment.environment.name` 不设时回落 `NODE_ENV`；
  两项都不定会让 staging 流量混进生产统计。
  解析用最小实现（见 `parseResourceAttributes`）：值里的 URL 若含逗号需按 OTel 规范
  做百分号编码，本仓库不额外解码。
- `OTEL_METRICS_EXPORTER` — OTel SDK 的标准变量，**Lucent 自己不读**（不在 zod 校验层里），
  由 `src/tracing.ts` 里的 `NodeSDK` 解析。**必须显式填 `none`**：NodeSDK 的默认值不是
  `none` 而是 `otlp`（`sdk-node` 的 `getMetricReadersFromEnv` 在变量为空时直接
  `push('otlp')`），缺了这行就会开始往 `OTEL_EXPORTER_OTLP_ENDPOINT` 推指标。
  Lucent 的应用指标走 prom-client 的 `/metrics` 由 VictoriaMetrics 抓取；同时走 OTLP
  会让同一份业务指标出现在两个注册表，口径不一致时查询结果跳变。端点现在已是标准
  基地址，路径不再构成障碍 —— 保持 `none` 的理由是**指标口径**，不是路径。
  要打开的前提：先确定业务指标只在一个注册表里产出（二选一）。
- `OTEL_TRACES_SAMPLER` — trace 采样器，取 OTel 规范的标准取值：`always_on` /
  `always_off` / `traceidratio` / `parentbased_always_on` / `parentbased_always_off` /
  `parentbased_traceidratio`。`src/tracing.ts` **不传** `sampler`，NodeSDK 因此走
  `createSamplerFromEnv()` 读这两个变量（**已实测生效**，见 `src/tracing.spec.ts`）——
  所以**改采样率只需重启，不必改代码或重建镜像**。它同时是 **Prisma query span 的体积
  过滤手段**：Prisma 插桩默认每个 query 一个 span，默认开启后写入量放大，靠采样率收敛。
  ⚠️ 取值非法时 OTel 只打一行 `diag.error` 然后**回落默认 `always_on`**，不抛错也不阻止启动：
  配错会静默变成全量采集，改动后务必核对拼写。
- `OTEL_TRACES_SAMPLER_ARG` — 采样率，取值 0–1，仅当 sampler 为 `traceidratio` /
  `parentbased_traceidratio` 时生效。生产用 `0.1`（10%）：span 是排查用的短期素材，
  全量采集既涨存储也涨跨机带宽。环境变量天然是字符串，校验层用 `z.coerce.number()`
  而非 `z.number()`（后者会永远校验失败）。
  实测发到 `/opentelemetry/v1/traces` 返回 400 —— 写错路径的表现是"一个 span 都
  没有"而非报错。Grafana 侧用内置 `jaeger` 数据源读它
  （`http://victoriatraces:10428/select/jaeger`，同机走容器网络）。
- `LANGFUSE_ENABLED` — 是否把 **LLM 调用**上报到 Langfuse。**默认 `false`**（与
  `OTEL_ENABLED` 的默认开启相反）：没有 Cloud 凭据时开启只会让每个 span 走一遍注定
  失败的导出。只有本项为 `true` **且** `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`
  都非空时才真正生效。
  Langfuse 是**与上面的 OTLP 链路并行的第二个 trace 出口**，不是替代品：
  `src/tracing.ts` 同时注册 `BatchSpanProcessor`（→ Jaeger/VictoriaTraces）和
  `LangfuseSpanProcessor`，两者各自过滤、互不影响。实现细节上必须两个都注册为
  `spanProcessors` 条目 —— `NodeSDK` 对 `traceExporter` 与 `spanProcessors` 是
  if/else 关系（`build/src/sdk.js`），混用会让后者静默吞掉前者。
  ⚠️ **Langfuse 不受 `OTEL_TRACES_SAMPLER` 控制**：它自带 exporter 全量上报，
  接上后 Langfuse 是全量、VictoriaTraces 仍按采样率走，两者的存储/带宽要分开算。
  承载内容见 `src/common/llm/tracing/langfuse-callback.ts`：assistant 的 LangGraph
  调用（`runConversation` / `resumeConversation`）与 `BaseLlmGeneratorService` 的
  结构化生成/流式生成都会带上 prompt 原文、tool 入参与结果、token 用量。
- `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` — Langfuse 项目 API 密钥对
  （`pk-lf-…` / `sk-lf-…`）。**secret key 是凭据，不得提交**，只写进本地 `.env`。
- `LANGFUSE_BASE_URL` — Langfuse 服务地址。Cloud 按区域选：
  `https://cloud.langfuse.com`（EU，默认）/ `https://us.cloud.langfuse.com`（US）/
  `https://jp.cloud.langfuse.com`（JP）。留空时 SDK 自己回落 EU。
- `VICTORIALOGS_URL` — VictoriaLogs HTTP ingest endpoint. When set in production,
  the logger batches entries as newline-delimited JSON and POSTs them directly
  to this URL (no Vector sidecar needed).
  **默认回落到** `http://victorialogs:9428/insert/jsonline`（写在 `compose.yaml` 的
  app 服务里，供单机全栈部署使用）。监控栈在另一台机器时容器名在本机解析不了，
  必须在 `.env` 里覆盖成 `http://<监控机地址>:9428/insert/jsonline`，并在监控机
  安全组放行本机的出口 IP。
  Unset = only Console (stdout) transport is used. See ADR-0016 for the log backend strategy.
  ⚠️ 改成由 otel-collector 采集日志时必须**同时**清空这一项，否则同一份日志会被
  投递两次（pino 直推一次 + collector 采集一次）。

### otel-collector 的出口变量（不是 app 的变量）

下面几项由 `compose/main/otel-collector.yaml` 消费，app 进程本身**不读**。它们是
「后端地址只出现在 Collector 侧」这条规则的落点：换后端改这里，不动上面的
`OTEL_*`、不重启 app。换 `OBSERVABILITY_SINK` 后需
`docker compose --profile observability up -d --force-recreate otel-collector`。

- `OBSERVABILITY_SINK` — `openobserve`（默认）/ `signoz` / `grafana`；决定挂载
  `monitoring/otel-collector/exporters/<sink>.yaml`。
- `OTEL_SINK_ENDPOINT` — `signoz` / `grafana` 的 OTLP/HTTP 基址（如
  `http://lgtm:4318`）。
- `OTEL_OPENOBSERVE_ENDPOINT` — OpenObserve 的 OTLP 基地址，**必须带 org 段**，
  形如 `https://<oo-host>/api/<org>`。
  ⚠️ 结尾**不要**带 `/`：带了就是 404，且只有 collector 的 `failed to send` 日志有痕迹。
  ⚠️ 也**不要**自己拼 `/v1/traces`：Collector 会拼，重复拼是静默收不到。
- `OTEL_OPENOBSERVE_AUTH` — OpenObserve 鉴权头，形如 `Basic <base64(email:password)>`。
  **属于凭据**，只写进服务器上的 `.env`，不提交。
- `OTEL_OPENOBSERVE_STREAM` — 日志落哪条流。Default: `lucent`。traces / metrics 由
  OpenObserve 自动建流，只有日志需要显式命名；同 org 下换名字等于换一条流。
- （已移除默认接线）`OTEL_VICTORIA_TRACES_ENDPOINT` — 若仍需 VictoriaTraces，请自备
  exporter 片段；UI 栈继续用 `compose.monitoring.yaml`。历史说明：
  填这里 + 在 `config.yaml` 取消 `otlphttp/victoria_traces` 的注释 + 把它加进
  `pipelines.traces.exporters`，然后 SIGHUP。
  ⚠️ 不能只填值而不接线，也不能接线而留空：`otlphttp` exporter 即使不被任何
  pipeline 引用，只要被加载就会校验端点，空串直接让 collector 起不来。
- `LUCENT_PUBLIC_HOST` — **不是 app 的变量**，不经过 zod 校验层：它只由
  `compose.monitoring.yaml`（监控机）消费，作为 VictoriaMetrics 抓取目标的
  主机名（`vmscraper.yml` 里经 `%{LUCENT_PUBLIC_HOST}` 展开成
  `http://<值>:3000/metrics` 与 `:9100/metrics`）。填主站的**公网**地址，
  不带协议与端口。该文件用 `:?` 校验它，未设置时 compose 拒绝启动。
  单机全栈部署时填本机容器网络可达的地址即可。

Alerting (监控机专属，不经过 zod 校验层):

```text
ALERT_EMAIL_TO
GF_SMTP_ENABLED
MAIL_HOST
MAIL_PORT
MAIL_USER
MAIL_PASS
MAIL_FROM
```

Grafana 统一告警的规则、联系点与通知策略都在
`monitoring/grafana/provisioning/alerting/`（可入库、不含机密），这里只有发信通道。

- `ALERT_EMAIL_TO` — 告警收件地址。`contact-points.yml` 里写
  `addresses: $ALERT_EMAIL_TO`，由 Grafana 12 的 provisioning 环境变量插值展开。
  在这几个变量里它是**唯一刻意写死的真实邮箱**——因为它是收件人而非凭据。
- `GF_SMTP_ENABLED` — 必须显式为 `true`（模板与 compose 都默认 `true`）。
  ⚠️ Grafana 该键**默认 false**，此时通知被**静默丢弃**：告警照常触发、状态页照常
  变红，但一封邮件都不发。compose 因此用 `${GF_SMTP_ENABLED:-true}` 兜底。
- `MAIL_HOST` / `MAIL_PORT` / `MAIL_USER` / `MAIL_PASS` / `MAIL_FROM` — 与主站业务
  邮件同源（`compose.monitoring.yaml` 把它们映射成 `GF_SMTP_HOST` / `GF_SMTP_PORT`
  等）。QQ 邮箱用 `smtp.qq.com` + `587` 配 `STARTTLS`（不是 465 隐式 TLS），故
  compose 设 `GF_SMTP_STARTTLS_POLICY: Opportunistic`。
  ⚠️ 监控机不发业务邮件，但它**仍需要这几项**：compose 解析阶段就要有值，
  且 `GF_SMTP_USER` 通常必须与 `GF_SMTP_FROM_ADDRESS` 同域，否则被 SMTP 服务器拒发。
  两侧值由 `deploy-secrets/build_envs.py` 的跨机守卫校验一致——只改一侧的表现是
  「告警触发但邮件静默不发」。

Security:

```text
TESTING_SHARED_SECRET
TRUST_PROXY
```

- `TESTING_SHARED_SECRET` — shared secret required by `TestingSharedSecretGuard`.
  The `/api/v1/testing/*` endpoints are protected by both `JwtAuthGuard` and
  `TestingSharedSecretGuard`; the client must send the shared secret via the
  `x-testing-shared-secret` header. Only registered when `NODE_ENV=test`.
- `TRUST_PROXY` — when set to `true`, Fastify trusts `X-Forwarded-*` headers
  from a reverse proxy. There is no reverse proxy in the current topology (the app
  is published directly), so it is only needed if one is introduced later; keep it
  set for correct client IP extraction and protocol detection behind a proxy
  (rate limiting buckets per client).

Client-facing configuration (optional):

```text
SUPPORT_EMAIL
MIN_CLIENT_VERSION
```

- `SUPPORT_EMAIL` — support contact email shown on the app's About page and
  used for the "Help & Support" mailto link. When unset, the About page falls
  back to a hardcoded support URL.
- `MIN_CLIENT_VERSION` — minimum required client version for version-gating.
  When set, clients below this version may be prompted to update.

Build / export flags (internal):

```text
OPENAPI_EXPORT_SKIP_DB_CONNECT
OPENAPI_EXPORT_SKIP_REDIS
```

- `OPENAPI_EXPORT_SKIP_DB_CONNECT` — set to `true` by `scripts/contract/export-openapi.ts`
  during the OpenAPI export process so the Prisma/Postgres connection is skipped (only the
  static schema + zod types are needed). Runtime consumer: `src/prisma/prisma.service.ts`
  (`$connect` skipped when `true`).
- `OPENAPI_EXPORT_SKIP_REDIS` — set to `true` by the same export script so Redis-backed
  throttle storage, cache, and BullMQ connections are skipped during contract generation.
  Runtime consumers: `throttler.config.ts`, `cache.config.ts`, `queue.factory.ts`,
  `redis.service.ts`. Both variables are `z.enum(['true', 'false']).optional()` in the
  env validation schema (they may be absent at runtime outside the export process).
  Typed as `EnvKey.OPENAPI_EXPORT_SKIP_DB_CONNECT` / `EnvKey.OPENAPI_EXPORT_SKIP_REDIS`.

### RabbitMQ — 跨服务领域事件（可选）

与 BullMQ 是**两条通道**，不是替代关系：BullMQ 走 Redis 承担「命令/任务」（恰好
一个执行者，需要重试与并发控制）；RabbitMQ 承担「事实/事件」的跨服务扇出
（0..N 个订阅者，可回放）。

```text
RABBITMQ_URL
RABBITMQ_EXCHANGE
RABBITMQ_CONFIRM_TIMEOUT_SECONDS
```

- `RABBITMQ_URL` — `amqp://` 或 `amqps://`。**留空 = 关闭通道**，进程内事件投递与
  BullMQ 链路完全不受影响；本地开发、单测、e2e 都没有 broker。与其他可选 URL 一样，
  要留空必须**整行删掉**，写成 `RABBITMQ_URL=` 会因格式校验失败而拒绝启动。
- `RABBITMQ_EXCHANGE` — durable **topic** exchange 名，默认 `lucent.events`。
  routing key 与事件名逐字相同（`<domain>.<action>`），消费者用通配绑定，
  如 `daily-record.*`。
- `RABBITMQ_CONFIRM_TIMEOUT_SECONDS` — 等待 broker confirm 的秒数，默认 10。
  超时即判发布失败。没有它，一个接受 TCP 但停止确认的 broker 会永久挂住 outbox poller。

配置了 URL 但连不上属于 `dependency` 故障，会抛出并让 outbox 重试，**不会**降级成
「未配置」——否则一次 broker 故障会让事件被静默跳过。

### rnacos — 运行时配置中心（可选）

环境变量仍是**唯一基线**：进程启动时先由 env 构建一份运行时快照，rnacos 只是叠在
它之上的可选层。缺键、空值、校验失败、中心不可达都回落到基线，配置中心因此**不是
启动依赖**（`RNACOS_ENABLED=false` 时零网络调用、不加载原生模块）。

```text
RNACOS_ENABLED
RNACOS_SERVER_ADDR
RNACOS_NAMESPACE
RNACOS_GROUP
RNACOS_DATA_ID
RNACOS_USERNAME
RNACOS_PASSWORD
RNACOS_REQUEST_TIMEOUT_MS
```

- `RNACOS_ENABLED` — 默认 `false`。只有显式 `true` 才构造客户端。
- `RNACOS_SERVER_ADDR` — `host:port`，**必须写 HTTP 端口（8848）**：SDK 先从它登录
  再自行连 gRPC（`+1000`，即 9848）；写 gRPC 或控制台端口都会构造失败。
- `RNACOS_NAMESPACE` / `RNACOS_GROUP` / `RNACOS_DATA_ID` — 默认
  `lucent-dev` 系 / `LUCENT_RUNTIME` / `lucent-runtime-tuning.txt`。namespace 需要
  在 rnacos 侧先建好，否则读到的只是「配置不存在」。
- `RNACOS_USERNAME` / `RNACOS_PASSWORD` — 与应用同源的控制台凭据。**只进适配器构造
  参数，不进快照、不进日志**（错误消息与日志里的口令、token 会被替换成 `***`）。
- `RNACOS_REQUEST_TIMEOUT_MS` — 100–60000，默认 `5000`。绑定层没有超时参数，这里用
  `Promise.race` 只约束首次 `getConfig` 与订阅注册（不取消底层调用），避免中心无响应
  时拖住启动。

**冷启动与在线状态**：启动时先做一次 TCP 探活。可达时客户端**不读**磁盘缓存，避免把
上次的旧文档当成远端值应用；只有探活失败才启用 `configLoadCacheAtStart` 并把快照标成
`local-cache`。订阅建立后每 30 秒复探一次：断开时打一条告警（进程继续用最后快照），
恢复时打一条提示。

**文档格式与可覆盖范围**：发布的文档是 `.env` 子集（键名沿用环境变量名），模板与逐键
说明见 `docs/reference/runtime-config.example.txt`。可被远程覆盖的键按家族分组：AI 与
提示词、检索与助手预算、队列与餐食清扫、缓存、认证/存储/应用元信息、运维（日志、慢阈值、
指标、限流）；完整键集以模板为准，`docs:verify` 校验它与 schema 的字段集合完全一致。
只有白名单内的非密钥热键可被覆盖，白名单外的键（密钥、连接串、provider 装配开关）会让
**整份文档被拒绝**，进程继续用上一份快照。加载、校验、快照替换与回退的完整语义见
`docs/explanation/runtime-config-lifecycle.md`。回退靠发布新版本或删字段（删字段即回落 env 基线），**不要用「删除配置」**：
rnacos 删除后不再推送该 dataId，需重启中心才恢复。

**密钥与连接串一律不进配置中心**——它们只由 `.env` 负责，配置中心不承担密钥托管职责。
本地起中心见 `compose.dev.yaml` 的 `rnacos` 服务（`pnpm dev:stack rnacos`，profile
`rnacos`，需先 `export RNACOS_CONSOLE_PASSWORD`）；容器部署时 `~/nacos`（客户端磁盘
缓存）与 `~/logs/nacos`（SDK 日志）需挂卷，并设 `NACOS_CLIENT_LOGGER_LEVEL=ERROR`。

**启动耗时标定（本机 v0.8.7 + binding 0.8.0 实测）**：中心在线时构造客户端与首次加载
都在百毫秒级；中心**不可达**时构造是阻塞调用，约 19s（无本地缓存）/ 38s（有缓存）才
返回，随后 `getConfig` 交回磁盘旧值（快照标 `local-cache`）。`RNACOS_REQUEST_TIMEOUT_MS`
只约束 `getConfig` 与订阅注册，**管不到构造**——所以「启用但中心不在线」会让启动明显变慢
（进程照常起来，值仍是 env 基线或缓存旧值，不是启动失败）。
