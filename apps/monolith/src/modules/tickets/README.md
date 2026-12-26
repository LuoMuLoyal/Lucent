---
type: module-design
title: Agent 唤醒调度（Tickets）
description: SuperAgent 形 wake 调度：常驻进程 + Postgres；没事零模型；Trigger/Thread/Eval/Ticket。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-15T00:00:00Z'
x-lucent-id: mod-tickets
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# tickets

SuperAgent 原型的 **wake 调度** 限界：后台常驻的是 Nest worker 进程与 Postgres 任务状态。
模型只在有候选事件或任务输入时调用，空闲 Pass 不产生模型请求，也没有常驻 Router 会话。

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

| 做                                                                | 不做                                  |
| ----------------------------------------------------------------- | ------------------------------------- |
| Trigger / Thread / Eval / Ticket / Assignment / Subscription 落库 | 常驻 Router 推理循环                  |
| 每 2s Pass 纯代码推进 + Assignment 投递 + 健康检查                | Watchdog Agent、投机执行              |
| Source 调用 `TicketPasses.receive` 入队                           | 静默写业务表（写仍走 proposal）       |
| 轻量 LLM Assessor / Worker（无工具）；Outbox → 站内通知           | 本模块直连 assistant graph/deepagents |

不 import `AssistantModule`：Assistant → Reminder → Tickets 会成环。工具型 Worker
另开桥接模块再接。Light Worker 已 import `RunnerModule`：在线 runner 只进提示上下文
（档位 / 能力面数量 / memoryMode），**不**调用 invoke；本机工具仍由 assistant 的
`CompositeExternalMcp` 执行。

## 运行时

- `TicketPassesQueue`：BullMQ `lucent-ticket-passes`，`every: 2000ms`。
- 每 tick：`evaluateDue` → `AssignmentDispatcher.deliverDue` → `AssignmentHealth.checkStale`。
- Gate：`domain/policies/gate`（proactive / quiet hours / cooldown）。策略来自
  `SettingsDispatchPolicyReader` ← `UserNotificationSettings`
  （`isProactiveAssistantEnabled`、DND → quiet hours）；默认仍关 proactive。
- Assessor：`LlmDispatchAssessor`（chat 已配置则一次 JSON 决策，否则规则）；规则路径接受
  reminder-due observation（`reminder_due`），其它 observation 仍 silent；提示含
  sleep/轮询禁令（`WAKE_SLEEP_GUARD`）。
- Worker：`LlmWorkerRuntime`（chat 已配置则一次 JSON 报告，否则 stub）；**无工具**；
  可选注入 `RunnerSessions` 作在线设备上下文；解析失败 / LLM 异常记 `failed`
  （不伪装 ready）。
- Outbox：`NotificationTicketOutbox` → `INotificationSender`（类型
  `ai_proactive_suggestion`）；blocked/failed 用用户文案，不暴露内部 reason code。
- `receive` 按 `(userId, source, sourceEventId)` 幂等；已订阅 Thread → `routed` 跳过
  Eval，投递前仍过 `gateFollowup`（proactive + quiet hours，无 Assessor / cooldown）。
- ready/dropped 且 Assignment `end` → `closeTicket` + 清订阅；下次同 Thread 事件重新
  Gate + Assessor。无订阅的 routed 批次退回 `queued`。
- Handback：误认领 `routed` → 退回 `queued`。
- 健康：running > 30min → blocked；同一 Ticket 失败 Assignment ≥ 3 次 → blocked。
- 入站：`ReminderDueIngress` / `ReminderDueSource`；与 suggestion escalate 无关（Today
  卡片升级仍走 suggestion）。
- 清理：Pass 末尾删除超过 7 天的 `disposition=filtered` Trigger。
- 观测：`ticket_*_total` Prometheus + `audit_logs`（`ticket.created` /
  `ticket.blocked` / `ticket.assignment.ended`）；admin 用户详情含 `agent` 资源组。
- `workerSessionId = worker:{ticketId}` 磁盘柄（非常驻 Router 会话）。

## 表

`agent_threads` / `agent_triggers` / `agent_evals` / `agent_tickets` /
`agent_assignments` / `agent_subscriptions`（见 `src/prisma/models/tickets.prisma`）。

## 硬规则

- Subscription 只传事件，不授予执行权。
- 每轮任务完成后结束，不用 sleep、轮询或等待消息维持会话。
- 本模块约定写在 README 与迁移日志，**不进 ADR**。

## 明确不在本模块

- Watchdog Agent、投机执行、水平分片 Router。
- OpenAPI 任务列表 / Luminous 看板（合同另开）。
- record / suggestion 等其它 Source（按产品再接 `TicketPasses.receive`）。
