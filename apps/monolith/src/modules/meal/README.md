---
type: module-design
title: 餐食分析
description: 餐食照片的多模态分析管线、队列回收与分析资源 HTTP。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-meal
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# meal

餐食照片的多模态分析管线、队列回收与分析资源 HTTP。
日报 CRUD 归 `record`；分析结论通过本模块读取。

## 边界

- 管：分析入队、视觉调用、条件写回、过期回收、`GET/POST` 分析资源。
- 不管：日报 CRUD（`record`）、对象存储与 LLM 基础设施（common）。

## 接口

挂在 `/api/v1/user/meal`。

- `GET :recordId` — 该餐食记录的分析资源
- `POST :recordId/analyze` — 重新入队分析

## Dependencies

- 引用：Prisma、LlmRuntime/LlmCommon、Storage
- 被引用：`record`（入队端口）、`common/queue`（sweeper）
- Barrel 导出：`MealAnalysisJobs`、`MealAnalysisSweeperService`、
  `parseMealRecordPayload` 与餐食 payload 写路径函数
