---
status: active
owner: backend
---

# orchestrator（Go）

## 模块意图

BullMQ 队列的**调度层**（Go）。它不实现 PDF/LLM 业务逻辑，也不读写业务表：
业务执行始终在 `apps/monolith` 的 Node worker 里。编排器只决定「谁来跑、跑多快、
失败了怎么办」。

当前阶段是 **4.1「只读旁路」**：只读队列计数并暴露 Prometheus 指标，**不 Add、
不取 job、不建 Worker、不写任何队列状态**。接管（4.2 起）会新增 dispatch 相关
的端口与用例，而不是改动现有代码。

## 分层（DDD 四层，与 `apps/monolith/src/modules/*` 同构）

```
cmd/orchestrator/        唯一装配点（对应 Node 的 xxx.module.ts）
internal/domain/         聚合与值对象。零第三方依赖。
internal/application/    用例 + 出站 port + 读模型。不碰 Redis/HTTP。
internal/adapters/       入站：gin 路由（运维端点）。不含业务 API。
internal/infrastructure/ 出站实现：redis backend、将来的 dispatch 与 quota。
internal/config/         ORCHESTRATOR_* 解析（基础设施关注点）。
```

依赖只能向内：`adapters → application → domain`；`infrastructure` 实现
`domain`/`application` 的 port，只能由 `cmd` 注入。

**四条硬约束**：

1. `domain/` 不 import 任何第三方包。时间从 `application/ports.Clock` 注入，
   不调 `time.Now()`。
2. `application/` 不 import `redisbackend`、不碰 `net/http`。
3. 只 import `bullmq-go/redisbackend`，**绝不 import `postgresbackend`** ——
   后者会把 `pgx/v5` 链进二进制，而编排器只连 Redis。
4. 只读阶段的 `QueueLoadReader` **只有读方法**。一旦给它加写方法，4.1 的
   「无副作用」就失去代码层面的保障。

## 入站/出站适配器

- 入站只有运维端点（`gin`）：`GET /healthz`、`GET /metrics`。**没有业务 API**
  —— 编排器的业务入口是队列，不是 HTTP。
- 出站目前只有 Redis 只读 reader：`bullmq-go` 的 `Queue.JobCounts`，并以
  `SkipMetasUpdate: true` 建 Queue，阻止读取动作把元数据写回 Redis。

## 配置

全部经环境变量，前缀 `ORCHESTRATOR_`，见 `internal/config/config.go` 的常量。
**`ORCHESTRATOR_ENABLED` 默认为 false**：4.1 是新增进程，未显式启用时不启动。

| 键                                                  | 默认           | 说明                                       |
| --------------------------------------------------- | -------------- | ------------------------------------------ |
| `ORCHESTRATOR_ENABLED`                              | `false`        | 启用必须显式写 `true`                      |
| `ORCHESTRATOR_REDIS_ADDR`                           | —              | `host:port`，启用时必填                    |
| `ORCHESTRATOR_REDIS_USERNAME` / `_PASSWORD` / `_DB` | — / — / `0`    | ACL 与库号                                 |
| `ORCHESTRATOR_REDIS_PREFIX`                         | `bull`         | **必须与 Node 侧一致**，否则读到同名空队列 |
| `ORCHESTRATOR_QUEUES`                               | 4 条候选       | 逗号分隔，与 `queue-names.ts` 对齐         |
| `ORCHESTRATOR_SAMPLE_INTERVAL_MS`                   | `30000`        | 下限 1 秒                                  |
| `ORCHESTRATOR_LISTEN_ADDR`                          | `0.0.0.0:3100` | 运维端点                                   |

## 指标

`orchestrator_queue_{waiting,active,delayed,failed}_jobs{queue}`、
`orchestrator_queue_load_failures{queue}`、`orchestrator_last_sample_timestamp_seconds`。

**必须与 Node 侧的 `job="lucent-worker"` 用不同标签区分**：接管期两边会同时上报
同一队列，混在一起看板无法解释。读失败的队列以 `load_failures=1` 出现，而不是
从序列里消失。

## 构建与测试

在仓库根执行（Go workspace 成员，无 `package.json`）：

```bash
pnpm --filter orchestrator build   # go build -> bin/
pnpm --filter orchestrator test    # go test ./...
pnpm --filter orchestrator lint    # go vet ./...
```

`bin/` 是构建产物，已 gitignore。
