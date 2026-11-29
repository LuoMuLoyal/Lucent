---
status: active
owner: backend
quadrant: reference
updated: 2026-11-29
---

# Lucent Deployment

> **三台机器,各跑一份仓库内 compose**,用 `docker compose up -d` 直接管理。
> 跨云通信走公网(无 VPC 对等),访问控制由**云安全组的来源 IP 白名单**承担。
> 当前无反向代理、无域名、无 TLS,app 以 HTTP 直接对外提供入口。
>
> 决策见 [ADR-0023](adr/0023-three-server-compose-deployment.md);操作步骤见
> [howto/deploy.md](../howto/deploy.md)。[ADR-0017](adr/0017-coolify-deployment.md)
> 的 Coolify 模型与 staging(宿主 PM2 + 自建 Traefik)已退役。
>
> 🔒 **本文只描述形态,不写真实地址。** 公网 IP、端口暴露矩阵与安全组规则属运维信息,
> 在**服务器侧的 `.env` 与私有运维笔记**中维护,不入库(仓库可能公开)。
> 下文用占位符:`<主站IP>` = Lucent 主站,`<图库IP>` = 图后端机,`<监控IP>` = 监控机。

## 拓扑

```
              客户端
                │  http://<主站IP>:3000
┌───────────────▼──────────────────────────┐
│ 主站(华为云 鲲鹏, aarch64)               │
│   /opt/lucent/compose.yaml               │
│   app                 :3000  公网入口     │  WORKER_MODE=api
│   worker              :3001  仅监控机     │  WORKER_MODE=worker
│   postgres            :5432              │
│   redis               :6379              │
│   lightrag            :9621              │
│   rnacos              :8848/9848/10848   │
│   node-exporter       :9100              │
└───┬───────────────────────────────┬──────┘
    │ 公网(跨云唯一通路)           │
    │ app→semantica                 │ app/worker push 日志/追踪
    │ ◀── 监控机 pull 指标 ─────────┤
┌───▼──────────────────────┐  ┌─────▼────────────────────────────┐
│ 图库机(腾讯云, amd64)     │  │ 监控机(阿里云, amd64)            │
│  /opt/lucent-neo4j/       │  │  /opt/lucent-monitoring/         │
│  compose.graph.yaml       │  │  compose.monitoring.yaml         │
│   neo4j        :7474/7687 │  │   victoriametrics :8428          │
│   semantica    :8099      │  │   grafana         :3001          │
│                           │  │   victorialogs    :9428          │
│                           │  │   victoriatraces  :10428         │
└───────────────────────────┘  └──────────────────────────────────┘
```

> **app 与 worker 是同一镜像的两个角色**（2026-11-29 起）。`WORKER_MODE` 决定
> 进程职责：`api` 只处理 HTTP、不消费队列；`worker` 只消费队列、不监听业务
> HTTP。分开的原因是压测实测：PDF 渲染与 LLM 调用和 HTTP 共享事件循环时，
> 重活洪水会把进程打成不自愈的卡死态（撤除负载后仍需 `kill -9`）。
> 两者**必须一起升级/回滚**（同一个 `${LUCENT_IMAGE}` tag）。
>
> **编排器是独立的第三个容器，但用的是独立镜像**（`LUCENT_ORCHESTRATOR_IMAGE`）。
> 它是 Go 二进制，与 Node 运行时没有共用层，所以既不与 app/worker 共用标签，
> 也不随它们一起升级 —— 可以单独发布、单独回滚。它默认不启动
> （`--profile orchestrator`），不启用时部署与之前完全一致。

> **编排文件的形态**（2026-11-29 起）：每台机器的 `compose*.yaml` 只是一份
> `include:` **清单**，服务定义在同目录的 `compose/<机器>/` 下 ——
> `compose/main/`（11 个文件）、`compose/graph/`（2 个）、`compose/monitoring/`
> （4 个）、`compose/dev/`（11 个）。一条容器一个文件（`redis` 三件套合并为一份，
> 它们是一个拓扑）。
> **拷贝/同步时必须连 `compose/` 目录一起带上**，只拷 manifest 会让
> `docker compose up -d` 在加载阶段失败。机器边界没变：每台仍只读自己那份 manifest
> 与 `.env`，`docker compose up -d` 不带服务名起的就是它应有的全部服务。

> ⚠️ **跨云走公网,不是内网 VPC。** 三家云之间没有 VPC 对等连接,私网网段互不可达。
> 所有跨机地址必须填**对方的公网地址**(如 `SEMANTICA_BASE_URL=http://<图库IP>:8099`),
> 安全组按**对方的公网出口 IP** 做白名单。三家均为 1:1 NAT,出口 IP == 公网 IP。
> 填内网地址的失败形态是**超时**,不是连接拒绝——各服务按自己的回落语义处理。

**流量方向决定安全组往哪边开**:

| 链路                               | 方向            | 安全组开在哪             |
| ---------------------------------- | --------------- | ------------------------ |
| 监控机 → 主站 `3000`/`3001`/`9100` | 监控机主动 pull | 主站侧,放行监控机出口 IP |
| 主站 app → 监控机 `9428`/`10428`   | 应用主动 push   | 监控机侧,放行主站出口 IP |
| 主站 app → 图库机 `8099`           | 应用主动调用    | 图库机侧,放行主站出口 IP |

> `3001` 是 worker 的探针/指标口（`/healthz` + `/metrics`）。它**没有鉴权**，
> 所以和 `9100` 同一条处置：只放行监控机出口 IP，绝不对 `0.0.0.0/0`。不发布它
> 也不是选项 —— `bullmq_jobs_total` 只在消费进程累加，不抓 worker 的话那条指标
> 会变成一条恒 0 的平线，看板与告警会静默失效（`LucentWorkerDown` 同理）。

## 三台机器

| 机器           | 架构    | 工作目录                 | compose                   | 起的服务                                                              |
| -------------- | ------- | ------------------------ | ------------------------- | --------------------------------------------------------------------- |
| 主站(华为云)   | aarch64 | `/opt/lucent`            | `compose.yaml`            | `postgres` `redis` `app` `worker` `lightrag` `rnacos` `node-exporter` |
| 图库机(腾讯云) | amd64   | `/opt/lucent-neo4j`      | `compose.graph.yaml`      | `neo4j` `semantica`                                                   |
| 监控机(阿里云) | amd64   | `/opt/lucent-monitoring` | `compose.monitoring.yaml` | `victoriametrics` `grafana` `victorialogs` `victoriatraces`           |

**一台机器 = 一份 compose,该文件里的服务就是这台机器的全部服务**,所以
`docker compose up -d`(不带服务名)即可。`semantica` 不再需要
`profiles` 门控 —— 分文件后主站的 `up -d` 看不到它。三台机器的 compose
内容均与仓库一致。

`.env` 同样按机器拆模板:`.env.production.example`(主站)、
`.env.graph.example`(图库机)、`.env.monitoring.example`(监控机)。
**拆分前共用一份 compose + 一份 env 模板,图库机为了能启动还必须凑齐主站的
`LUCENT_IMAGE` / `LUCENT_DB_IMAGE` / `POSTGRES_PASSWORD` / `REDIS_PASSWORD`**
(compose 对整个文件插值),而那正是主站的生产口令。现在每台只读自己那份,
口令不必跨机器复制(理由见 ADR-0023 的 2026-10-12 修订)。

**为什么主站放鲲鹏**:4c/7.2 GiB 是唯一能同时扛住 Lucent + PG + Redis + LightRAG 的机器,
且「国产 CPU + 国产 OS(Huawei Cloud EulerOS)上跑核心业务」是大赛鼓励的国产化方向。
**为什么 Neo4j 放图库机**:它是 JVM 应用,固定内存约 852 MiB(heap 512m + pagecache 256m),
把 1.2 GB 级负载挪出主站;同时 x86 可省一次跨架构验证。
**为什么监控栈独立一台**:Grafana 查询 VM 是密集链路(一个仪表盘刷新打出几十个 range query),
VM 与 Grafana 同机会让同一份数据在公网上往返两次并穿过窄带宽;监控与被观测对象分离也保证
主站整台挂掉时历史指标还在。

## 组件与端口

| 机器   | 服务              | 镜像                                        | 端口                  | 说明                                                                                                                                                                                                                                                                |
| ------ | ----------------- | ------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主站   | `app`             | `<registry>/lucent:sha-<sha8>`              | `3000`                | 公网入口;`WORKER_MODE=api`(**不消费队列**);容器健康检查 `/api/v1/health/live`,依赖就绪 `/api/v1/health/ready`;multi-arch(tag 不含架构)                                                                                                                              |
| 主站   | `worker`          | 同 `lucent` 镜像(同一 tag)                  | `3001`                | `WORKER_MODE=worker`(**只消费队列,不监听业务 HTTP**);`MIGRATE_SKIP=true`(迁移由 app 跑);`/healthz` + `/metrics`;`3001` 只放行监控机出口 IP                                                                                                                          |
| 主站   | `orchestrator`    | `<registry>/lucent-orchestrator:sha-<sha8>` | `3100`                | **可选组件**，`--profile orchestrator` 门控、默认不启动；**独立镜像**（Go 二进制，与 Node 运行时无共用层）；只连 Redis，**不给 `DATABASE_URL`**；只读观察积压，白名单内写队列级并发上限。上线步骤见 [howto/deploy-orchestrator.md](../howto/deploy-orchestrator.md) |
| 主站   | `app`(管理面)     | 同 `lucent` 镜像                            | `3000`(同 app)        | `/admin` 控制台与 `/admin/queues` 队列面板(bull-board)同源;**不新开端口**;管理员 JWT + `AdminUser` 角色鉴权,面板变更写 `audit_logs`                                                                                                                                 |
| 主站   | `postgres`        | `<registry>/lucent-db:sha-<sha8>`           | `5432`                | 卷 `postgres-data`;镜像自带 `vector` + `zhparser`;**`lucent` 与 `lightrag` 两库各需 `CREATE EXTENSION vector`**                                                                                                                                                     |
| 主站   | `redis`           | `redis:8-alpine`                            | `6379`                | requirepass + appendonly;卷 `redis-data`                                                                                                                                                                                                                            |
| 主站   | `lightrag`        | `ghcr.io/hkuds/lightrag:latest`             | `9621`                | 中文散文检索 sidecar;独立 `infra/lightrag/.env`;卷 `lightrag-data`                                                                                                                                                                                                  |
| 主站   | `rnacos`          | `qingpan/rnacos:v0.8.7`(钉版本)             | `8848`/`9848`/`10848` | 运行时配置中心;卷 `rnacos-data`;文档只收非密钥热键;控制台口令必须显式给,端口只放行受信来源                                                                                                                                                                          |
| 主站   | `node-exporter`   | `prom/node-exporter:v1.9.1`                 | `9100`                | 宿主机指标;**只放行监控机出口 IP**                                                                                                                                                                                                                                  |
| 图库机 | `neo4j`           | `neo4j:5.26.31-community`                   | `7474`/`7687`         | 固定 heap 512m + pagecache 256m                                                                                                                                                                                                                                     |
| 图库机 | `semantica`       | `<registry>/lucent-semantica:latest-amd64`  | `8099`                | 英文侧 OAG;bearer 鉴权(`API_TOKEN` / `SEMANTICA_API_KEY`)                                                                                                                                                                                                           |
| 监控机 | `victoriametrics` | `victoria-metrics:v1.151.0`                 | `8428`                | 抓主站 `3000`/`9100`                                                                                                                                                                                                                                                |
| 监控机 | `grafana`         | `grafana:12.1.0`                            | `3001`                | provisioning/dashboards 来自 `monitoring/grafana/`                                                                                                                                                                                                                  |
| 监控机 | `victorialogs`    | `victoria-logs:v1.51.1`                     | `9428`                | 接收应用 JSON 日志（pino）                                                                                                                                                                                                                                          |
| 监控机 | `victoriatraces`  | `victoria-traces:v0.12.0`                   | `10428`               | OTLP trace 入口                                                                                                                                                                                                                                                     |

所有服务 `restart: unless-stopped`,主机重启后自动恢复。

### 暴露面:安全组是访问控制层

**端口发布到 `0.0.0.0` 不等于对全网开放。** 云安全组按来源 IP 白名单收口;把某端口限定到
指定 IP 后,其可达性等同于「只有该 IP 能连」——这与「仅绑回环 + SSH 隧道」是同一档的
访问控制,区别只在审计面与多一层云厂商依赖。**判断暴露面看安全组放行了谁,不看端口是否发布。**

原则(具体规则在私有运维笔记中维护,**不入库**):

- 对外入口只有 app 的 `3000`;
- `9100` **只放行监控机出口 IP**,绝不放行 `0.0.0.0/0`;
- `3001`(worker 探针)**同样只放行监控机出口 IP**,与 `9100` 同一处置;
- 数据与 sidecar 端口(`5432`/`6379`/`9621`/`7687`/`7474`/`8099`)只放行
  运维 IP 与确实需要对端的来源 IP;
- 监控栈端口只放行运维 IP。

> ⚠️ **`9621`(LightRAG)没有任何鉴权**,它的唯一调用方是 app 容器(同 compose 网络,
> 走服务名 `http://lightrag:9621`)。因此 `9621` **不应对任何外部来源放行**,
> 包括监控机。运维需要直连调试时走 SSH 隧道,不要往安全组里加一条"临时放行"。
> 同理 `9100` 无内建鉴权,只允许监控机 `/32`。
>
> 核对方式:从监控机与运维机分别 `nc -z <主站IP> 9621`、`9100` 与 `3001`,预期
> **`9100` 与 `3001` 只在监控机通、`9621` 两处都不通**。`nmap` 全端口扫描的结果应
> 只有 `22`/`3000` 对外可达。

比放行本机 IP 更严的做法是开 SSH 隧道(端口不必对任何 IP 放行):

```bash
ssh -N -L 8428:127.0.0.1:8428 -L 9428:127.0.0.1:9428 \
    -L 3001:127.0.0.1:3001 root@<监控IP>
```

### 无 TLS

`app` 直接以 HTTP 提供入口,**没有反向代理、没有域名、没有证书**。后果:客户端到服务端的
流量未加密,`METRICS_USER`/`METRICS_PASSWORD` 与各 sidecar 的 bearer token 在跨云公网上
明文过线。引入域名 + TLS 终止是独立的后续决策。

### LightRAG sidecar(中文散文检索)

- **配置独立**:`lightrag` 服务的 `env_file` 是 `infra/lightrag/.env`,**不共用**
  app 的 `.env`。那是独立进程,不该读到 `JWT_*` / `DATABASE_URL` / 微信密钥。
  清单见 `infra/lightrag/.env.example`。
- **Lucent 侧只需两项**:`LIGHTRAG_ENABLED=true` 与 `LIGHTRAG_API_KEY`(须与
  sidecar env 的同名项一致,是鉴权握手)。`LIGHTRAG_BASE_URL` 走默认的
  `http://lightrag:9621`(同 compose 网络)。
- **存储**:四件套(PGKVStorage / PGVectorStorage / PGTableGraphStorage /
  PGDocStatusStorage)落在同一 postgres 服务的独立 database `lightrag`,不进
  Prisma 迁移域;卷 `lightrag-data` 存 working dir。容量与连接池需随语料增长评估
  (`MAX_PARALLEL_INSERT=2`)。
- **升级纪律**:sidecar 并发协议在 v1.5.7 起有变更且无版本标记,**升级前必须排空
  pipeline 并停掉所有 writer 再启新版本**;漏一个旧 writer 即损坏数据。
  `stop_grace_period: 60s` 就是为排空留的。改 `.env` 后必须
  `up -d --force-recreate`,**`up -d` 不重建容器**。
- **回滚**:停 `lightrag` 服务并把 app 的 `LIGHTRAG_ENABLED` 置 `false` 即可 ——
  工具会返回"未配置"信封而不是报错,assistant 其余能力不受影响。客户端会经
  `capabilities.disabledReason = 'retrieval_unavailable'` 看到"检索暂不可用"。
- **灌数据**:chunk 表是事实源,用 `pnpm import:lightrag --workspace=leaflet|qa`
  推进 sidecar(幂等,`--reset` 先按 doc id 清空)。按说明书逐份灌入的断点续传
  见 [howto/run-medicine-import.md](../howto/run-medicine-import.md)。
  灌入产出的 doc id 段序是跨进程契约(查询侧靠它反解溯源),**改段序等于切断溯源链**;
  失败的文档用 `POST /documents/reprocess_failed` 重试。
- **workspace 隔离的上游限制**:上游 #2527 确认单实例仅支持单 workspace,实测
  `LIGHTRAG-WORKSPACE` 头不改变实际读写位置。因此同实例上 `leaflet` 与 `qa`
  实际共享一个命名空间,靠 doc id 前缀区分;需要物理隔离时要另起实例。

### 英文侧 OAG 与业务图查询(Neo4j + semantica)

图库机只跑这两个服务。主站的 app 有**两条**访问图库的路径,不是二选一:

- **semantica(`:8099`)**:agent 生成 Cypher 与 `/reason` 规则推理,经 bearer 鉴权;
- **bolt 直连(`:7687`)**:`/medicines/relations/*` 的 9 个多跳业务查询,由 app 用
  `NEO4J_URI` / `NEO4J_USER` / `NEO4J_PASSWORD` 直连读取。选直连是为了自己掌握事务
  超时——semantica 对端的 `statement_timeout`(15s)对多跳查询偏紧。
  这组键全部可选,`NEO4J_URI` 或 `NEO4J_PASSWORD` 为空即「未启用」,9 个端点返回
  `status: notConfigured`,不影响启动与主流程。

`SEMANTICA_ENABLED=false` 时工具返回"未配置"信封,主流程不受影响。跨云时 bolt 端口
按主站出口 IP 收口,与 `8099` 一样属于安全组白名单的第二道闸。

### 运行时配置中心(rnacos)

**环境变量仍是唯一基线**,rnacos 只承载「不重启进程就能改」的非密钥热键(白名单与逐键
说明见 `docs/reference/runtime-config.example.txt`)。密钥、连接串、provider
装配开关一律留在 `.env`。因此**不给 app 加 `depends_on`**:中心不在线时 app 照常启动并
沿用 env 基线(或客户端磁盘缓存里的上一份文档,快照会标 `local-cache`)。

- **端口**:`8848` HTTP(app 的 `RNACOS_SERVER_ADDR` 配这个)、`9848` gRPC(SDK 从 8848
  登录后自行连 `+1000`)、`10848` 控制台。三者都要发布,安全组只放行受信来源 ——
  控制台是能改运行时行为的入口,按运维 IP 收口。
- **首次启用**:控制台建好与 `RNACOS_NAMESPACE` 同名的空间,再发布文档。rnacos 不会
  自动建 namespace,缺了它 app 只会读到「配置不存在」而一直用 env 基线。
- **权限**:开 `RNACOS_ENABLE_OPEN_API_AUTH=true`,控制台口令 = app 的
  `RNACOS_USERNAME` / `RNACOS_PASSWORD`(由 `.env` 的 `RNACOS_CONSOLE_PASSWORD` 提供,
  缺失即拒绝启动)。口令没有加密存储这一层,谁能登录谁就能改线上参数。
- **回退**:发布新版本(改 `RNACOS_REVISION`)或删掉某个键(回落 env 基线)。
  **不要用控制台的「删除配置」当回退手段** —— 删除后该 dataId 不再推送,要重启中心
  才恢复推送。
- **持久化**:`rnacos-data`(服务端数据)与 app 侧的 `nacos-client-cache` /
  `nacos-client-logs` 都要挂卷。前者丢了等于配置没了;后者丢了等于冷启动策略失效、
  排查时无日志可看。
- ⚠️ **卷属主**:app 侧两个卷必须可被 `lucent` 用户(uid 100)写。镜像预建了
  `~/nacos` 与 `~/logs/nacos` 并归 `lucent`,命名卷首次创建时继承该属主;但**存量
  机器上以 root 创建过的卷不会自动修复**,此时 Rust SDK 写日志会 panic 并让容器
  崩溃循环。一次性修法与验证见 [howto/deploy.md](../howto/deploy.md) 的
  「启用 rnacos 前的卷属主修复（存量机器）」。
- **启动耗时**:中心不可达时,SDK 的阻塞构造会让启动多等数十秒(实测 19–38s,
  `RNACOS_REQUEST_TIMEOUT_MS` 管不到构造)。`RNACOS_ENABLED=false` 则完全不走这条路。
- ⚠️ **访问日志含口令**:rnacos 把登录请求整条 URL(含 `password=`)打进 stdout,
  容器日志会带上控制台口令。缓解方向与状态见 [TODO.md](../TODO.md)。

## 配置与密钥

**配置是服务器上的 `.env`**,不入库。每台机器只读**自己那一份**:compose 的
`${VAR}` 插值与 app 的 `env_file` 都来自它。模板按机器分三份:

| 模板                      | 对应 compose                      | 拷到服务器上 |
| ------------------------- | --------------------------------- | ------------ |
| `.env.production.example` | `compose.yaml`(主站)              | `.env`       |
| `.env.graph.example`      | `compose.graph.yaml`(图库机)      | `.env`       |
| `.env.monitoring.example` | `compose.monitoring.yaml`(监控机) | `.env`       |

| 机器   | 配置文件                          | 关键键                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 主站   | `/opt/lucent/.env`                | `LUCENT_IMAGE` `LUCENT_DB_IMAGE` `RNACOS_IMAGE` `POSTGRES_PASSWORD` `REDIS_PASSWORD` `METRICS_USER` `METRICS_PASSWORD` `PUBLIC_BASE_URL` `CORS_ORIGIN` `SEMANTICA_BASE_URL` `VICTORIALOGS_URL` `OTEL_EXPORTER_OTLP_ENDPOINT`;启用配置中心另加 `RNACOS_ENABLED` `RNACOS_SERVER_ADDR` `RNACOS_NAMESPACE` `RNACOS_CONSOLE_PASSWORD`(=`RNACOS_USERNAME`/`RNACOS_PASSWORD`);启用业务图查询另加 `NEO4J_URI` `NEO4J_USER` `NEO4J_PASSWORD` |
| 主站   | `/opt/lucent/infra/lightrag/.env` | `EMBEDDING_*` `EXTRACT_LLM_MODEL` `EMBEDDING_SEND_DIM` `ENTITY_TYPE_PROMPT_FILE`;模板 `infra/lightrag/.env.example`                                                                                                                                                                                                                                                                                                                 |
| 图库机 | `/opt/lucent-neo4j/.env`          | `NEO4J_PASSWORD` `API_TOKEN` `SEMANTICA_IMAGE` `NEO4J_IMAGE`                                                                                                                                                                                                                                                                                                                                                                        |
| 监控机 | `/opt/lucent-monitoring/.env`     | `LUCENT_PUBLIC_HOST` `METRICS_USER` `METRICS_PASSWORD` `GRAFANA_ADMIN_PASSWORD` `ALERT_EMAIL_TO` `MAIL_*` `GF_SMTP_ENABLED`                                                                                                                                                                                                                                                                                                         |

- `DATABASE_URL` / `REDIS_URL` 由 `compose.yaml` 的 `environment` 块用
  `POSTGRES_PASSWORD` / `REDIS_PASSWORD` 拼接,不需手填;两者必须与 `.env` 里的
  口令一致。
- 变量完整语义见 [environment-variables.md](environment-variables.md)。
- `LUCENT_PUBLIC_HOST`(监控机)与主站的 `PUBLIC_BASE_URL` 是同一事实的两处表达,
  **改 IP 时必须同步**。
- **多机 `.env` 仍是漂移源**:新增变量要逐台补,没有集中式配置源。按机器拆模板
  消除的是"抄错/漏抄"这一类漂移,消除不了"同一事实两处表达"这一类 —— 后者由
  跨机地址的物理必要性决定。

## 镜像与发布

- **镜像仓库**:发布者自有 registry,仓库引用由 GitHub secret `REGISTRY_IMAGE`
  注入(**公开仓库代码不写死用户名**)。发布 `lucent`(应用,仓库根 `Dockerfile`)与
  `lucent-db`(PostgreSQL + pgvector + 编译期产出的 zhparser 原生 `.so`)两个镜像。
- **tag**:`lucent` 用 `sha-<git sha 前 8 位>`,如 `<registry>/lucent:sha-1a2b3c4d`;
  `lucent-db` 用 `pg<major>-<YYYYMMDD>-<sha8>`(不可变)+ `pg<major>`(浮动)。
  **tag 不含架构** —— 它指向一个 **multi-arch manifest list**,Docker 按目标平台
  自动选层。所以换机器/换架构**不必改 tag**,只改 sha。
  ⚠️ DB 镜像**不**标 `sha-<sha8>`:其内容与 app 提交无关,同名 tag 在两个 workflow
  里会指向不同 digest,回滚时极易搞混。
- **发布流程**:两个独立 workflow,都是 `workflow_dispatch` 且限 main:
  - `release.yml` → `lucent`(app 每次发布走它);
  - `release-db.yml` → `lucent-db`(**仅 `docker/postgres/**` 有改动时\*\*才发,
    构建输入只在那里,实测 40 个提交里只动过一次)。

  两者**每架构原生构建**(`ubuntu-latest` 出 amd64、`ubuntu-24.04-arm` 出 arm64)
  → 各自按 digest 推送 → merge job 用 `buildx imagetools create` 合成 manifest。
  **不走 QEMU**:arm64 runner 对公开仓库免费,原生构建既快又避免模拟环境的工具链
  差异(本项目实测 QEMU 下 `prisma` 会 panic)。
  模型细节见 [.github/workflows/README.md](../../.github/workflows/README.md)。

- **换版本**:改服务器 `.env` 里的 `LUCENT_IMAGE` / `LUCENT_DB_IMAGE`,然后
  `docker compose pull <service> && docker compose up -d --force-recreate <service>`。
- **回滚 = 把镜像引用改回旧 tag 再 `up -d`**,天然可回退。schema 不回退,
  破坏性迁移继续遵守 expand-contract。
- **镜像来源两条路径**:CI(`release.yml`)构建推送后拉取(常规);
  或服务器就地 `docker compose build app`(镜像仓库不可用时的替代,只适用 amd64
  或本机原生架构)。离线场景(无外网)的完整搬运流程属运维手册内容,不入库。

## 数据库迁移

`entrypoint.sh` 在容器启动时自动执行 `prisma migrate deploy`,**失败则容器不启动**,
不会带坏 schema 上线。验证:`curl http://<主站IP>:3000/api/v1/health/deep`。

**迁移的唯一执行者是 `app`。** `worker` 通过 `MIGRATE_SKIP=true` 跳过整个迁移段
(以及 Mem0 的 database 引导),因为两个 service 共用同一份 `.env` 与镜像,若两边
都跑 `prisma migrate deploy`,并发迁移会在 Prisma 的 advisory lock 上互相等待,
慢的一侧超时后容器退出。`MIGRATE_SKIP` 只认精确的 `true`,其余取值(含空)保持
既有行为。

发布窗口:单 slot 停机(容器重建期间约 15–45s;就地构建含构建耗时会更长),
SSE 连接会收到终止事件后关闭,建议低峰发布。

## 监控与日志

- **指标**:主站 `node-exporter`(`9100`)、app `/metrics`(`3000`)与 worker
  `/metrics`(`3001`)由监控机的 VictoriaMetrics 经公网抓取;`LUCENT_PUBLIC_HOST`
  在监控机侧指定主站地址。
  - `job="lucent"`(app,带 Basic Auth)与 `job="lucent-worker"`(worker,**不**带
    Basic Auth)是两个独立 job,分别挂 `service=lucent-api` / `service=lucent-worker`。
  - 拆分后指标口径变了,查询必须按维度聚合:
    - `bullmq_jobs_total` 只在**消费进程**(worker)累加,app 侧恒 0 →
      用 `sum by (queue,status)`(且 `job=~"lucent|lucent-worker"`),只看 app 的旧
      查询会变成一条恒 0 的平线。
    - `bullmq_active_jobs`/`bullmq_waiting_jobs` 的轮询留在 app(队列深度是全局
      事实),worker 侧不 poll。
    - `sse_active_connections` 与 HTTP 指标只在 app。
- **面板**:Grafana `http://<监控IP>:3001`、VMUI `http://<监控IP>:8428`、
  VictoriaLogs UI `http://<监控IP>:9428`。
- **日志**:app 与 worker 都只写 stdout(容器收集)+ VictoriaLogs(`VICTORIALOGS_URL`),
  不写文件系统、不挂日志卷。字段约定见 [logging-conventions.md](logging-conventions.md)。
  两个进程写同一套采集,按容器名区分来源。
- **链路追踪**:OTLP 推到监控机 `10428`,采样率由 `OTEL_TRACES_SAMPLER` /
  `OTEL_TRACES_SAMPLER_ARG` 控制(改环境变量即可,不必重建镜像)。tracing **默认开启**
  (Prisma query 也已插桩),仅 `OTEL_ENABLED=false` 关闭;端点必须写全路径
  `/insert/opentelemetry/v1/traces`。见 ADR-0010 / ADR-0016。
- **告警**:用 **Grafana 统一告警**(不引入 vmalert + Alertmanager)。告警规则、
  联系点与通知策略是 `monitoring/grafana/provisioning/alerting/` 下三个可入库 YAML,
  由 Grafana 在启动时装载;机密(发信账号与收件人)只经 `.env` 注入 `GF_SMTP_*` /
  `ALERT_EMAIL_TO`,不落 provisioning 文件。**选型理由**:监控机只有 1.6 GiB,
  四个监控服务的 memory limit 合计已 1792 MB —— Grafana 本来就在跑,用它做告警评估
  与通知**不新增任何容器**;Alertmanager 还要多一个进程,且其 `alertmanager.yml`
  不支持环境变量插值。
  ⚠️ `GF_SMTP_ENABLED` 必须显式为 `true`:**默认 false 时 Grafana 静默丢弃邮件通知**
  —— 告警照常触发、状态页照常变红,但一封都不发。这是最难查的一类失败。

## 服务器前置要求

- **三台共同**:Docker 20.10+ 与 `docker compose` 插件(需支持 `include:` 与
  `project_directory`,v2.20+);云安全组按上文原则放行;
  无需 Node/pnpm/PM2(应用在容器里跑,不需要宿主运行时)。
  **每台都要带 `compose/<机器>/` 目录** —— manifest 只是清单,服务定义在那个目录里。
- **主站**:工作目录下有 `compose.yaml`、`compose/main/`(11 个文件)、`.env`、
  `infra/lightrag/.env`。
- **图库机**:工作目录下有 `compose.graph.yaml`、`compose/graph/` 与 `.env`;
  Neo4j 固定内存约 852 MiB,注意主机余量。
- **监控机**:工作目录下有 `compose.monitoring.yaml`、`compose/monitoring/`、`.env`
  与 `monitoring/`(provisioning 与 dashboards)。首次接入步骤见
  [howto/deploy.md](../howto/deploy.md)。
