---
type: module-design
title: 药品库存与减量计划
description: 当前用药库存、减量计划阶段与按月剂量历史聚合。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-meds
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# meds

## 模块意图

用药扩展数据（issue #96）：为导入的泡罩板、药品卡、减量时间线与剂量历史月历提供
库存、减量阶段与月度剂量聚合。用药名称与归属读 `context` 的已发布读端口，
剂量日志读 `dose` 的 reader port（ADR-0009），不跨模块写表。

## 边界

- 管:`/api/v1/meds` 库存、减量计划与月度剂量历史。
- 不管:当前用药增删改（`context`）；服药日志写入（`dose`）；提醒计划（`reminder`）。

## 契约

| operationId      | 端点                                | 说明                                               |
| ---------------- | ----------------------------------- | -------------------------------------------------- |
| `listStock`      | `GET /api/v1/meds/stock`            | 当前用药列表 + 库存（无库存行返回 null，不伪造）   |
| `saveStock`      | `PUT /api/v1/meds/stock/{medId}`    | 整体替换库存 / 总量 / 补货日                       |
| `deleteStock`    | `DELETE /api/v1/meds/stock/{medId}` | 清除库存记录（204）                                |
| `getTaper`       | `GET /api/v1/meds/taper/{medId}`    | 减量阶段；未配置返回空 `phases` 与 null 起点       |
| `saveTaper`      | `PUT /api/v1/meds/taper/{medId}`    | 整体替换减量计划（`startDate` + 1–20 阶段）        |
| `deleteTaper`    | `DELETE /api/v1/meds/taper/{medId}` | 删除减量计划（204）                                |
| `getDoseHistory` | `GET /api/v1/meds/history?month=`   | 按月聚合每日 taken/skipped/missed/planned 与依从率 |

阶段字段:`{dose, unit, days?}`；`days=null` 表示持续/未指定，后续阶段日期为 null。
阶段日期区间由 `startDate` 顺序推导。药品不存在或属于他人统一 404；
库存 `stock <= total`；没有剂量日志的日期不出现在 `days`；`adherence` 在无到期剂量时为 null。

## 内部结构（四层，ADR-0024）

- `domain/meds/` — 常量、阶段解析/日期推导、月度历史聚合、`Meds` 端口。
- `application/services/med-lookup.ts` — 经 `IUserContextReader` 校验药品归属。
- `application/use_cases/` — stock/taper/history 用例；history 经 `DoseLogEntryReaderPort`。
- `application/read_models/` — wire 形状投影。
- `adapters/http/` — controller + zod DTO（响应 schema 注册）。
- `infrastructure/persistence/` — `PrismaMeds`（JSONB 阶段与库存 upsert）。

## 测试承接

`domain/meds/meds.spec.ts` 与 `test/e2e/meds/meds.e2e-spec.ts`
（CRUD、跨用户 404、范围/上限校验与领域边界）。
