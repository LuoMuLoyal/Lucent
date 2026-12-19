---
type: module-design
title: 运动轨迹
description: 活动记录的 GPS 轨迹读写：独立存储点数组、按记录替换/删除、按记录日期范围列摘要。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-19T00:00:00Z'
x-lucent-id: mod-trail
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# trail

## 模块意图

运动轨迹上下文：为 `activity` 日报记录保存可选 GPS 轨迹并读取，避免大数组进入
通用 `records.payload`。一条活动记录最多一条轨迹（Prisma `Trail`，表 `trails`，
`record_id` 唯一），点数组以紧凑 JSONB 保存。

## 边界

- 管:`/api/v1/trails` 轨迹读写与日期范围摘要查询；点校验、上限、归属隔离。
- 不管:活动记录本身的 CRUD（`record` 模块）；轨迹与记录的归属/类型校验经
  `record` barrel 导出的 `DailyRecordReaderPort`（ADR-0009）只读判断。

## 契约

| operationId   | 端点                               | 说明                                                           |
| ------------- | ---------------------------------- | -------------------------------------------------------------- |
| `listTrails`  | `GET /api/v1/trails?from&to&limit` | 本人活动记录的轨迹摘要（不含点数组），`limit` 默认 20、上限 50 |
| `getTrail`    | `GET /api/v1/trails/{recordId}`    | 读取某条活动记录的完整轨迹                                     |
| `saveTrail`   | `PUT /api/v1/trails/{recordId}`    | 整体替换轨迹（不存在则创建）                                   |
| `deleteTrail` | `DELETE /api/v1/trails/{recordId}` | 删除轨迹（幂等 204）                                           |

点模型:`{ lat, lng, timestamp, altitudeM, speedMps }`。校验:`lat` ∈ [-90, 90]、
`lng` ∈ [-180, 180]、`timestamp` 为带时区的 ISO 8601 且按非递减排序、可选
`altitudeM` ∈ [-1000, 10000]、`speedMps` ∈ [0, 200]、单条轨迹 1–5000 个点；
缺失的可选字段归一为 `null`,不伪造。写入即整体替换。

归属与错误语义:记录不存在/已软删除/属于别人统一 `RESOURCE_NOT_FOUND`(404);
记录存在但不是 `activity` 返回 `VALIDATION_FAILED`(400);点或查询非法 400。
轨迹随记录/用户硬删除级联；记录软删除或改为非 `activity` 后轨迹经接口不可见
(读/写均先校验记录仍存在且为活动记录)。

## 依赖方向

- imports:`AuthModule`、`RecordModule`。
- 被引用:无(独立资源线,app.module 顶层注册,挂载在 `/api/v1/trails`)。
- 持久化实现 `PrismaTrails` 实现领域端口 `Trails`；应用层不直连 Prisma。

## 内部结构（四层，ADR-0024）

- `domain/trail/` — `trail.ts`(值对象、常量、`normalizeTrailPoints`)、
  `trails.ts`(`Trails` 仓储端口与 `TrailData`/`TrailSummary` 类型)。
- `application/use_cases/` — `save-trail` / `get-trail` / `delete-trail` / `list-trails`。
- `application/services/` — `trail-record-link`(经 `DailyRecordReaderPort` 校验
  活动记录归属与 kind)、`domain-failures`。
- `application/read_models/` — `trail`(领域数据 → wire 形状投影)。
- `adapters/http/` — `trail.controller.ts` + `dto/trail.ts`(zod,OpenAPI 响应 schema
  注册在 `registerResponseSchema`)。
- `infrastructure/persistence/` — `trails.ts`(`PrismaTrails`,JSONB 点数组读写、
  与 `records` 的日期范围摘要查询、坏数据降级为空点集并记告警)。

## 测试承接

`domain/trail/trail.spec.ts`、`application/use_cases/trail-use-cases.spec.ts`、
`adapters/http/trail.controller.spec.ts`、`test/e2e/trail/trail.e2e-spec.ts`
(替换/删除、跨用户 404、非法点与范围、limit 上限、软删除记录后不可见)。
