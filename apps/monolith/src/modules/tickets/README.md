---
type: module-design
title: Agent 唤醒调度（Tickets）
description: SuperAgent 形 wake 调度：常驻进程 + Postgres；没事零模型；Trigger/Thread/Eval/Ticket 骨架。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-15T00:00:00Z'
x-lucent-id: mod-tickets
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# tickets

SuperAgent 形的 **wake 调度** 限界：常驻的是 Nest worker 进程与 Postgres，不是常驻
Router LLM。有候选事件才叫醒模型（后续阶段）；Pass 空转时**一次模型调用都没有**。

不引入 DSH 进程，不 fork 原型仓库。`apps/orchestrator`（Go）是队列配额，与本模块无关。

## 分层（ADR-0024）

依赖只向内：`adapters → application → domain`；`infrastructure` 实现 port。

| 层             | 放什么                           | 本模块路径                                          |
| -------------- | -------------------------------- | --------------------------------------------------- |
| domain         | 类型、仓库 port、纯策略（无 IO） | `domain/model`、`domain/store`、`domain/policies/*` |
| application    | 用例服务、出站 port、默认实现    | `application/services/*`、`application/ports/*`     |
| adapters       | 入站：队列 tick、Source ACL      | `adapters/queue`、`adapters/sources`                |
| infrastructure | Prisma 等出站实现                | `infrastructure/persistence`                        |

- **不要**把编排类（Engine / Passes）放进 `domain/`。
- **不要**让 `domain` 依赖 Nest、Prisma 或 `application`。
- 测试用内存 Store 放在 `application/testing/`，不是 production infrastructure。

## 边界

| 做                                                                | 不做                            |
| ----------------------------------------------------------------- | ------------------------------- |
| Trigger / Thread / Eval / Ticket / Assignment / Subscription 落库 | 常驻 Router 推理循环            |
| 每 2s Pass 纯代码推进（`evaluateDue`）                            | Watchdog Agent、投机执行        |
| Source 调用 `TicketPasses.receive` 入队                           | 静默写业务表（写仍走 proposal） |
| 与 assistant 分离：assistant 是 Worker/对话 Source                | 替换 graph / deepagents 执行器  |

## 运行时

- `TicketPassesQueue` 在消费角色注册 BullMQ `every: 2000ms`（`lucent-ticket-passes`）。
- 每 tick：`TicketPasses.request` → `AgentDispatchEngine.evaluateDue`。
- Gate（`domain/policies/gate`）无模型；Assessor 默认规则实现（`RuleDispatchAssessor`），仍无 LLM。
- `receive` 按 `(userId, source, sourceEventId)` 幂等写入 Trigger，并 upsert Thread。
- 入站端口 `ReminderDueIngress`（reminder 只依赖 port）；适配器 `ReminderDueSource`。
- reminder 派发成功后 Optional 注入；默认 Gate 关掉 proactive，提醒 due 会被 `filtered`。
- **Subscription 直通：** accept 时对 Thread 建 `followup` 订阅；后续同 Thread
  Trigger 标 `routed`，**跳过 Eval**（返回 `ReceiveResult: routed`）。暂无独立 Input 表。
- **Handback：** Ticket 可把误认领的 `routed` Trigger 退回 `queued` 再走 Eval；订阅保留。
- **Assignment / Worker / Outbox：** Pass 在 `evaluateDue` 后跑
  `AssignmentDispatcher.deliverDue`：pending Assignment（origin Trigger）与 `routed`
  Trigger → `WorkerRuntime` → `TicketOutbox`。默认 stub Worker（零 LLM）+ 日志 Outbox；
  `workerSessionId = worker:{ticketId}` 仅作磁盘会话柄，**尚未**接 graph/deepagents。
  Worker **不**直接对用户发言。
- **治理与观测：** `DispatchTelemetry` → Prometheus（`ticket_*_total`）+
  `audit_logs`（`ticket.created` / `ticket.blocked` / `ticket.assignment.ended`）。
  用户主动开关仍走 Gate `proactiveEnabled`。`AssignmentHealth`：running 超过 30min
  → Assignment `blocked` + Ticket `blocked` + Outbox，**无**模型 Watchdog。

## 表

`agent_threads` / `agent_triggers` / `agent_evals` / `agent_tickets` /
`agent_assignments` / `agent_subscriptions`（见 `prisma/models/tickets.prisma`）。

## 硬规则

- Subscription 只传事件，不授予执行权（后续阶段）。
- 禁止用 sleep / 轮询 / 「等消息」撑会话。
- 本模块约定写在 README 与迁移日志，**不进 ADR**。
