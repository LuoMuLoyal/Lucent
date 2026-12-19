---
type: module-design
title: 周期事件
description: 经期/症状/亲密/易孕周期事件 CRUD 与按月范围查询（仅本人隐私数据）。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-cycle
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# cycle

## 模块意图

周期/症状/流量事件（issue #97）：为导入的周期日历、症状 chip 与流量选择器提供
用户私有的周期事件读写。接口只返回建表字段，不暴露预测算法或第三方服务结果。

## 边界

- 管:`/api/v1/cycle` 事件 CRUD 与日期范围查询；仅本人数据，跨用户 404。
- 不管:预测/易孕期计算（客户端预测值需显式 `predicted` 标记）；通用每日症状记录
  （`record` 模块的 symptom 记录）。

## 契约

| operationId   | 端点                        | 说明                                                             |
| ------------- | --------------------------- | ---------------------------------------------------------------- |
| `listCycle`   | `GET /api/v1/cycle`         | 日期范围查询（`from`/`to` 必填，跨期 ≤366 天，`limit` 上限 200） |
| `createCycle` | `POST /api/v1/cycle`        | 新建事件                                                         |
| `getCycle`    | `GET /api/v1/cycle/{id}`    | 读取本人事件；他人或不存在 404                                   |
| `updateCycle` | `PATCH /api/v1/cycle/{id}`  | 修改事件                                                         |
| `deleteCycle` | `DELETE /api/v1/cycle/{id}` | 删除事件                                                         |

字段:`date`（YYYY-MM-DD）、`type`（`period|symptoms|intimacy|fertile`）、
`flow?`（`none|light|medium|heavy`）、`symptoms?`（去重后最多 20 个短标签）、
`predicted`/`uncertain`（区分预测与不确定）。旧/坏 JSONB 症状读为空数组。

## 内部结构（四层，ADR-0024）

- `domain/cycle/` — 常量、类型/范围/症状归一化、`Cycles` 端口。
- `application/use_cases/` — list/get/create/update/delete。
- `application/read_models/` — wire 投影。
- `adapters/http/` — controller + zod DTO（响应 schema 注册）。
- `infrastructure/persistence/` — `PrismaCycles`。

## 测试承接

`domain/cycle/cycle.spec.ts` 与 `test/e2e/cycle/cycle.e2e-spec.ts`
（CRUD、跨用户 404、范围/上限校验与领域边界）。
