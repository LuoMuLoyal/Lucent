---
type: module-design
title: AI 周期摘要
description: 基于报告仪表盘事实生成周期 AI 摘要，支持同步、异步队列与 SSE。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-summary
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# summary

基于报告仪表盘事实生成周期 AI 摘要，支持同步、异步队列与 SSE。
仪表盘读模型归 `reports`。

## 边界

- 管：摘要生成、队列、SSE、历史摘要读取端口。
- 不管：仪表盘计算（`reports`）、助手会话摘要（`assistant`）。

## 接口

挂在 `/api/v1/user/summary`。

- `POST generate`
- `POST generate/async`
- `GET generate/status/:jobId`
- `POST generate/stream`

## Dependencies

- 引用：`reports`（仪表盘事实与计算）、`assistant`（历史摘要）、`settings`
- Barrel 导出：`ReportsAiSummaryService`、`IReportSummaryReader`
