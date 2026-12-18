---
type: module-design
title: 原始健康数据可移植性导出
description: 将当前用户的账户、健康档案、记录、提醒、用药打卡、健康事件与设置聚合为单份 JSON 可移植性文档。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-18T00:00:00Z'
x-lucent-id: mod-portability
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# portability

原始健康数据可移植性导出（GDPR/PIPL 数据访问权的健康数据部分）。与 `export`
模块区分：`export` 只生成报告 PDF 导出请求；本模块直接返回用户自己的原始数据
JSON，不经过对象存储或异步队列。

## Endpoints（挂 `/user` 前缀，事实源 = openapi.json）

- `GET /api/v1/user/portability` — 返回 `UserDataExportResponse`：
  `schemaVersion: 1`、`exportedAt`、`account`、`healthContext`、`dailyRecords`、
  `reminders`、`doseLogs`、`healthEvents`、`settings`。响应带
  `Cache-Control: no-store`，写一条 `data_portability.export` 审计日志。
  用户不存在返回 404 `RESOURCE_NOT_FOUND`。

## 数据范围

- `account`：id、email、nickname、avatar、status、邮箱验证与登录时间戳。
- `healthContext`：profile、过敏、病史、当前用药与已停用药（含 summary）。
- `dailyRecords`：所有未软删除记录（含餐食完整 payload 与附件元数据）。
- `reminders`：所有未删除用药提醒；`doseLogs`：所有未删除用药打卡。
- `healthEvents`：所有未删除事件及其 check-in 历史。
- `settings`：通知/助手/隐私等用户设置。

各段经所属上下文的已发布读端口或门面读取（`IUserContextReader`、
`DailyRecordExportReaderPort`、`DoseLogExportReaderPort`、`RemindersService`、
`HealthEventsOwnershipService`、`IUserSettingsPort`），不直查其他模块的表。
`DailyRecordExportReaderPort` / `DoseLogExportReaderPort` 是专供完整导出使用
的无上限读端口，与面向推理的 500 行上限 reader port 分开。

## Dependencies

- 引用：`user`、`context`、`record`、`dose`、`health-events`、`reminder`、
  `settings`（只读端口/门面）；`audit-log`（全局）。
- 被引用：`app.module` 注册（`/user` 路由树）；无其他模块消费其导出。

## Tests

`portability.controller.spec.ts`、`portability.service.spec.ts`。
