# BullMQ Worker 进程分离 + Go 编排器计划

> **状态：Phase 1–3 已完成（2026-11-29），Phase 4（Go 编排器）未开始。**
> **本文件现在只承担 Phase 4 的执行源。** Phase 1–3 的实施记录在
> `docs/logs/migration-log/2026-11-29.md`，相关小节已随之删除；
> Phase 4 完成后再删本文件。
>
> **沿革**：2026-07-24 起草 → 2026-08-16 因「阶段错配」暂缓 → **2026-11-28
> 压测证伪暂缓依据，重开**并升级为两阶段（Node 分离 → Go 编排器）→ 2026-11-29
> 实施前逐条核对代码，修正 3 处设计缺陷 + 补 4 处漏项（R1–R7）→ **2026-11-29
> Phase 1–3 落地**。
>
> **重开依据（2026-11-28 压测实测，Phase 1–3 已据此完成）**：
>
> - 原暂缓理由「队列并发均为 1–3，单机量级下不是已观测痛点」**不成立**：
>   PDF 单次渲染 5.3 s，`concurrency: 1` 时第 2 个请求排 10 s、第 50 个排 4.3 分钟。
> - 原触发条件「p95 HTTP 延迟与队列高峰相关」**已满足**：PDF 并发下 `/health`
>   从 2.7 ms 劣化到 **10 s 超时**（000）。
> - 更关键：压测中进程进入 `STAT=Rl`、主线程 74% 空转、**撤除负载后不自愈**，
>   只能 `kill -9` 重启。根因即「重活与 HTTP 共享同一进程生命周期」。
>
> 目标：API 进程只处理 HTTP；重活由独立 worker 进程执行；调度层最终由 Go 编排器接管。
>
> **R1–R7 修订记录已随 Phase 1–3 的实施归档到当日迁移日志**，此处只保留对
> Phase 4 仍然有效的结论：**api/worker 边界的语义是「本进程是否消费」（Queue 两种
> 角色都建、只门控 Worker）**，且 **api 角色永不执行重活**。Go 编排器接管的必须是
> 这个边界。

## 一、架构目标

```
                       ┌──────────────────┐
   HTTP 请求 ─────────▶ │  api (Node)      │  WORKER_MODE=api
                       │  只建 Queue       │  不建 Worker
                       │  不消费任务       │  可横向扩
                       └────────┬─────────┘
                                │ enqueue
                                ▼
                       ┌──────────────────┐
                       │ Redis (BullMQ)   │  命令/任务：恰好一个执行者
                       │                  │  Redis Sentinel 单机先上
                       └────────┬─────────┘
                                │ consume
                                ▼
                       ┌──────────────────┐
                       │ orchestrator(Go) │  调度：并发控制 / 限流 / 重试
                       │  goroutine 任务池 │  超时 / 熔断 / 跨语言分发
                       └────────┬─────────┘
                                │ dispatch（HTTP / gRPC）
                                ▼
                       ┌──────────────────┐
                       │ worker (Node)    │  WORKER_MODE=worker
                       │ PDF / LLM 执行    │  不监听业务 HTTP
                       │ 可多副本          │  mem_limit / cpuset 独立
                       └──────────────────┘
```

**当前实现状态**：api 与 worker 两个 Node 角色**已就位**（Phase 1–3，2026-11-29），
`orchestrator(Go)` 是剩余部分 —— 本计划现在只规划它。也就是说，图中的
api → Redis → worker 这一段**已按图运行**（消费者是 Node worker 自己，Go 还没接管），
Phase 4 要做的是把 `consume → dispatch` 这两步换成 Go 编排器。

**分工原则（不许混）**

| 层           | 语言   | 职责                                                                 | 不做什么                           |
| ------------ | ------ | -------------------------------------------------------------------- | ---------------------------------- |
| api          | Node   | HTTP、鉴权、校验、读写库、入队                                       | **不消费重活队列**                 |
| orchestrator | **Go** | 任务调度、并发闸门、限流、重试退避、超时、熔断、跨语言分发、死信重放 | **不做业务逻辑、不直接读写业务表** |
| worker       | Node   | 执行 PDF 渲染、LLM 调用等既有实现                                    | **不监听业务 HTTP**                |
| RabbitMQ     | —      | 跨服务**事件**扇出（0..N，可回放）                                   | **不派发命令/任务**                |

> ⚠️ **为何 RabbitMQ 不承接 PDF 任务**：本仓库 `compose.yaml` 头部已写明分工——
> BullMQ 走 Redis 承担「命令/任务」（恰好一个执行者），RabbitMQ 承担「事实/事件」的
> 跨服务扇出。「生成某用户的 PDF」是一条命令，属 BullMQ。RabbitMQ 的接入条件见
> `docs/TODO.md`「RabbitMQ 跨服务事件通道」，**本计划不接它**。

> ⚠️ **为何 PDF 渲染不重写为 Go**：现有渲染核心是 `pdf-lib` + `@pdf-lib/fontkit` +
> CJK 可变字体（`report-pdf.ts:91-93`），并耦合 `kindLabel`/`statusLabel`/insight 等
> 业务语义与 i18n 文案。用 Go 重写等于把这份逻辑复制到第二门语言，从此双份维护、
> 必然漂移（与仓库「单一事实源」原则冲突）；且 Go 侧 CJK 可变字体子集化生态成熟度
> 明显低于 JS。**Go 只接管「谁来调度」，不接管「谁来渲染」。**

---

## 二、Phase 4：Go 编排器

### 2.1 为什么 Go 能接现有队列：不换 broker

**关键事实**：Go 侧已有与 BullMQ **wire 兼容**的实现，可读写同一套 Redis 键：

- [taskforcesh/bullmq-go](https://pkg.go.dev/github.com/taskforcesh/bullmq-go) ——
  **BullMQ 官方团队（taskforcesh）维护的 Go 端口**，队列布局与 TS 版一致。
- [mkq](https://pkg.go.dev/github.com/shiroha-a/mkq) —— 另一份 BullMQ v5+ 兼容实现，
  宣称 29 个集成测试对真实 TS 库验证过互通。

因此 Go 编排器**可以直接消费现有 `clinic-summary-pdf` 等队列**，无需重写队列层、
无需引入新 broker。这消掉了「上 Go 就要动整个队列栈」的风险。

> 选型建议：**优先用官方 `taskforcesh/bullmq-go`**（维护方与 TS 版同一团队，兼容性
> 契约最可靠）；`mkq` 作为备选。落地前必须用**真实 Redis + 真实 job** 做一次互通
> 验证（Phase 4.0 验收门），不可只信文档。

### 2.2 编排器职责边界

| 做                                           | 不做                                             |
| -------------------------------------------- | ------------------------------------------------ |
| 从 BullMQ 取任务、按优先级/队列配额分发      | 不读写业务表（不 import Prisma、不连 PG 业务库） |
| goroutine 池并发控制（每队列配额、全局上限） | 不实现 PDF/LLM 业务逻辑                          |
| 重试/退避/超时/熔断                          | 不改 HTTP 契约                                   |
| 跨语言分发（Node worker、Python sidecar）    | 不做鉴权（由 api 层负责）                        |
| 死信、重放、积压告警                         | 不碰 RabbitMQ 事件通道                           |
| 暴露 `/metrics`、`/healthz`                  | —                                                |

**编排契约**：Go 编排器**不直接调渲染**，而是把任务分发到 Node worker 的执行端点
（内部 HTTP）。即：

```
orchestrator.Parse(job) → 组装 render request → POST http://worker:3100/render
                                              → 收 PDF 字节流 → 写对象存储 → 回写 job 结果
```

或（更彻底的解耦）让 orchestrator 只负责**调度决策**，实际执行仍由 Node worker
从队列直接消费，orchestrator 通过调整**队列配额与并发令牌**来控制节奏。两种形态
在 Phase 4.1 做一次取舍，**倾向后者**（少一跳、少一个失败面）。

### 2.3 仓库内落位

- 新增 `apps/orchestrator/`（Go module），加入 `go.work`
  （现有 `go.work` 已 use `./packages/contracts/go`，追加一项即可）
- 复用 `packages/contracts/go` 的生成类型（`openapi.gen.go`）做请求/响应结构，
  **禁止手写重复结构**（`go generate ./...` 已是现成流程）
- Turborepo 会自动把它识别为 package（`go.work` 的 use 即声明）

```
Lucent/
├── apps/
│   ├── monolith/          # Node: api + worker
│   └── orchestrator/      # Go: 调度编排（新增）
├── packages/contracts/go/ # 已有：OpenAPI 生成绑定（复用）
└── go.work                # 追加 use ./apps/orchestrator
```

### 2.4 分阶段落地

| 步骤                           | 内容                                                           | 验收                                        |
| ------------------------------ | -------------------------------------------------------------- | ------------------------------------------- |
| **4.0 互通验证**               | 用 `bullmq-go` 在真实 Redis 上读一个 Node 写入的 job、写回结果 | Node 侧 `queue.getJob()` 能读到 Go 写的结果 |
| **4.1 只读旁路**               | orchestrator 只订阅 metrics、观察积压，**不参与调度**          | 与现状行为一致，无副作用                    |
| **4.2 接管单一队列**           | 先接管 `clinic-summary-pdf`（CPU 最重、最容易验证）            | 50 并发 PDF 下 api `/health` < 200 ms       |
| **4.3 灰度其余队列**           | 逐队列切换，保留 Node 原生 worker 作回退                       | 每切一个队列跑一轮压测回归                  |
| **4.4 下线 Node 侧的调度逻辑** | Node worker 退化为纯执行器                                     | —                                           |

> **回退开关**：编排器接管与否由 env 控制（如 `ORCHESTRATOR_ENABLED` +
> 按队列名白名单 `ORCHESTRATOR_QUEUES=clinic-summary-pdf`），未列入的队列仍走
> Node 原生消费。**任何一步都可单独回退，不需要回滚镜像。**

### 2.5 可观测性

api/worker 的指标分工**已在 Phase 1–3 落地**（`job="lucent"` + `job="lucent-worker"`，
`service=lucent-api` / `service=lucent-worker`，`LucentWorkerDown` 告警；口径见
`docs/reference/deployment.md` 的「监控与日志」）。Phase 4 需要在此之上接第三个进程：

- orchestrator 暴露 `/metrics`：队列积压、分发延迟、各 worker 成功率、熔断状态、
  goroutine 数。
- `vmscraper.yml` 再加一个 job（同样不带 Basic Auth 的取舍见该文件注释），并给它
  自己的 `service` 标签，避免与两个 Node 进程的指标混淆。
- ⚠️ **接管期间同一条队列只允许一个调度者**（见 §2.4 的白名单），所以
  `bullmq_jobs_total` 在切换窗口内会同时出现 Node 与 Go 两侧的增量 —— 看板要能区分
  「谁在执行」，否则切换期的数据无法解释。
- 日志沿用 `docs/reference/logging-conventions.md`。

### 2.6 Go 编排器的并发模型（为何用 goroutine 是合理的）

- 每个在途任务一个 goroutine，`errgroup` + 信号量控制总并发
- 每队列独立配额（`chan struct{}` 令牌桶），防止单队列耗尽全局额度
- 熔断用 `gobreaker` 之类，按「下游 = Node worker / Python sidecar」维度隔离
- **注意**：goroutine 并发**不会让单次 PDF 变快**（那是 Node 侧 CPU 计算）。
  Go 的收益是**调度吞吐与隔离**：能在几千个在途任务下稳定控制节奏、快速失败、
  按队列分配资源。这一点必须在计划里写明，避免对收益产生错误预期。

---

## 三、执行顺序与验收门

> **2026-11-29 现状核对**：原「第 1 批」里的 Redis 超时/探针隔离/live-ready 分离、
> PDF `subset: true`、SSE 上限、登录限流、容器安全基线 **均已落地**（见
> `docs/logs/migration-log/2026-11-28.md`）。Redis Sentinel 也已实现。因此第 1 批
> 实际只剩 Phase 1–3，本轮就做这些。

```
已完成（Phase 1–3，Node 进程分离，2026-11-29）
  └─ 见 docs/logs/migration-log/2026-11-29.md

本计划剩余（Phase 4.0 硬门）
  ├─ Phase 4.0 bullmq-go 互通验证（不通则回退 mkq 或暂缓）
  └─ Phase 4.1 只读旁路

再后（Phase 4.2–4.4）
  ├─ 接管 clinic-summary-pdf → 逐队列灰度 → Node 侧调度下线
```

**进 Phase 4.1 的硬门**：

1. **Phase 4.0 必须用真实 Redis + 真实 job 验证互通**（Node 写入 → Go 读取并写回结果
   → Node 侧 `queue.getJob()` 能读到）。只信文档不算通过；不通则换 `mkq` 或暂缓。
2. **基线要重取，不用 11-28 的数字。** 11-28 记录的是「单 PDF 5.3 s / 25.2 MB」，
   而那次压测之后同期已把 CJK 字体改成可子集化的静态字体，实测同内容 PDF 降到
   约 60 ms / 10 KB 量级。用旧数字对账，等于在测一个已经不存在的故障。
3. **D1 的真判据是「撤负载后自愈」，不是「延迟低」。** 11-28 的核心证据是撤负载
   3 分钟后 `health` 仍超时、进程 `STAT=Rl`、`node-MainThread` 74% 空转、只能
   `kill -9`。接管每个队列后都要复现这条：压满重活 → 撤负载 → **进程自行恢复**
   （不重启容器）。
4. `sum by (queue,status)(bullmq_jobs_total)` 在接管后仍有增量 —— 证明指标没有因为
   多一个调度者而失联。

---

## 四、风险与明确不做的事

| 风险                                       | 处置                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| `bullmq-go` 与 TS 版行为差异               | 4.0 用真实 Redis + 真实 job 验证；不通则换 `mkq` 或退回 Node 调度       |
| 双份调度逻辑漂移                           | 4.x 期间**同一队列只允许一个调度者**（白名单控制），不做双活            |
| Go 编排器被误当成「性能银弹」              | 计划明确：goroutine 提升**调度吞吐**，不加速单次 PDF                    |
| **接管期两套调度器同时在跑，指标无法解释** | 每切一个队列都更新白名单；`bullmq_jobs_total` 需能区分执行者（见 §2.5） |

> Phase 1–3 期间的六条风险（Redis 抖动把重活拉回 api、指标静默归零、worker 误开
> 业务路由、rnacos 卷双写、并发迁移、本地/e2e 回归）**均已处置并验证**，记录见
> `docs/logs/migration-log/2026-11-29.md`，不再列在这里。

**不做**：

- ❌ 用 RabbitMQ 派发 PDF 命令（违反既有分工，见 §一）
- ❌ 用 Go 重写 PDF 渲染（双份业务逻辑 + CJK 字体生态风险，见 §一）
- ❌ Redis Cluster（当前数据 15 MB，无分片需求；[Sentinel 足够](https://cn.hostease.com/blog/comparisons/redis-sentinel-cluster-deployment/)）
- ❌ 编排器双活（切换期单调度者，避免重复执行）

---
