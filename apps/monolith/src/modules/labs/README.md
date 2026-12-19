---
type: module-design
title: 化验报告与指标
description: 化验报告、结构化指标结果（数值/文本、参考区间、标记）与趋势/时间线查询。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-labs
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# labs

## 模块意图

化验报告与指标结果上下文（issues #95）：支持报告与结果的创建/替换/删除、
按日期范围列出时间线、按指标名聚合跨报告趋势，供 Cura 与
health_tracker_reports 导入组件消费。

## 边界

- 管:`/api/v1/labs` 报告 CRUD（结果随报告嵌套整体替换）与 `/api/v1/labs/trends` 趋势。
- 不管:即时生命体征采集/健康平台同步（`health_data`/`record`）；设备端 OCR。

## 契约

| operationId     | 端点                                         | 说明                                             |
| --------------- | -------------------------------------------- | ------------------------------------------------ |
| `listLabs`      | `GET /api/v1/labs?from&to&limit`             | 本人报告摘要（时间线），`limit` 默认 20、上限 50 |
| `createLab`     | `POST /api/v1/labs`                          | 新建报告，可带最多 200 条 `results`              |
| `getLab`        | `GET /api/v1/labs/{id}`                      | 读取报告与结果；他人或不存在 404                 |
| `updateLab`     | `PATCH /api/v1/labs/{id}`                    | 修改报告字段；传入 `results` 时原子替换全部结果  |
| `deleteLab`     | `DELETE /api/v1/labs/{id}`                   | 删除报告（级联结果）                             |
| `listLabTrends` | `GET /api/v1/labs/trends?from&to&name&limit` | 按指标名聚合的数值序列（含 delta/deltaPct）      |

结果字段:`name`、`value?`、`text?`、`unit?`、`low?`/`high?`（成对）、
`rangeText?`、`flag?`、`position?`。`value` 与 `text` 至少一项；`flag` 未给时按
`value` 与参考区间推导（low/high/normal/unknown），无范围/定性结果保持 `unknown`，
不伪造。同一份报告的结果按 `position` 升序返回。趋势仅聚合数值结果，按报告日期升序。

## 内部结构（四层，ADR-0024）

- `domain/labs/` — 常量、`resolveLabFlag`、`buildLabTrends`、`Labs` 端口。
- `application/use_cases/` — list/get/create/update/delete/trends。
- `application/read_models/` — wire 投影。
- `adapters/http/` — controller + zod DTO（响应 schema 注册）。
- `infrastructure/persistence/` — `PrismaLabs`（嵌套结果事务替换 + 趋势查询）。

## 测试承接

`domain/labs/labs.spec.ts` 与 `test/e2e/labs/labs.e2e-spec.ts`
（CRUD、跨用户 404、范围/上限校验与领域边界）。
