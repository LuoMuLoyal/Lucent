---
title: 终端用户自托管
---

# 终端用户自托管

> 状态：**待实施**。2026-12-13 起草。2026-12-23 更新第五节：CLI 改判为 Rust + ratatui，
> 选定 Codewhale 为主底座（整仓 vendor）并列出终端客户端命令面；Grok Build 仅作渲染参考。
> 同日落地 Rust 工具链基线（根 Cargo 工作区 + `apps/cli` + Turborepo 集成）。
>
> **2026-12-13 修订**：仓库里此前没有独立的自托管执行计划。同日已落地的是能力目录
> `apps/monolith/src/config/capabilities/catalog.ts`、主站 Compose profile，以及
> `GET /api/v1/admin/dependencies` 的 `capabilities`（迁移日志
> `docs/logs/migration-log/2026-12-13.md`）。本文件把终端用户安装器接到这份目录上，
> 不改那些已经合并的行为。
>
> 目标：让终端用户在一台 Linux 上，从「有 Docker 和域名」走到「Luminous 连上自己的服务器」。
> 实施完毕后本文件删除（AGENTS.md：计划执行完即删）。届时仍成立的部署决策写入 ADR，
> 操作步骤写入 `docs/howto/deploy.md` 与 `docs/reference/deployment.md`。

## 发行物边界

自托管发行物是 **monolith + Docker Compose**。用户拿到的是一份 compose、一份 `.env`、
一个 `COMPOSE_PROFILES`，以及（安装器完成后的）`lucent` 静态二进制。

微服务拆分是另一条执行线（本仓 `plans/2026-10-18-nestjs-microservices-monorepo.md`，
以及独立分支 `docs/microservices-plan-2026-12-revision`）。自托管不把拆分当前置，
也不改那条分支。单机 lite 在单体进程（`WORKER_MODE=full`）上就能跑。

配置事实源仍是环境变量（[ADR-0018](../docs/reference/adr/0018-config-env-only.md)）。
安装器写 `.env`，不恢复已退役的 YAML 层。

现行部署决策仍是 [ADR-0023](../docs/reference/adr/0023-three-server-compose-deployment.md)
的三机模型：无反代、无域名、无 TLS。本计划未实施前，`docs/reference/deployment.md` 与
`docs/howto/deploy.md` 继续描述那条路径。单机 lite 成为推荐入口时，再改 ADR 与这两份文档
（实施顺序第 8 步）。

## 一、端到端目标

低门槛，一条路径走完：

1. 准备一台装有 Docker 的 Linux，以及一个域名（纯内网可先用 IP；自动 HTTPS 依赖后面的反代 profile）。
2. 运行安装器。三条入口见第三节，产物相同。
3. 选择能力：预设（lite / standard / full）或逐项选择。
4. 空着的密钥由安装器生成；已经写过的密钥保持原值。
5. 创建管理员。
6. `docker compose up -d`（安装器可以代跑，也可以只把命令印出来）。
7. 需要图谱或知识检索时，再导入数据（[howto/run-medicine-import.md](../docs/howto/run-medicine-import.md)）。
8. 在 Luminous 客户端填入这台服务器的地址并使用。第 8 步在客户端侧是否已支持，见第七节的未决项。

## 二、现状

已经有的，安装器应当复用：

| 事实                                                                                       | 位置                                                                                        |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| 能力目录：`toggle` / `choice`，带 `envKey`、`composeProfile`、`choices`、`defaultDeclared` | `apps/monolith/src/config/capabilities/catalog.ts`                                          |
| 管理 API 把目录解析进 `capabilities`                                                       | `GET /api/v1/admin/dependencies`（`apps/monolith/src/modules/admin/README.md`）             |
| 控制台 Dependencies 页读上述接口                                                           | `admin/src/features/dependencies`（侧栏标题仍是 Dependencies）                              |
| 主站默认只起 core：`postgres` / `redis` / `app`                                            | `compose.yaml` 文件头                                                                       |
| 主站可选 profile                                                                           | `rustfs` `lightrag` `mem0` `rnacos` `mq` `observability` `worker` `orchestrator` `sentinel` |
| 跨字段校验在 zod                                                                           | `apps/monolith/src/config/env/environment.validation.ts` 的 `superRefine`                   |
| 数据库只有 PostgreSQL                                                                      | `apps/monolith/prisma/schema.prisma` 的 `provider = "postgresql"`                           |
| 库镜像自带 `vector`，并编译 `zhparser`（`pg_trgm` 来自 contrib）                           | `docker/postgres/README.md`                                                                 |
| 环境变量是唯一配置层                                                                       | ADR-0018                                                                                    |

目录里现有槽位（2026-12-13 代码）：

| id              | 形态   | 主键                    | 目录上的 profile                        | 默认  |
| --------------- | ------ | ----------------------- | --------------------------------------- | ----- |
| `storage`       | choice | `STORAGE_PROVIDER`      | `rustfs`（与选项无关，见缺口）          | `s3`  |
| `mail`          | choice | `MAIL_DRIVER`           | —                                       | `log` |
| `ai`            | choice | `AI_PROVIDER`           | —                                       | 空    |
| `lightrag`      | toggle | `LIGHTRAG_ENABLED`      | `lightrag`                              | 关    |
| `semantica`     | toggle | `SEMANTICA_ENABLED`     | `semantica`（主站可 include；BYO 不起） | 关    |
| `hypergraph`    | toggle | `HYPERGRAPH_ENABLED`    | `hypergraph`（同上）                    | 关    |
| `mem0`          | toggle | `MEM0_ENABLED`          | `mem0`                                  | 关    |
| `rnacos`        | toggle | `RNACOS_ENABLED`        | `rnacos`                                | 关    |
| `mcp`           | toggle | `MCP_ENABLED`           | —                                       | 关    |
| `admin_api`     | toggle | `ADMIN_API_ENABLED`     | —                                       | 开    |
| `admin_console` | toggle | `ADMIN_CONSOLE_ENABLED` | —                                       | 开    |
| `jpush`         | toggle | `JPUSH_ENABLED`         | —                                       | 关    |
| `otel`          | toggle | `OTEL_ENABLED`          | `observability`                         | 开    |
| `langfuse`      | toggle | `LANGFUSE_ENABLED`      | —                                       | 关    |
| `metrics`       | toggle | `METRICS_ENABLED`       | —                                       | 开    |

`compose.yaml` 里还有 `mq`、`worker`、`orchestrator`、`sentinel` 四个 profile 没有对应槽位。
一致性检查要能表达「有意不进安装器」的豁免，否则第 1 步的 CI 会对不上。

图组件已带 profile，并被主站 `compose.yaml` include（默认不起）：`neo4j` /
`semantica` / `hypergraph`。图库机用 `.env` 的 `COMPOSE_PROFILES=neo4j,semantica,hypergraph`。
BYO：不起 profile，只配 `SEMANTICA_BASE_URL` / `NEO4J_URI` / `HYPERGRAPH_GRPC_TARGET`。
本体图谱与知识超图谱仍并存、互不替代。Neo4j 内存基线 heap 512m + pagecache 256m。

管理员脚本 `pnpm admin:seed`（`apps/monolith/scripts/admin/seed-admin.ts`）要求邮箱对应的用户
已经 `active` 且邮箱已验证，然后 upsert 管理员角色。它不创建用户。

镜像入口是根目录 `entrypoint.sh`：先 `prisma migrate deploy`，再启动 Nest。没有 `doctor` 子命令。
应用镜像与数据库镜像由 `release.yml` / `release-db.yml` 推到发布者自己的 registry，
`LUCENT_IMAGE` 与 `LUCENT_DB_IMAGE` 在 compose 里是必填插值。

## 三、三个入口，同一份产物

三条路都从第六节的目录生成，写出同一类文件：

- 仓库根 `.env`（Compose 插值与 app `env_file` 共用这一份）
- 其中的 `COMPOSE_PROFILES`（Compose 从项目 `.env` 读取，`docker compose up -d` 不必再手写 `--profile`）
- 该 profile 若有独立 `env_file`，同一生成器一并写出。今天 LightRAG 读 `infra/lightrag/.env`，
  Mem0 读自己的模板；只翻 app 的 `*_ENABLED` 而 sidecar 仍是空模板，服务起不来

### a. 直接改文件（先做，另外两条的底）

整理一份最小模板 `.env.lite.example`：只列 lite 预设下必填的键，并带 `COMPOSE_PROFILES`。
现有 `.env.production.example` 仍是三机主站的完整运维模板，不把它删掉或改成问答稿。

手改之后用 `doctor` 检查（实施顺序第 3 步）。doctor 通过，文件就和 CLI / Web 写出的文件同一标准。

### b. CLI `lucent init`（主推荐路径）

交互问答：

- 预设 **lite / standard / full**，或改为逐项选择
- 图谱开或关，以及开哪些（semantica / hypergraph / LightRAG；前两者并存，不是互斥）
- 对象存储：`local` 或 `s3`（`s3` 带 `rustfs` profile；`local` 不带）
- Postgres：内置服务，或外部实例（必装 `pg_trgm`；`VECTOR_PROVIDER=pgvector` 时再要 `vector`；`zhparser` 可选，见 docker/postgres/README 与 admin `postgresExtensions`）
- 依赖要求 AI 时，询问 provider 与 key（`AI_PROVIDER` 今天的取值是 `openai-compatible` 或空）

然后：生成仍为空的密钥、写文件、检查端口占用与可用内存、可选执行 `docker compose up -d`。

非交互：`lucent init --preset lite --yes`。

幂等：再次运行时，已有密钥保持原值，尤其是加密密钥（`CONNECTOR_ENCRYPTION_KEY`，以及目录标了
`secret` 且已有值的键）。只给空的、标了可自动生成的项补值。已存在的管理员不重复创建。

### c. Web：`lucent init --web`

同一个二进制起一个临时表单，写完与 CLI 相同的文件后进程退出。
默认监听 `0.0.0.0`、系统分配临时端口（`--host` / `--port` 可改；纯本机使用可传 `--host 127.0.0.1`）。
云服务器上从外部访问时，使用打印的端口并在安全组/防火墙放行；表单无鉴权，完成后进程立即退出。
不另做安装器容器，不挂载 `docker.sock`。

### 预设（写入目录的 `presets`，第 1 步编码）

| 预设         | 内容                                                                                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **lite**     | 当前 core：内置 Postgres、Redis、`WORKER_MODE=full` 的 app。`STORAGE_PROVIDER=local`，`MAIL_DRIVER=log`，AI 关，图谱 / LightRAG / Mem0 / rnacos 关。管理 API 与控制台开。密钥生成。 |
| **standard** | lite，加上 `STORAGE_PROVIDER=s3`（profile `rustfs`）、AI provider，以及 `LIGHTRAG_ENABLED`（profile `lightrag`，并写 sidecar env）。有域名时再开反代 profile。                      |
| **full**     | standard，加上用户选中的图组件 profile、Mem0，以及反代与自动 HTTPS。                                                                                                                |

lite 对应当今 `docker compose up -d` 的默认行为，差别是存储默认从目录里的 `s3` 改为 `local`，
这样不选对象存储也能启动。这个默认只出现在 lite 预设与 `.env.lite.example`；
不在本计划里改 catalog 的 `defaultDeclared`（那是代码默认，留给第 1 步一起定）。

直接改文件在第 1 步（模板）和第 3 步（doctor）之后可用。CLI 是第 4 步，Web 是第 6 步。

## 四、运行时：控制台「能力」页

在现有 Dependencies 页上呈现状态与健康，数据仍来自 `GET /api/v1/admin/dependencies` 的
`capabilities` 与 deep health。面向终端用户时这一页称「能力」。

- 基础设施开关（要起停容器、改 profile 的项）：页面展示相对当前 `.env` 的差异，以及建议执行的命令。进程内不重启容器，不挂 Docker socket。
- 界面可写的只有非密钥、且不需要重建容器的运行时项。密钥、连接串、provider 装配留在 `.env`（与 ADR-0018、以及 rnacos 只承载非密钥热键的现行边界一致）。
- 同一项若被环境变量与运行时覆盖同时影响，界面标出覆盖关系。优先级在第九节。

## 五、CLI 技术选型与命令面

`lucent` 是单个静态 Rust 二进制（放在 `apps/cli/`，纳入根 Cargo 工作区 `lucent-rust` 与
Turborepo `experimentalCargoWorkspaces`），目标机器不需要 Node / Go / Docker 客户端 SDK。
它同时承担三件事：自托管安装器（`init` / `--web`）、平台型命令树（`gh` / 云 CLI 范式）
和终端 Agent 客户端（`agent` / `graph` / `setting` 的 TUI）。

### 选型（2026-12-23 改判）

| 用途               | 采用                                                                                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 命令               | clap（derive）                                                                                                                                                                                                         |
| TUI 底座           | ratatui + crossterm                                                                                                                                                                                                    |
| 对话 / diff / 渲染 | 以 Codewhale snapshot（MIT，vendored 在 `apps/cli/third_party/codewhale`）为主底座：`crates/tui` / `tui-kit` / `vendor/codewhale-ratatui`；Grok Build（Apache-2.0）的 `xai-grok-*` 只作渲染参考 / 局部补齐，不整仓引入 |
| 交互问答           | inquire                                                                                                                                                                                                                |
| Web 表单           | axum + 静态资源嵌入；`lucent init --web [--host 0.0.0.0] [--port N]` 默认监听所有接口，写出后退出                                                                                                                      |
| API 客户端         | progenitor 从 `docs/reference/generated/openapi.json` 生成；不手写模型（`apps/cli/xtask` 过滤 SSE / PDF operation，非 2xx 归一到 ProblemDetailsDto）                                                                   |
| 登录 / 凭据        | oauth2 + keyring，access token 过期自动刷新，401 重试一次                                                                                                                                                              |
| 发布               | cargo-dist：GitHub Releases + 多平台压缩包 + 一行 `install.sh`                                                                                                                                                         |

### 开源 harness 调研（2026-12-23）

**主底座结论**：Codewhale（MIT）整仓 vendor 到 `apps/cli/third_party/codewhale`（upstream
`4f134c53cc0b5feb6ed6c0f2586fe136c7fa4022`，见 `apps/cli/VENDOR.md`），其 crates 已合并进根
Cargo 工作区；Grok Build 不整仓引入，只作渲染/TUI 组件参考来源。没有单个开源 harness 同时覆盖
`init` / `doctor` / `login` / `agent` 与 `record` / `search` / `graph` / `today` / `review`。

- **Codewhale（MIT）**：主底座。已含 `init/setup/doctor/auth/login/config/model/sessions/web/app-server/mcp/plugins`、keyring、ratatui TUI 与 loopback `--web`，Windows 有正式发布；代价是体量大、迭代快，需要把引擎/provider 接到 Lucent 并剥离遥测 / 桌面包。
- **xai-org/grok-build（Apache-2.0）**：渲染参考来源，不做主底座。CLI 有 `login/logout/doctor/setup/models/sessions/mcp/plugin/memory/completions`，但 2026-09-29 后未同步、不接受外部 PR、根 `Cargo.toml` 生成、Windows 为 best-effort；其 `pager-render` / `pager-diff` / `markdown` 只在 Codewhale 渲染不足时定向 vendor（如 mermaid）。
- **OpenAI Codex / OpenInterpreter（Apache-2.0）**：成熟但体量大、OpenAI 耦合重；OpenInterpreter 已有多协议与 harness 切换，可作参考或移植来源，不整仓跟。
- **Goose（Apache-2.0）**：子命令骨架（`configure` / `doctor` / `recipe` / `schedule` / `acp`）与 ACP 分层可参考；新 TUI 是 TypeScript，Rust CLI 非 ratatui 全屏。
- **排除**：OpenCode（Bun/TS）、DeepSeek Harness（TS）、Forge（termimad/rustyline 非全屏）、Ante（主 TUI 未开源）、Maka / thClaws / jcode（桌面 / 多 Agent daemon 形态）。

命令组织参考 `gh`、Cloud Foundry `cf`、Cloudflare `wrangler`、`aliyun` / `tccli`（`configure` / profile /
命令组 / `--output`）；Rust 单二进制结构参考 `BiteFoundry/outlook`（CLI + TUI + axum + MCP + doctor）
与 `volcmen/bb-cli`（gh 风格 + ratatui + cargo-dist）。

### 命令面

| 命令                                                         | 说明                                                                                                                    |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `lucent init`（别名 `--init`）                               | 自托管向导；`--preset lite / standard / full`、`--yes`、`--web`；第三节的交互与幂等规则不变                             |
| `lucent doctor [--json] [--fix]`                             | 检查配置、登录态、keyring、服务端可达性、版本与 runner；`init` 生成 `.env` 后的最终校验仍走服务端镜像的 `doctor`（zod） |
| `lucent login` / `logout` / `whoami` / `auth status`         | 浏览器 OAuth / 设备码 / 令牌登录，凭据进 keyring，支持 `LUCENT_TOKEN` 等环境变量与 `--server`                           |
| `lucent setting` / `lucent tui`                              | 设置 TUI；`setting get/set/list` 非交互                                                                                 |
| `lucent agent [--resume] [-p PROMPT] [--json]`               | 进入 Agent TUI 与助手对话（SSE、提案确认、模型选择）；`-p` 非交互                                                       |
| `lucent record ...`                                          | 健康记录 CRUD                                                                                                           |
| `lucent search <query>`                                      | 知识 / 药品搜索，`--source`、`--limit`、`--json`                                                                        |
| `lucent graph <query>` / `graph --tui`                       | 知识图谱查询与 TUI 展示                                                                                                 |
| `lucent today [--date]`                                      | 今日建议 / 分析渲染                                                                                                     |
| `lucent review [--week / --month]`                           | 回顾数据获取与渲染                                                                                                      |
| `lucent runner pair / init / run / status / invoke / logout` | 管理 `apps/runner` 的 `lucent-runner`；配对码与设备令牌仍由 runner 网关签发                                             |
| `lucent completion <shell>` / `update` / `version`           | 补全、自更新、版本                                                                                                      |

全局约定：`--server`、`--profile`、`--json` / `--output table / json / yaml`、`--yes` / `--no-input`、
`--verbose`、`--config`；TTY 才进入 TUI，非 TTY 自动走非交互输出；`--json` 错误输出结构化对象并返回非零退出码。
每个域一个 `commands/<domain>` 模块（clap `Args` + `run(ctx)`）；`ctx` 持有配置、keyring、生成的 API 客户端、
输出渲染器与 `Prompter` seam（可单测替换），TUI 与领域逻辑分离。

## 六、单一事实源

扩展 `catalog.ts`。每个槽位在现有字段之外增加：

```ts
fields: Array<{
  envKey: string;
  required: boolean;
  secret: boolean;
  autoGenerate: boolean;
}>;
/** choice 槽位按取值决定 profile；local 不带 rustfs，s3 带 rustfs。 */
profilesByChoice?: Record<string, string[]>;
requires?: string[];
conflicts?: string[];
resourceHint?: { memory?: string; ports?: number[] };
group: string;
```

目录级 `presets`：`lite` / `standard` / `full` 各列出槽位取值。

`semantica` 与 `hypergraph` 不写入 `conflicts`（图库 compose 标明二者并存）。
第一条 `requires`：LightRAG 依赖 AI provider。sidecar 自己的模型键在 `infra/lightrag/.env`，
与 app 的 `AI_*` 是两套变量；`requires` 表达依赖，生成器仍要写 sidecar 那份文件。

生成脚本把目录，以及 env zod schema 的 `z.toJSONSchema()`，写到一份提交进库的 `capabilities.json`。
CI 检查这份 JSON 与代码、compose profile 名、`.env` 模板键一致。profile 有意不进安装器时在目录或豁免列表里写明。

Rust CLI 在构建时嵌入该 JSON（生成器写一份进 `apps/cli`，或由构建脚本从仓库根生成物复制；CI 仍只认同一内容）。
JSON 负责问答、必填项和 profile 推导。

最终校验不在 Rust 里重做。写完 `.env` 之后执行：

```bash
docker run --rm --env-file .env <lucent image> doctor
```

`doctor` 走现有 zod（含 `superRefine` 的跨字段规则），打印问题后退出，不跑迁移、不监听端口。
实现上给 `entrypoint.sh` 一个在 `prisma migrate deploy` 之前返回的分支。
复杂规则只维护在 `environment.validation.ts`。

## 七、已知缺口

1. **关系库仍是 PostgreSQL（Prisma）。** 安装器只提供「内置 Postgres」与「外部 Postgres」。外部实例必装 `pg_trgm`；默认 `VECTOR_PROVIDER=pgvector` 时还需 `vector`；`zhparser` 可选（无则 soft-degrade）。段落向量可改挂 `milvus` / `qdrant` / `chroma` / `none`，与关系库解耦。不提供 MySQL / SQLite（另立大项）。今天 `postgres` 服务在 core 里、没有 profile；选外部时必须能不启动内置库（给该服务加 profile，lite 预设默认包含它）。

2. **图组件主站 profile（已落地 2026-12-16）。** 仍待：安装器把 profile 与 BYO URL 写进问答；内存提示带上 Neo4j 基线。
3. **目录「按取值选 profile」与依赖（部分已落地）。** 2026-12-16 起 `catalog.ts` 已有
   `profilesByChoice` / `requires` / `conflicts` / `backendOwnership`；`storage` 仅
   `s3→rustfs`；`PUSH_PROVIDER` / `OTEL_EXPORTER_MODE` / LightRAG sidecar 后端菜单已声明；
   邮件已抽 `MailTransportPort`（`log` / `smtp`）。`capabilities.json` 已含目录、
   compose 对账、`envJsonSchema`、`modelProtocols`、`presets`（lite/standard/full）；
   `.env.lite.example` 已落地。仍缺： 安装器消费、zod schema 与 `.env` 模板键对账扩展。
   ~~运营角色多协议接线~~（`AI_PROVIDER` 接受 `MODEL_PROTOCOLS` + `openai-compatible` 别名；
   运营绑定走 pi-ai）。
   LightRAG 图后端：默认 PG 表；可选 Neo4j / Memgraph（FalkorDB 上游未合入）。
   Semantica：`GRAPH_BACKEND` 官方四后端（neo4j / falkordb / apache-age / amazon-neptune）。
4. **没有首次创建管理员。** 只有 `scripts/admin/seed-admin.ts`，且要求用户事先存在并完成邮箱验证。lite 的 `MAIL_DRIVER=log` 发不出验证信。需要一条空库引导：创建 `active`、视为已验证的账号并授予管理员，不依赖 SMTP。镜像入口今天会迁移，不会创建这个账号。
5. **部署文档是三机、无 TLS。** 主路径改为单机 lite。`REVERSE_PROXY=none|caddy|traefik|nginx` 可选边缘反代（compose profile 同名；Traefik **仅 file provider**，无 docker.sock、不绑 Coolify）。单机公网推荐 Caddy；nginx 挂载证书。接入反代后设 `TRUST_PROXY=true`（无反代时设 true 会让客户端伪造 `X-Forwarded-For`）。
6. **`LUCENT_IMAGE` 指向发布者私有 registry。** 终端用户路径需要公开的多架构镜像。数据库镜像 `LUCENT_DB_IMAGE` 同样是私有 registry 的必填项；semantica、hypergraph 今天也不是公开多架构镜像。第 7 步把这条路径真正依赖的镜像公开，否则 `compose up` 在别人的机器上拉不下来。
7. **图谱与知识检索需要灌数据。** 步骤见 `docs/howto/run-medicine-import.md`。安装器把这一步标成可选后置，不在 `up` 的关键路径上阻塞。
8. **未决：Luminous 能否在运行时填写服务器地址。** 本仓没有 Luminous 客户端。本仓的 `apps/lumine` 用构建期 `VITE_LUCENT_API_BASE`（默认 `http://127.0.0.1:3000`），注释写明与 Luminous 的 `LUCENT_PROD_BASE_URL` 一样由构建注入。运行时由用户填写地址是否已支持，要到 Luminous 仓库确认后再把第 8 步从「未决」改成操作说明。

## 八、实施顺序

1. 扩展 catalog（字段、预设、测试）、导出 `capabilities.json`、CI 与 compose profile / `.env` 模板对账，并生成 `.env.lite.example`。
2. ~~图组件进入主站 compose 的 profile~~（已落地）；内置 Postgres 改为可关闭。
3. `doctor` 命令（镜像入口，复用 zod）。到这里，直接改文件的路径闭合。
4. 在已 vendor 的 Codewhale 底座上改 `lucent`：重命名二进制与品牌、接 Lucent 客户端；`lucent init`（含 `--preset` / `--yes`、密钥幂等、端口与内存检查、可选 `compose up`），同批落 `login` / `doctor` 与 TUI 外壳。
5. 首次创建管理员。
6. `lucent init --web`；补齐终端客户端命令组：`agent`、`record`、`search`、`graph`、`today`、`review`、`setting`、`runner`。
7. 公开多架构镜像；反代 profile 与自动 HTTPS。这一步之前，端到端路径只在能拉到私有镜像的环境里成立，入口仍是 HTTP。
8. 更新 `docs/reference/deployment.md`、`docs/howto/deploy.md` 与环境变量说明：单机 lite 成为主路径，三机保留为放大部署。部署决策有变时另写或修订 ADR。

之后可选：Coolify / Runtipi 的一键模板。模板只包装同一份 compose，不把 Coolify 控制平面重新设为部署模型（[ADR-0017](../docs/reference/adr/0017-coolify-deployment.md) 已退役）。

## 九、风险

| 风险                              | 处置                                                                                                                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env` 与界面各写一份，漂移       | 优先级：基础设施与密钥以 `.env` 为准；界面只改运行时热键。被覆盖的项在「能力」页标出。参照 Immich 配置文件与 Mattermost 的系统控制台：环境给出的值在界面上可见、可辨认，避免两处静默不一致。 |
| 再次运行安装器把密钥重新生成      | 幂等规则写死：已有值不改。`CONNECTOR_ENCRYPTION_KEY` 一变，已存的连接器凭据就解不开。doctor 不负责轮换密钥。                                                                                 |
| 依赖开了一半                      | `requires` 在生成时就拒绝（开 LightRAG 却没有 AI provider 写不出文件）。doctor 用 zod 再挡一层。界面上的基础设施变更只给 diff 和命令，不在容器已起、配置未齐时自动重启。                     |
| doctor 与 catalog / JSON 各说各话 | CI 对账 JSON、profile 与模板。跨字段规则只存在于 zod；Rust CLI 不复制 `superRefine`。doctor 失败时以 zod 的报错为最终结论。                                                                  |

## 十、参考

安装器与 Compose 剖面：

- [Appwrite 安装](https://appwrite.io/docs/advanced/self-hosting/installation)
- [Dify Docker（`COMPOSE_PROFILES`）](https://github.com/langgenius/dify/tree/main/docker)
- [RAGFlow Docker](https://github.com/infiniflow/ragflow/tree/main/docker)
- [Docker Compose profiles](https://docs.docker.com/compose/how-tos/profiles/)
- [Supabase 自托管](https://supabase.com/docs/guides/self-hosting/docker)
- [Twenty 自托管配置](https://docs.twenty.com/developers/self-host/capabilities/setup)
- [Immich 配置文件](https://docs.immich.app/install/config-file)
- [Nextcloud 安装向导](https://docs.nextcloud.com/server/latest/admin_manual/installation/installation_wizard.html)
- [Mastodon 安装](https://docs.joinmastodon.org/admin/install/)
- [Coolify Compose](https://coolify.io/docs/knowledge-base/docker/compose)

实现：

- [zod JSON Schema](https://zod.dev/json-schema)（`z.toJSONSchema()`）
- [clap](https://github.com/clap-rs/clap) · [ratatui](https://ratatui.rs/) · [crossterm](https://github.com/crossterm-rs/crossterm) · [inquire](https://github.com/mikaelmello/inquire)
- [axum](https://github.com/tokio-rs/axum) · [progenitor](https://github.com/oxidecomputer/progenitor) · [oauth2](https://github.com/ramosbugs/oauth2-rs) · [keyring](https://github.com/hwchen/keyring-rs) · [cargo-dist](https://opensource.axo.dev/cargo-dist/)

CLI 形态与 harness 调研：

- [gh](https://github.com/cli/cli) · [Cloud Foundry CLI](https://github.com/cloudfoundry/cli) · [wrangler](https://github.com/cloudflare/workers-sdk) · [aliyun-cli](https://github.com/aliyun/aliyun-cli) · [tccli](https://github.com/TencentCloud/tencentcloud-cli)
- [xai-org/grok-build](https://github.com/xai-org/grok-build)（Apache-2.0，TUI / 渲染 crate）
- [Codewhale](https://github.com/codewhale-hq/Codewhale)（MIT，整仓 fork 候选）
- [OpenAI Codex](https://github.com/openai/codex) · [OpenInterpreter](https://github.com/openinterpreter/openinterpreter) · [Goose](https://github.com/aaif-goose/goose)
- [outlook](https://github.com/BiteFoundry/outlook)（MIT）· [bb-cli](https://github.com/volcmen/bb-cli)（MIT）
