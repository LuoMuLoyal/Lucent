---
type: module-design
title: 习惯打卡
description: 轻量习惯与每日打卡次数（目标次数、日期区间查询）。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-id: mod-habit
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# habit

轻量习惯打卡上下文：习惯名称、每日目标次数、启用态与按日期打卡次数，供
`habit.progress_ring` 组件展示与打卡。仅本人数据，跨用户 404。

## 契约

| operationId          | 端点                                              | 说明                            |
| -------------------- | ------------------------------------------------- | ------------------------------- |
| `listHabits`         | `GET /api/v1/habits?active=&limit=`               | 本人习惯列表，上限 100          |
| `createHabit`        | `POST /api/v1/habits`                             | 新建习惯（名称 ≤80、目标 1–50） |
| `getHabit`           | `GET /api/v1/habits/{id}`                         | 本人习惯；他人/不存在 404       |
| `updateHabit`        | `PATCH /api/v1/habits/{id}`                       | 修改名称/目标/启用态            |
| `deleteHabit`        | `DELETE /api/v1/habits/{id}`                      | 删除习惯并级联打卡              |
| `listHabitCheckins`  | `GET /api/v1/habits/checkins?from&to&limit=`      | 日期范围打卡记录，跨度 ≤366 天  |
| `saveHabitCheckin`   | `PUT /api/v1/habits/{habitId}/checkins/{date}`    | 设置某日次数（0 归零删除）      |
| `deleteHabitCheckin` | `DELETE /api/v1/habits/{habitId}/checkins/{date}` | 删除某日打卡                    |

## 测试承接

`test/e2e/habit/habit.e2e-spec.ts`（CRUD、跨用户 404、打卡 upsert/归零/范围校验）。
