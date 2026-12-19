---
type: module-design
title: 餐单计划
description: 轻量餐单/饮食计划摘要：标题、目标、热量、宏量、周期、启用态与当前进度。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-plan
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# plan

## 模块意图

餐单/饮食计划摘要数据（issues #94）。为导入的 `meal.plan_summary` 卡片提供
可创建、启用、停用与删除的轻量计划；它不替代每日记录，也不与餐食分析强绑定。

## 边界

- 管:`/api/v1/plans` 计划 CRUD、按启用态过滤、单启用计划切换（启用一个自动停用本人其它计划）。
- 不管:每日记录与餐食分析（`record` 模块）；计划模板/官方目录暂不内置。

## 契约

| operationId  | 端点                        | 说明                                           |
| ------------ | --------------------------- | ---------------------------------------------- |
| `listPlans`  | `GET /api/v1/plans`         | 本人计划列表（`active` 过滤、`limit` 上限 50） |
| `createPlan` | `POST /api/v1/plans`        | 新建计划                                       |
| `getPlan`    | `GET /api/v1/plans/{id}`    | 读取本人计划；他人或不存在 404                 |
| `updatePlan` | `PATCH /api/v1/plans/{id}`  | 修改计划/切换启用态                            |
| `deletePlan` | `DELETE /api/v1/plans/{id}` | 删除计划                                       |

字段:`title`、`goal?`、`subtitle?`、`calories`、`days`、`mealsPerDay`、
`proteinG?`、`carbsG?`、`fatG?`、`tags?`、`difficulty?`、`active`、`day`。
`day` 必须在 1..`days` 内；`active=true` 时同用户其它计划自动置为 `false`。
旧数据/缺失的可选字段返回 `null`，标签缺失返回 `[]`，不伪造默认值。

## 内部结构（四层，ADR-0024）

- `domain/plan/` — 常量、`parsePlanTags`/`isValidPlanDay`、`Plans` 端口。
- `application/use_cases/` — list/get/create/update/delete。
- `application/read_models/` — wire 形状投影。
- `adapters/http/` — controller + zod DTO（响应 schema 注册）。
- `infrastructure/persistence/` — `PrismaPlans`（单启用事务切换）。

## 测试承接

`domain/plan/plan.spec.ts` 与 `test/e2e/plan/plan.e2e-spec.ts`
（CRUD、跨用户 404、范围/上限校验与领域边界）。
