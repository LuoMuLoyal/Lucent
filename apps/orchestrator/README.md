---
status: active
owner: backend
---

# orchestrator（Go）

## 模块意图

BullMQ 队列的**调度层**（Go）。它不实现 PDF/LLM 业务逻辑，也不读写业务表：
业务执行始终在 `apps/monolith` 的 Node worker 里。编排器只决定「谁来跑、跑多快、
失败了怎么办」。

当前形态：在白名单内，把观察到的积压翻译成 BullMQ 的队列级并发上限
（`meta.concurrency`），由 Node worker 自己遵守。**编排器不取任务、不执行任务**
—— 执行路径一行不改。白名单默认空，即退回纯只读观察。

## 分层（DDD 四层，与 `apps/monolith/src/modules/*` 同构）

```
cmd/orchestrator/        唯一装配点（对应 Node 的 xxx.module.ts）
internal/domain/         聚合与值对象。零第三方依赖。
internal/application/    用例 + 出站 port + 读模型。不碰 Redis/HTTP。
internal/adapters/       入站：gin 路由（运维端点）。不含业务 API。
internal/infrastructure/ 出站实现：redis backend、并发配额写入。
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
4. 只读的 `QueueLoadReader` **只有读方法**。一旦给它加写方法，
   「无副作用」就失去代码层面的保障。写侧是**另一个端口**（`QueueQuota`），
   且只有 `SetConcurrency` / `Concurrency` 两个方法。

## 配额调节的机制

**关键事实（2026-11-29 实测）**：BullMQ 把队列级并发上限存在
`bull:<queue>:meta` 的 `concurrency` 字段，而 `moveToActive` 的 Lua 脚本会检查它。
所以 Go 只写这一个值，**Node worker 立刻遵守，业务代码零改动**。

实测证据：

| 场景                                                 | 结果                               |
| ---------------------------------------------------- | ---------------------------------- |
| Go 写 `concurrency=2`，Node worker `concurrency: 10` | 峰值被压到 **2**                   |
| 运行中从 8 收紧到 1                                  | 已有在途任务不中断，新任务不再取用 |
| 队列排空                                             | 经 `idleGrace` 后降到 `min`        |
| 重新积压                                             | 立即提回 `max`                     |

**一个语义反直觉点，代码里守了两道闸**：`bullmq-go` 的
`SetGlobalConcurrency(0)` 表示**移除限制**，而 Node 的
`setGlobalConcurrency(0)` 会把 0 存进 meta、语义是**停止所有 worker**。两者相反。
领域层拒绝 `min < 1`，infrastructure 层在收到 `max < 1` 时显式报错而不是
悄悄退化成「移除限制」—— 一个本意是暂停的调用若导致全速消费，是最危险的静默失败。

**白名单是安全边界**：`ORCHESTRATOR_QUOTA_QUEUES` 默认空，一个队列都没列入时
编排器**不写任何队列状态**（实测确认 `meta.concurrency` 保持为空）。
未列入的队列仍完全由 Node 自己调度。**任何一步都可单独回退，不需要回滚镜像。**

## 两层并发会叠加（灰度时必须知道）

Node 侧存在**两套独立**的并发控制：

| 层                  | 机制                                         | 写入位置           | 影响范围    |
| ------------------- | -------------------------------------------- | ------------------ | ----------- |
| 队列级（编排器）    | `queue.SetGlobalConcurrency`                 | `meta.concurrency` | 所有 worker |
| 进程内（Node 热键） | `QUEUE_*_CONCURRENCY` → `worker.concurrency` | 内存属性           | 单个 worker |

**实测（2026-11-29）：两者共存时实际并发取较小值。** 队列级 6 + worker 级 3 → 实际 3。

由此推出两条运行约束：

1. **编排器只能收紧、不能放宽。** Node 的进程内并发永远是天花板：把配额从 2 调到 8，
   若 worker 仍是 3，一点变化都不会有。
2. **`ORCHESTRATOR_QUOTA_CEILINGS` 用来显式告知天花板**（形如
   `clinic-summary-pdf=3,export=2`）。编排器会把目标值钳到它以下，并**在日志里
   报告被钳**（只在状态变化时报一次，不是每轮重复）：
   `quota target clamped by the Node worker ceiling`。
   不配它也不会出错，但编排器会设一个 Node 达不到的值 —— 症状是「调高了却没提速，
   而且没有任何报错」，那是灰度时最容易走偏的地方。

灰度核对：把队列加入白名单后，核对 `meta.concurrency`（Go 写的）、对应
`QUEUE_*_CONCURRENCY`（Node 天花板）与队列计数三者是否自洽。**只验调度层，
不压业务链路** —— 业务压测的判据不同，混在一起会让失败原因不可分辨。

## 为什么是 Go、为什么选 bullmq-go

调度层用 Go，不是因为它能让单次任务变快 —— **goroutine 提升的是调度吞吐与隔离**
（几千个在途任务下稳定控制节奏、快速失败、按队列分配资源），
**不加速单次 PDF**；那是 Node 侧的 CPU 计算。把它当性能银弹是错的。

队列实现选 `taskforcesh/bullmq-go` 而不是 `mkq`：前者由 BullMQ 官方团队维护，
**复用与 Node 完全相同的 Lua 脚本**，msgpack 编码器显式对齐 Node 的 `Packr`。
后者是第三方兼容实现，宣称有集成测试，但拿不到「官方布局」这层保证。

**互通是实测通过的**，不是读文档推断的：Node 写/Go 读、Go 写/Node 读、
Go 消费 Node 的 job、Node 消费 Go 的 job 四个方向全部成立，10 项边界值保真
（`0` 不当缺失、`false` 不退化、`""` 不转 null、`null` 保持 nil、中文正确）。

选型的风险不在兼容性，而在**版本年轻**（`v0.1.0`）—— 所以先只读观察再逐队列接管。

> 编排器为什么是**独立镜像**而不是与 app/worker 共用：它是 Go 二进制，与
> `node:26-alpine + pnpm + prisma + CJK 字体`没有共用层。共用标签会让升级 Node 侧
> 连带重启调度进程，而它本该独立发布、独立回滚。

## 入站/出站适配器

- 入站只有运维端点（`gin`）：`GET /healthz`、`GET /metrics`。**没有业务 API**
  —— 编排器的业务入口是队列，不是 HTTP。
- 出站目前只有 Redis 只读 reader：`bullmq-go` 的 `Queue.JobCounts`，并以
  `SkipMetasUpdate: true` 建 Queue，阻止读取动作把元数据写回 Redis。

## 配置

全部经环境变量，前缀 `ORCHESTRATOR_`，见 `internal/config/config.go` 的常量。
**`ORCHESTRATOR_ENABLED` 默认为 false**：这是新增进程，未显式启用时不启动。

| 键                                                  | 默认           | 说明                                       |
| --------------------------------------------------- | -------------- | ------------------------------------------ |
| `ORCHESTRATOR_ENABLED`                              | `false`        | 启用必须显式写 `true`                      |
| `ORCHESTRATOR_REDIS_ADDR`                           | —              | `host:port`，启用时必填                    |
| `ORCHESTRATOR_REDIS_USERNAME` / `_PASSWORD` / `_DB` | — / — / `0`    | ACL 与库号                                 |
| `ORCHESTRATOR_REDIS_PREFIX`                         | `bull`         | **必须与 Node 侧一致**，否则读到同名空队列 |
| `ORCHESTRATOR_QUEUES`                               | 4 条候选       | 逗号分隔，与 `queue-names.ts` 对齐         |
| `ORCHESTRATOR_SAMPLE_INTERVAL_MS`                   | `30000`        | 下限 1 秒                                  |
| `ORCHESTRATOR_LISTEN_ADDR`                          | `0.0.0.0:3100` | 运维端点                                   |
| `ORCHESTRATOR_QUOTA_QUEUES`                         | **空**         | 配额白名单；空 = 不接管任何队列            |
| `ORCHESTRATOR_QUOTA_MIN` / `_MAX`                   | `1` / `4`      | 并发上下限；`MIN` 必须 ≥ 1                 |
| `ORCHESTRATOR_QUOTA_BACKLOG_THRESHOLD`              | `20`           | 等待数超过它即提到 `MAX`                   |
| `ORCHESTRATOR_QUOTA_IDLE_GRACE_MS`                  | `120000`       | 零积压持续多久才降到 `MIN`                 |
| `ORCHESTRATOR_QUOTA_CEILINGS`                       | 空             | Node 侧并发天花板，`queue=n,queue=n`       |

> 白名单里的队列**必须同时出现在 `ORCHESTRATOR_QUEUES` 里**：只调不读会让调节器
> 拿不到积压，于是只按初始值写一次上限、之后再也不变。这种半配置在启动期即被拒绝。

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
