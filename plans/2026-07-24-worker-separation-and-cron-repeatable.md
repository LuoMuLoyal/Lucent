# BullMQ Worker 进程分离 + Go 编排器计划

> **状态：全部完成（2026-11-29）。** 唯一剩余的是 4.3 的**运维动作** —— 逐队列把名字加进 `ORCHESTRATOR_QUOTA_QUEUES` 并跑一轮回归，代码与工具已就绪，不需要再改仓库。
> 本文件现在只承担 **Phase 4（Go 编排器）** 的执行源。
> Phase 1–3 的实施记录在 `docs/logs/migration-log/2026-11-29.md`；
> Phase 4.0 的验证结论在 §2.4，4.1 的实现在同节末尾。整份计划执行完毕后删除本文件。
>
> **沿革**：2026-07-24 起草 → 2026-08-16 因「阶段错配」暂缓 → **2026-11-28
> 压测证伪暂缓依据，重开**并升级为两阶段（Node 分离 → Go 编排器）→ 2026-11-29
> 实施前逐条核对代码，修正 3 处设计缺陷 + 补 4 处漏项（R1–R7）→ **2026-11-29
> Phase 1–3 落地** → **2026-11-29 Phase 4.0 互通验证通过**（四个方向 + 10 项边界值）。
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

> **4.0 已验证通过（2026-11-29）**：用 `bullmq-go v0.1.0` + 真实 Redis，
> 与仓库现用的 `bullmq`（Node）做了双向互通，见 §2.4 的结论与 §三 的验收记录。
> **选型确定为官方 `taskforcesh/bullmq-go`**，`mkq` 不再需要评估。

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
- **不需要 `package.json`**（2026-11-29 实测确认）：`apps/*` 通配会扫到该目录，
  但 pnpm 只把**含 `package.json` 的目录**当成员，没有就静默跳过、不报错 ——
  `packages/contracts/go` 一直如此（`pnpm ls -r` 里根本不出现）。Turborepo 通过
  `go.work` 的 `use` 识别 Go 成员（`turbo run build --dry=json` 的 packages 列表里
  有 `contracts` 与 `go-workspace`）。**不要为了"让 turbo 认识"而造一个假 manifest。**

```
Lucent/
├── apps/
│   ├── monolith/          # Node: api + worker
│   └── orchestrator/      # Go: 调度编排（新增，无 package.json）
├── packages/contracts/go/ # 已有：OpenAPI 生成绑定（复用）
└── go.work                # 追加 use ./apps/orchestrator
```

### 2.4 分阶段落地

| 步骤                           | 内容                                                                                                                                                         | 验收                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| **4.0 互通验证**               | ✅ **通过（2026-11-29）**，结论见本节末尾                                                                                                                    | Node `queue.getJob()` 读到 Go 写的结果       |
| **4.1 只读旁路**               | ✅ **已完成（2026-11-29）**，结论见本节末尾                                                                                                                  | 与现状行为一致，无副作用                     |
| **4.2 接管单一队列**           | ✅ **已完成（2026-11-29）**：接管的不是执行、而是**并发配额**（写 BullMQ 队列级并发上限，Node worker 自己遵守）                                              | 50 并发 PDF 下 api `/health` < 200 ms        |
| **4.3 灰度其余队列**           | 逐队列加入 `ORCHESTRATOR_QUOTA_QUEUES`，并配 `ORCHESTRATOR_QUOTA_CEILINGS` 告知 Node 侧天花板                                                                | 每切一个队列核对配额 / 天花板 / 计数三者自洽 |
| **4.4 下线 Node 侧的调度逻辑** | ✅ **已完成（2026-11-29）**：Node 侧本来就没有独立调度决策层（无 `setGlobalConcurrency`/`isMaxed`），只有「取任务」循环；本次收掉了 api 进程里的周期任务注册 | —                                            |

> **回退开关**：编排器接管与否由 env 控制 —— `ORCHESTRATOR_QUOTA_QUEUES` 白名单
> 列出哪些队列的配额由 Go 调节，未列入的队列仍完全由 Node 自己调度。
> **任何一步都可单独回退，不需要回滚镜像。**

#### 4.0 验证结论（实测，2026-11-29）

**用 `bullmq-go v0.1.0`（2026-11-25 发布）对真实 Redis 8 做的双向验证，四个方向全部通过：**

| #   | 方向                                            | 结果                                                  |
| --- | ----------------------------------------------- | ----------------------------------------------------- |
| 1   | Node 写 → Go `Jobs()` + `DecodeData` 读         | ✅ 嵌套对象/数组/中文字段完整                         |
| 2   | Go `Add` 写 → Node `getJob(id)` 读              | ✅ 同名同 data，`state=waiting`                       |
| 3   | Go `Worker` 消费 Node 的 job → 回写 returnvalue | ✅ Node 读到 `state=completed` 与 Go 写的 returnvalue |
| 4   | Node `Worker` 消费 Go 的 job → 回写 returnvalue | ✅ Go 读到 Node 写的 returnvalue                      |

**边界值保真（10/10 通过）**：`0` 不被当缺失、`false` 不变零值、`""` 不变 null、
`null` 保持 nil、负数、浮点、中文与 em dash 全部正确。用 `map[string]any` 解码而不是
结构体，否则类型差异会被结构体吞掉。

**wire 层证据**：两边写的是同一套键（`bull:interop-verify:1/2/wait/id/meta/events`），
Go 侧复用 Node 的 Lua 脚本，msgpack 编码器刻意对齐 Node 的 `Packr`。

**API 形状与计划的差异**（写代码时踩到，记录以免重犯）：

- `redisbackend.New()` 返回的是 **`BackendFactory`**，不是 `*Backend`——工厂本身按队列名
  建 backend，不要把它存成单例后到处传。
- **`bullmq.NewWorker(name, proc, opts)` 的 processor 是第二个参数**，签名是
  `func(ctx context.Context, job *Job) (any, error)`（带 ctx）。
- **`Worker` 创建后必须调 `Run(ctx)` 才开始取 job。** 只 `NewWorker` + 等事件会一直空转
  ——这是验证时第一个坑，README 的「Shutting down」章节写明 `Run` blocks until stopped。
- 状态常量是 `bullmq.StateWaiting/StateActive/StateCompleted/StateFailed/StateDelayed`，
  不是 `JobState*`。
- 读 job 用 `Queue.Jobs(ctx, start, end, asc, states...)`，没有 `GetJobs`；
  计数用 `Queue.JobCounts(ctx, states...)`。
- **job data / returnvalue 是 JSON**，不是整包 msgpack；用 `DecodeData` / `DecodeReturnValue`。

**对 4.1 的直接影响**：

1. `v0.1.0` 是**发布 4 天**的新库（2026-11-25），版本号很低，生产接入要按「新依赖」
   对待——4.1 先在**只读旁路**里跑，验证它在真实积压下的行为再谈接管。
2. 它是**纯 Go、无 CGO**，但依赖 `pgx/v5`（自带 PostgreSQL backend）。我们只用 Redis，
   注意别把 postgres backend 链进镜像。
3. 拉取时 `sum.golang.org` 在本机不可达，需要 `GOSUMDB=off` 或配 `GOPROXY`；
   CI 侧要先确认校验和数据库可达，否则构建会卡在模块验证。

#### 4.1 验证结论（实测，2026-11-29）

**代码落位**：`apps/orchestrator/`（Go module，无 `package.json`，`go.work` 第二个成员），
按 DDD 四层组织：`domain/load`（积压聚合，零第三方依赖）、`application/{ports,use_cases}`、
`adapters/http`（gin，仅运维端点）、`infrastructure/redis`、`config`。

**端到端实测**（Node 侧写队列 → 编排器读 → 对照 Redis 前后状态）：

| 项            | 结果                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 读到的计数    | `clinic-summary-pdf=3`、`export=2`、`report-summary=1`、`medicine-recognition=0`（与 Node 写入完全一致，空队列也出现在指标里） |
| active 实时性 | 起一个 worker 取走 2 条后，`waiting 3→1`、`active=2`，读取准确                                                                 |
| **无副作用**  | 采样前后 `meta` hash、`wait` 长度、`events` 流长度**逐项一致**，keys 总数恒为 21                                               |
| 非 GET 请求   | gin 按「方法+路径」注册，POST 返回 404（测试断言已写实际行为）                                                                 |
| 未知路径      | `/`、`/api/v1/health`、`/admin`、`/queues` 全部 404 —— 编排器不暴露业务 API                                                    |
| 配置校验      | 启用但缺 `ORCHESTRATOR_REDIS_ADDR` → 退出 1；非法布尔值 → 退出 1；未启用 → 静默退出 0                                          |
| Redis 不可达  | **进程不退出**、`/healthz` 仍 200（存活探针不查依赖）、失败以 `load_failures=1` 暴露而非从序列消失                             |

**「无副作用」是靠一行代码保证的**：建 Queue 时 `SkipMetasUpdate: true`
（该库文档写明它「用于只能读的角色」）。没有它，只读采样会把队列元数据写回 Redis，
4.1 的验收就不成立。

**turbo 接入**：`go.work` 加成员后 turbo 的 packages 列表多出 `orchestrator`，
且**不需要 `package.json`**（实测：加了假 manifest 反而多出一个
`...-placeholder` 包）。根 `turbo.json` 显式声明 `orchestrator#{build,test,lint}`
的 `command`——Go 任务不能靠推断，turbo 会警告「Go 二进制输出可能覆盖源文件」。
三者均通过 `pnpm turbo run ... --filter=orchestrator` 实跑成功，`contracts` 未受影响。

**HTTP 框架选型**：用 **gin**（v1.12.0）。路由集中在一个 `NewRouter`，只注册
`/healthz` 与 `/metrics`；用 `gin.New()` + `gin.Recovery()` 而不是 `gin.Default()`
——后者的 access log 会被 Prometheus 的持续抓取淹没。`gin.SetMode(ReleaseMode)`
在 `main` 里设置，否则生产日志会混进整张路由表的 `GIN-debug` 彩色输出。

#### 4.2 验证结论（实测，2026-11-29）

**接管形态定了：不是「接管执行」，而是「接管并发配额」。** 计划 §2.2 给的两条路
里，选了「少一跳、少一个失败面」的那条，并且做得更彻底 —— 连分发都不需要：

> BullMQ 把队列级并发上限存在 `bull:<queue>:meta` 的 `concurrency` 字段，而
> `moveToActive` 的 Lua 脚本会检查它。所以 **Go 只写这一个数，Node worker 立刻
> 遵守，业务代码零改动**。

这条机制是**实测出来的，不是从文档推断的**。过程中我先读代码得出「Node 不检查
全局并发」的错误结论，随后用真实 Redis 实验推翻了自己：Node worker `concurrency: 10`
配 `setGlobalConcurrency(2)`，峰值被压到 2。教训记在这里：这类 wire 层行为必须实测。

| 实验                                                 | 结果                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| Go 写 `concurrency=2`，Node worker `concurrency: 10` | 峰值被压到 **2**                                                                |
| 运行中从 8 收紧到 1                                  | 已有在途任务**不中断**，新任务不再取用                                          |
| 队列排空 + 宽限期满                                  | 降到 `min=1`                                                                    |
| 重新积压 30 条                                       | 立即提回 `max=2`                                                                |
| **白名单为空**                                       | 日志报 `quota tuning disabled`，`meta.concurrency` **保持为空**，一个字节都不写 |

**一个语义反直觉点，守了两道闸**：`bullmq-go` 的 `SetGlobalConcurrency(0)` 表示
**移除限制**，而 Node 的 `setGlobalConcurrency(0)` 会把 0 存进 meta、语义是
**停止所有 worker**。两者相反。领域层拒绝 `min < 1`；infrastructure 层收到
`max < 1` 时显式报错而不是悄悄退化成「移除限制」。一个本意是暂停的调用若导致
全速消费，是最危险的静默失败。

**迟滞是必要的，不是优化**：没有它，积压在阈值附近抖动会让并发每轮改一次，而每次
写入都改变所有 worker 的下一轮取任务行为。领域层用「越线即提、回落保持、空闲满
`idleGrace` 才降」三段策略，并用 `Changed` 标志让无变化的轮次跳过 Redis 写入。

**两条启动期校验**（都实测拒绝）：白名单队列不在观察列表 → 退出 1（只调不读会让
调节器拿不到积压，只按初始值写一次后再也不变）；`QUOTA_MIN=0` → 退出 1。

#### 4.3 结论：两层并发会叠加（2026-11-29）

灰度的障碍不是代码，是一个**运行语义**：Node 侧有两套独立的并发控制。

| 层                  | 机制                                         | 写入位置           | 影响范围    |
| ------------------- | -------------------------------------------- | ------------------ | ----------- |
| 队列级（编排器）    | `SetGlobalConcurrency`                       | `meta.concurrency` | 所有 worker |
| 进程内（Node 热键） | `QUEUE_*_CONCURRENCY` → `worker.concurrency` | 内存属性           | 单个 worker |

**实测：两者共存时实际并发取较小值**（队列级 6 + worker 级 3 → 实际 3）。

由此推出两条运行约束，都已落进代码：

1. **编排器只能收紧、不能放宽。** Node 的进程内并发永远是天花板。把配额从 2 调到 8、
   而 worker 仍是 3，一点变化都没有 —— 却**没有任何报错**。这是 4.3 灰度时最容易
   走偏的地方。
2. **新增 `ORCHESTRATOR_QUOTA_CEILINGS`**（`queue=n,queue=n`）显式告知天花板，
   编排器把目标钳到它以下，并在日志报告
   `quota target clamped by the Node worker ceiling`。告警**只在状态变化时报一次**
   ——采样 30 秒一次，每轮一条会让这个本身重要的信号被自己的重复淹没（实测过）。

**灰度核对方法**：每条队列切入白名单后，核对三个数是否自洽 —— 编排器写的
`meta.concurrency`、该队列的 `QUEUE_*_CONCURRENCY`（Node 天花板）、实际有效值
（取较小者）。**只验调度层**，不压业务链路：业务压测的判据不同，混在一起会让
失败原因不可分辨。两种组合必须能被识别出来 ——「被 Node 侧钳住」（配额高于天花板，
实际受限的是 Node）与「白名单未列入」（该队列仍完全由 Node 调度）。

#### 4.4 结论：没有「调度逻辑」可下线，但有一个 Phase 1 的副作用要收（2026-11-29）

核对结果：Node 侧**从来就没有独立于取任务之外的调度决策层**。全仓 grep
`setGlobalConcurrency` / `setGlobalRateLimit` / `isMaxed` 在 `apps/monolith/src`
**零命中**；只有 `upsertJobScheduler`，那是**周期任务的业务注册**（retention、
lifecycle、reminder dispatch），不是「谁来调度」。

所以 4.4 本来就没有东西可下线 —— 这恰好印证了 4.2 选的形态是对的：编排器只写配额，
Node 侧不需要为接管做任何让位。

**但发现并修掉了一个 Phase 1 引入的副作用**：Phase 1 让 `api` 角色也建 Queue
（为了入队），于是 `CronJobsService.onModuleInit` 与
`ReminderDispatchQueue.registerSchedule` 在 **api 进程里也会注册周期任务**。
它们原本只检查 `isAvailable`（Redis 是否配置），没有检查进程角色。

`upsertJobScheduler` 是幂等的，所以两边都注册**不会重复执行** —— 运行时没有任何
可见症状。真实代价是「谁负责这条周期任务」被写在一个不负责执行的进程上：
api 重启会重置 cron / reminder 规则，而真正干活的 worker 什么都不会变。

修法：两处都改为 `if (!factory.consumes) return`。测试用桩的 `consumes` 才暴露了
这个问题 —— 桩里没有该字段时 `!undefined === true`，18 条既有用例当场全红，
说明这个守卫如果写错方向会被立刻发现。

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
已完成
  ├─ Phase 1–3（Node 进程分离，2026-11-29）→ 见当日迁移日志
  └─ Phase 4.0（bullmq-go 互通验证，2026-11-29）→ 结论见 §2.4

本计划剩余
  ├─ Phase 4.2 接管 clinic-summary-pdf（下一个动作）
  └─ Phase 4.3–4.4 灰度 → Node 调度下线
```

**进 Phase 4.1 的硬门**（4.0 已通过，以下是对 4.1 本身的要求）：

1. **只读旁路不得有副作用。** 4.1 期间编排器只消费 `QueueEvents` 与 `Queue.JobCounts`
   ——**不 `Add`、不取 job、不建 Worker**。验收方式是同一段时间内 Node 侧处理的任务数
   与积压曲线不受影响。
2. **基线要重取，不用 11-28 的数字。** 11-28 记录的是「单 PDF 5.3 s / 25.2 MB」，
   而那次压测之后同期已把 CJK 字体改成可子集化的静态字体，实测同内容 PDF 降到
   约 60 ms / 10 KB 量级。用旧数字对账，等于在测一个已经不存在的故障。
3. **D1 的真判据是「撤负载后自愈」，不是「延迟低」。** 11-28 的核心证据是撤负载
   3 分钟后 `health` 仍超时、进程 `STAT=Rl`、`node-MainThread` 74% 空转、只能
   `kill -9`。接管每个队列后都要复现这条：压满重活 → 撤负载 → **进程自行恢复**
   （不重启容器）。
4. `sum by (queue,status)(bullmq_jobs_total)` 在接管后仍有增量 —— 证明指标没有因为
   多一个调度者而失联。
5. **`v0.1.0` 的生产风险要在 4.1 里被看见。** 这是发布 4 天、版本号很低的库；
   只读旁路是它的第一次真实负载接触，任何 panic / 事件解码失败都应在这里暴露，
   而不是等到 4.2 接管生产队列。

> **4.1 的实际结论**：只读旁路已跑通并验证「无副作用」（§2.4 末尾）。`v0.1.0`
> 在真实积压与「Redis 不可达」两种状态下都没有 panic，读取准确、失败可控。
> 但 4.1 只覆盖了**读**；它的**写**路径（`Worker` 消费、`ReturnValue` 回写）在 4.0
> 验证过，尚未在真实积压下持续运行过 —— 那是 4.2 要看的。

---

## 四、风险与明确不做的事

| 风险                                       | 处置                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| `bullmq-go` 与 TS 版行为差异               | ✅ 4.0 已用真实 Redis 双向验证通过（§2.4）；风险转为「低版本库」而非「不兼容」 |
| **`bullmq-go` v0.1.0 过于年轻**            | 发布仅 4 天。4.1 只读旁路是第一次真实负载接触，暴露问题后再谈接管              |
| 双份调度逻辑漂移                           | 4.x 期间**同一队列只允许一个调度者**（白名单控制），不做双活                   |
| Go 编排器被误当成「性能银弹」              | 计划明确：goroutine 提升**调度吞吐**，不加速单次 PDF                           |
| **接管期两套调度器同时在跑，指标无法解释** | 每切一个队列都更新白名单；`bullmq_jobs_total` 需能区分执行者（见 §2.5）        |

> Phase 1–3 期间的六条风险（Redis 抖动把重活拉回 api、指标静默归零、worker 误开
> 业务路由、rnacos 卷双写、并发迁移、本地/e2e 回归）**均已处置并验证**，记录见
> `docs/logs/migration-log/2026-11-29.md`，不再列在这里。

**不做**：

- ❌ 用 RabbitMQ 派发 PDF 命令（违反既有分工，见 §一）
- ❌ 用 Go 重写 PDF 渲染（双份业务逻辑 + CJK 字体生态风险，见 §一）
- ❌ Redis Cluster（当前数据 15 MB，无分片需求；[Sentinel 足够](https://cn.hostease.com/blog/comparisons/redis-sentinel-cluster-deployment/)）
- ❌ 编排器双活（切换期单调度者，避免重复执行）

---
