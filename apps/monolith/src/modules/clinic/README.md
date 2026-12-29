---
type: module-design
title: 门诊摘要
description: 给医生看的去标识门诊摘要：预览、分享、PDF 导出。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-clinic
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# clinic

给医生看的去标识门诊摘要：预览、分享、PDF 导出。仪表盘归 `reports`，AI 周期摘要归 `summary`，事件回顾归 `reviews`。

## 边界

- 管：摘要组装、分享授权、PDF 渲染与异步导出。
- 不管：报告仪表盘（`reports`）、AI 周期摘要（`summary`）、事件回顾（`reviews`）。事件回顾事实经 `reviews` barrel 只读接入。

分享可达性：未撤销且未过期。明文 token 只在创建时返回一次。

## 接口

挂在 `/api/v1/user/clinic`。

- `POST preview` / `POST preview/pdf`
- `POST share` / `GET shares` / `DELETE shares/:shareId`
- `GET shared/:token` / `GET shared/:token/pdf`（公开）
- `POST export/async` / `GET export/status/:jobId`

## Dependencies

- 引用：`reviews`（事件回顾）、`record`、`context`、`product`
- Barrel 导出：`ClinicSummaryService`、`ShareService`
