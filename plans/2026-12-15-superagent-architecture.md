---
title: SuperAgent 架构落地（事件叫醒 · Router/Worker）
---

# SuperAgent 架构落地（事件叫醒 · Router/Worker）

> 状态：**待实施**。2026-12-15 起草。
>
> 本文件是临时执行源，**其它文档不要链到本路径**；可复用约定写进模块 README /
> 迁移日志后删除本文件（`plans/README.md`）。**不进 ADR**——这是执行形状与分期，
> 不是仓库级架构裁决。
>
> 目标：把 DeepSeek SuperAgent **开源原型**里可落地的形状（而非设计文里的常驻
> Router LLM / Watchdog / 投机执行）接到 Lucent assistant + 后台事件路径上，使
> Luminous 面对「一个伴身」的同时，底下能用 Ticket 并发推进多件事，且**没事不烧
> token**。

## 与既有计划的关系

- `2026-09-02-agentic-proactive-evolution.md` 仍管 Agentic 主流程与 Proactive
  产品项（提案门控、提醒事件化、依从性触发等）。**本计划不取代它的产品清单**。
- 该计划 Phase 3「评估 orchestrator-workers」与 Phase 2「事件总线」的**运行时形状**
  由本计划具体化：采用原型的 **wake 模型 + 领域授权 OS**，不采用文章里的常驻
  Router 推理循环。
- 客户端配套（Inbox / 任务列表 UI）在 Lucent 合同稳定后再开 Luminous 计划；本文件
  只列合同与后端切片。

## 一、材料结论（执行约束）

| 来源                                                                                | 结论                                                                                                                       | 对本计划的约束                                                   |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 设计文 _Exploring Super-agent Design_                                               | 常驻 Router LLM、推理中批处理、Watchdog、投机执行                                                                          | **叙事参考**；不作为首期实现规格                                 |
| [dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype) | 常驻进程 + 磁盘状态；`passes` 每 2s 纯代码；代码过滤 → 候选卡 → Router 决策；Subscription 直通 Worker；提示词禁 sleep/轮询 | **首期抄这里**                                                   |
| 原型缺口                                                                            | Watchdog、投机执行未实现                                                                                                   | **明确延后**                                                     |
| 实践对照（阿里 wake 模型）                                                          | Router 三职（前台 / 路由 / 记忆）可拆；换 wake 丢批处理红利                                                                | Lucent 选 wake；批处理只做「同 Thread 多 Trigger 合成一次 Eval」 |

**一句话决策：** 常驻 = Runtime（Nest/BullMQ worker 进程）+ Store（Postgres）；模型 =
有候选或有 Ticket 输入时才叫醒，跑完结束。禁止用 sleep / 轮询 / 「等消息」撑会话。

## 二、现状锚点（代码事实）

| 层                        | 事实                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| assistant                 | 单条 ReAct：`prepare_context → agent ⇄ tools → validate → respond`；可选 deepagents（子代理仍绑在同一轮对话） |
| HITL                      | 写操作走 proposal；医疗场景**绝不静默落库**——本计划继承                                                       |
| 事件                      | reminder 自述 schedule-only；record / suggestion / analysis 各调各的 AI，未统一成 Trigger                     |
| `apps/orchestrator`（Go） | **队列配额 / backlog**，不是 SuperAgent Router；勿混名                                                        |
| 客户端                    | Luminous 对话 / capabilities / connectors；无 Ticket / Mandate 面                                             |

## 三、目标形状（逻辑，非一次上车）

```text
Sources（提醒、记录落库、健康事件、IM/通知、用户消息…）
    │
    ▼
代码 Fast Path（范围、用户开关、静默时段、白名单、是否已有 Ticket）
    │ 通过 → 候选
    ▼
Eval（轻量 Router 模型，可选；同 Thread 排队合成一次）── accept / ignore / stop
    │ accept
    ▼
Ticket + Mandate + Assignment
    │
    ├─ 冷启动 / 跨任务协调 → Router 对外说话
    └─ Thread 已订阅 → 后续 Trigger 直通 Worker（不调路由模型）
         │
         ▼
      Worker（强模型 / 现有 graph 或 deepagents 工具集）
         │ report / proposal
         ▼
      Outbox → 通知 / SSE / 原对话回复
```

不引入 DSH 进程、不 fork 原型仓库进 monorepo；只移植**领域概念与控制流**。

## 四、非目标（本计划不做）

- 常驻 Router LLM 空转或「推理循环里等事件」。
- 独立 Watchdog Agent（先用现有 health / BullMQ 失败语义 / 确定性探针）。
- 投机执行（群聊静默复现类）；健康场景误主动成本高。
- 把 `apps/orchestrator` 改造成 Agent Router。
- 用 SuperAgent 替换现有 graph/deepagents 执行器；Worker **调用**现有 runtime。
- 多租户沙箱 / 每 Ticket 容器（deepagents shell 风险另案）。

## 五、领域概念（首期最小集）

落代码前先在 `assistant` 模块（或新建窄上下文）定类型与状态机；命名可中英对照，
**表/字段以英文为准**。

| 概念          | 含义（健康伴身语境）                                          | 首期要不要落库             |
| ------------- | ------------------------------------------------------------- | -------------------------- |
| Source        | 事件来源插件：reminder、record、health-event、assistant-chat… | 配置枚举即可               |
| Trigger       | 一条环境事件（漏服、记录就绪、用户 @、CI 式后台任务完成…）    | 要                         |
| Thread        | 同一话题流（conversationId、reminderId 链、某次餐食分析…）    | 要                         |
| Policy / Gate | 用户开关、静默时段、频控、允许主动的规则                      | 要（可先读 settings）      |
| Eval          | 对一批候选 Trigger 的 accept/ignore/stop                      | 要（可先同步一次模型调用） |
| Mandate       | 接受后的授权依据（谁、哪条规则、是否用户明示）                | 要                         |
| Ticket        | 一项进行中的工作（对外一个任务）                              | 要                         |
| Assignment    | Ticket 下一次 Worker 执行                                     | 要                         |
| Subscription  | Ticket 订阅的 Thread；后续事件直通                            | 要                         |

**硬规则（从原型抄）：** Subscription 只传事件，**不授予执行权**；执行权只在
Mandate / proposal 确认路径上。Router 不写「实现计划」；Worker 对照原始请求自行判断。

## 六、分阶段清单

### Phase A — 骨架（无用户可见行为）

- [ ] **A-1 模块边界**  
      决定：新建窄模块（如 `agent-runtime` / `tickets`）还是扩 `assistant`。倾向：
      **领域类型与 Engine 命令放窄模块**，assistant adapters 只当 Worker/对话 Source。
      常驻≠常驻模型、禁 sleep/poll、Watchdog/投机延后——写在本计划与模块 README，不单独立 ADR。
- [ ] **A-2 Prisma 草案**  
      Trigger / Thread / Eval / Decision / Ticket / Assignment / Subscription 最小表；
      不与 `assistant.prisma` 混放（同 connectors 先例）。
- [ ] **A-3 纯代码 Pass 循环**  
      对齐原型 `passes`：定时（秒级）+ `request()` 合并；只推进 due effects /
      `evaluateDue`；**零模型**。可挂在现有 BullMQ worker 进程，不必新 daemon。

### Phase B — Fast Path + 候选 Eval（第一条主动路径）

优先接一条真实 Source，避免空转架构：建议 **reminder 漏服 / 连续模式**（与
2026-09-02 P2-2/P2-3 对齐）或 **record 落库后分析就绪**。

- [ ] **B-1 Source 适配**  
      上游写 Outbox/队列 → `receive(trigger)`；幂等（同 id 不重复入库）。
- [ ] **B-2 Gate（无模型）**  
      用户 proactive 开关、静默时段、冷却、去重；不过门直接 `filtered`。
- [ ] **B-3 Eval 叫醒**  
      过门后：轻量模型（或先规则+可选模型）产出 accept/ignore；accept 建 Ticket +
      Mandate；对外只走通知 + 可点入会话 / proposal，**不静默写业务表**。
- [ ] **B-4 同 Thread 批处理**  
      一轮 Eval 合并排队 Trigger（原型 batch）；不是常驻 Router 批处理。
- [ ] **B-5 提示词与守卫**  
      Router/Orchestrator 提示：有事决策、没事结束；代码层拒绝 sleep / 超长 wait 工具
      （若暴露）。

### Phase C — Subscription 直通

- [ ] **C-1 认领后订阅**  
      accept 时绑定 Thread（如 originating conversation / reminder chain）。
- [ ] **C-2 Fan-out**  
      已订阅 Trigger **不经 Eval**，作为 Input 交给对应 Ticket 的 Assignment。
- [ ] **C-3 Handback**  
      Worker 可标记无关并交回 Eval（原型 handback）；避免错误认领吞消息。

### Phase D — Router / Worker 责任切分

- [ ] **D-1 Router 会话**  
      磁盘续写的轻量会话：只接单、对外说话、跨 Ticket 转述；**不绑 Bash/重工具**。
- [ ] **D-2 Worker = 现有 runtime**  
      Assignment 启动 graph 或 deepagents 线程（独立 thread id，勿与对话 id 混用）；
      工具集与 proposal HITL 保持现状。
- [ ] **D-3 对外统一出口**  
      Worker report → Router/Outbox → 用户通道；禁止多 Worker 各自刷屏。
- [ ] **D-4 合同**  
      若客户端需要任务列表 / 注意力 inbox：`pnpm export:openapi` → Luminous
      `dart run scripts/contract/bootstrap.dart`；否则仅通知深链进既有 conversation。

### Phase E — 治理与观测（与产品 Proactive 共用）

- [ ] **E-1 频控与审计**  
      Ticket 创建/结束进 audit-log；用户级开关；与 2026-09-02 P2-6 同一套语义。
- [ ] **E-2 确定性健康**  
      Assignment 超时、重复失败 → 标记 blocked + 通知人；**不用**模型 Watchdog。
- [ ] **E-3 指标**  
      过门率、Eval 调用次数、直通比、每 Ticket token；用于验证「没事零调用」。

### 明确延后（单独计划再开）

- Watchdog Agent（自然语言修规则）。
- 投机执行（静默预计算）。
- 水平分片 Router / 全局记忆跨月。
- Luminous 完整「任务看板」UI（合同先于 UI）。

## 七、验收标准（首期可宣称完成）

1. 无候选事件时，Pass 循环跑着但 **模型调用计数为 0**（可测）。
2. 至少一条 Source：Gate 丢弃噪声；过门后才有 Eval；accept 产生 Ticket。
3. 同一 Thread 后续事件在已订阅时 **跳过 Eval**（日志/指标可证）。
4. 任何业务写仍经 proposal 或既有确认路径；无静默落库。
5. 模块 README 写清 wake / Ticket 形状；本计划删除前迁移日志有条目。不写 ADR。

## 八、执行注意

- 迭代期窄测：相关 `*.spec.ts`；阶段收尾再全量
  `pnpm lint:check && pnpm typecheck && pnpm build && pnpm test && pnpm docs:check`。
- 合同变更才动 OpenAPI；不要手写端点 prose。
- 完成项从本清单删除，不留 ✅。
- 依赖：B 不依赖 D；C 依赖 B 的 Ticket；D 依赖 C 才有明显收益。A 全程前置。
- 与 connectors/skills：它们是 Worker **工具面**；本计划管 **调度与授权面**，不合并模块。
