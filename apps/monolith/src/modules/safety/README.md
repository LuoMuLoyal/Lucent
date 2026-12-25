---
type: module-design
title: 用药安全
description: 当前用药组合的风险判定与用药全景。目录事实来自 medicines，本模块不持有药品知识表。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-safety
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# safety

当前用药组合的风险判定与用药全景。药品知识仍归 `medicines`；本模块只消费目录读模型、成分归一和图查询。

## 边界

- 管：`RiskAssessment` 聚合、静态/LLM 风险检查、加药前预检、用药全景、风险刷新队列。
- 不管：药品搜索/详情/识别/安全贴士（`medicines`）；病程回顾（`reports` 只读本模块的 `MedicineRiskCheckService`）。

聚合根：`RiskAssessment`（`domain/safety/`，一次请求一次评估，完成后不可改写）。两条真不变量：静态评估的分数必须由 findings 派生；覆盖恒等式 `currentMedicineCount === checkedMedicineCount + coverageIssues.length`。

写路径唯一：聚合经 `RiskAssessmentStore` 落库。`MEDICINE_RISK_RECORDS` 只读。

领域事件：`risk-assessment.completed`。`check-risk` 落库后发布，当前无订阅者。

## 接口

挂在 `/api/v1/safety`，不在 `/user` 前缀下。需要登录，`userId` 只从 token 取。

- `GET /api/v1/safety` — 最近一次 static 与 llm 记录
- `POST /api/v1/safety` — 跑一次检查；`candidate` 预检仅支持 static，不落库
- `GET /api/v1/safety/overview` — 当前用药组合的描述（重复成分、来源分组），不含风险等级

交互类 finding 会带 `mechanism`：图证据说明冲突经哪个酶/靶点/转运体发生。机制是增强不是阻塞。

用药全景的两个聚合是纯函数：`duplicates` 按成分键分组，`sourceOverlaps` 按健康事件分组。`totalMedicines` 与 `resolvableMedicines` 都要给。

## Dependencies

- 引用：`medicines`（详情读模型、成分归一、图查询）、LlmRuntime/LlmCommon、Prisma、cache
- 被引用：`reports`（event-review 只读 `redFlags`）
- Barrel 导出：`MedicineRiskCheckService`
