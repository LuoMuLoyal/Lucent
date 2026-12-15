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

## 边界

| 做                                                                | 不做                            |
| ----------------------------------------------------------------- | ------------------------------- |
| Trigger / Thread / Eval / Ticket / Assignment / Subscription 落库 | 常驻 Router 推理循环            |
| 每 2s Pass 纯代码推进（`evaluateDue`）                            | Watchdog Agent、投机执行        |
| Source 调用 `TicketPasses.receive` 入队                           | 静默写业务表（写仍走 proposal） |
| 与 assistant 分离：assistant 是 Worker/对话 Source                | 替换 graph / deepagents 执行器  |

## 运行时

- `TicketPassesQueue` 在消费角色注册 BullMQ `every: 2000ms` 任务（队列名
  `lucent-ticket-passes`）。
- 每 tick 调用 `TicketPasses.request` → `AgentDispatchEngine.evaluateDue`。
- Phase A 的 `evaluateDue` 为空实现（零模型）；Gate / Eval / Assessor 后续阶段补。
- `receive` 已可用：按 `(userId, source, sourceEventId)` 幂等写入 Trigger，并 upsert Thread。

## 表

`agent_threads` / `agent_triggers` / `agent_evals` / `agent_tickets` /
`agent_assignments` / `agent_subscriptions`（见 `prisma/models/tickets.prisma`）。

## 硬规则

- Subscription 只传事件，不授予执行权（后续阶段）。
- 禁止用 sleep / 轮询 / 「等消息」撑会话（Assessor 提示词与守卫后续阶段）。
- 本模块约定写在 README 与迁移日志，**不进 ADR**。
