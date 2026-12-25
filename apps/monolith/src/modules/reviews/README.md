---
type: module-design
title: 事件回顾
description: 按健康事件窗口组装回顾读模型：当前事件、历史列表与单事件回顾。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-reviews
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# reviews

按健康事件窗口组装回顾读模型：当前事件、历史列表与单事件回顾。
仪表盘归 `reports`，AI 周期摘要归 `summary`。

## 边界

- 管：事件回顾读模型、覆盖率、关键变化、已完成动作与下一步建议。
- 不管：事件本体（`events`）、日报（`record`）、剂量日志（`dose`）、风险红旗（`safety`）。跨上下文只经对方 barrel 只读接入。

## 接口

挂在 `/api/v1/user/reviews`。

- `GET current` — 当前事件回顾；无事件返回 200 + null
- `GET` — `startedAt|id` 复合 cursor 分页
- `GET :eventId` — 指定事件回顾

## Dependencies

- 引用：`events`、`record`、`dose`、`safety`
- Barrel 导出：`EventReviewService`、`EventReviewData`、`EventReviewCoverageSummary`
