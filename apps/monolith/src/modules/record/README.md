---
type: module-design
title: 日报写模型
description: 用户每日健康记录的核心写模型：记录 CRUD 与"照片/文本 → AI 候选"。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-04T00:00:00Z'
x-lucent-id: mod-record
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# record

## 模块意图

用户每日健康记录(日报)的核心写模型:记录 CRUD,以及"照片/文本 → AI 候选"。
餐食分析归 `meal`。它是 suggestion、analysis、reports 等
下游消费方的主要信号源。

## 边界

- 管:日报 CRUD 与 `daily-record.changed` 事件、候选生成、记录图片直传凭证、
  症状目录(静态参考数据)、睡眠分期结构校验。餐食写入仍清洗菜名并经 `meal`
  入队分析。
- 不管:健康事件数据(经 `EventsOwnershipService` 只读,events
  模块);活动记录的 GPS 轨迹(trail 模块,经 `DailyRecordReaderPort` 校验活动记录);
  对象存储与 LLM 基础设施(common);建议/分析的下游逻辑。

## 餐食记录

餐食分析管线归 `meal`。本模块写入时清洗菜名并经 `meal` barrel 入队；
日报详情只返回 `{ dishes }`，完整分析走 `GET /api/v1/user/meal/:recordId`。
列表/聚合仍读投影列（`meal_analysis_status` / `meal_headline` /
`meal_calorie_min|max|bucket` / `meal_analysis_failure_reason`）。

## 睡眠分期(`payload.sleepStages`)

睡眠记录的 payload 可选携带 `sleepStages: [{ stage, startAt, endAt }]`:
`stage` 词表为 `awake | rem | light | deep`,`startAt`/`endAt` 为合法时间且
结束晚于开始;数组必须按时间升序、互不重叠,最多 `SLEEP_STAGES_MAX_COUNT`
(200) 段;记录带 `startedAt`/`endedAt` 时每段必须落在整段睡眠区间内。
旧记录没有该键保持合法(`parseSleepStages` 返回 `null`,视为未知,不生成假分期);
库内坏分期数据读取时同样降级为 `null`。payload 随详情读与 `DailyRecordFact`
原样暴露,解析函数经 barrel 导出。

## 范围趋势聚合（`GET /record/trends`）

- 查询参数:`date`(锚点日期 `YYYY-MM-DD`,窗口终点)与可选 `period`(`week`=7 天 /
  `month`=30 天,默认 `week`);同时返回紧邻的等长上一窗口统计。仅返回当前用户
  未软删记录,客户端按 `userId` 隔离。
- 口径(纯领域 `domain/record/trend.ts`):逐日空档 `recorded=false,value=null`
  不补 0;饮水只汇总 `unit=ml` 的非负数值,只有 cup/times 记录的天仍计为已记录但
  `value=null`;睡眠优先累加 `payload.durationMinutes` 换算小时,缺失时回退数值
  `value`;其余 kind(含 vital/mood/symptom/meal/activity/note)按条数聚合。`mean`
  只取有数值的已记录天,`delta = mean - previousMean`,任一窗口无可均值天则为 `null`。
- 返回按固定类别顺序覆盖全部 8 个 `RecordKind`;读侧经 `Records.listTrendRows`
  只取 `kind/occurredAt/value/unit/payload` 最小投影,不再逐日 N+1 请求。

## 依赖方向

- imports:`ConfigModule`、`PrismaModule`、`LlmRuntimeModule`、`StorageModule`、
  `LlmCommonModule`(common barrel)、`EventsModule`、`MealModule`。
- 被引用:exports `DailyRecordsService`、`DailyRecordCandidatesService`、
  `DailyRecordReaderPort` 与 `parseMoodScore` / `moodLabelForScore` /
  `parseSleepStages` / 睡眠分期常量；barrel 消费方
  `assistant`、`reports`、`analysis`、`suggestion`。

## 内部结构（四层，ADR-0024）

- `domain/record/` — `DailyRecord` 聚合根（归属判定、payload 形状不变量）、
  `record-kind.ts`（领域 kind 词表，与 Prisma enum 逐字一致）、`occurred-at.ts`
  （日期值对象）、`record-row.ts`（行投影）、`records.ts`（写侧仓储端口）、
  `mood-score.ts`（情绪 1–5 分唯一解析：只读结构化 `payload.moodLevel` /
  `payload.moodLabel` 与数字 `value`，不读 `title`）、`sleep-stages.ts`
  （分期词表、校验与 `parseSleepStages`）、`trend.ts`（范围趋势逐日聚合、空档与 Δ）。
- `application/use_cases/` — `create-record` / `update-record` / `delete-record` /
  `get-record` / `list-records` / `get-summary` / `get-trends` / `generate-candidates`。
- `application/services/` — 用例共用编排：`record-write-effects`（入队 + 缓存失效）、
  `record-ownership`（归属）、`meal-payload`（菜名清洗与热列投影）、
  `candidate-copy`（候选多语言文案）、`records-facade.service`（跨模块门面）。
- `application/ports/` — 出站/读侧端口：`records-query`（ADR-0009 reader port）、
  `record-change-events`、`candidate-generator`、`candidate-contract`
  （zod 契约，adapters 反向引用）。
- `application/read_models/` — `record-list`（wire 形状）、`record-item`（行 → 条目投影）、
  `record-fact`（跨模块事实投影）。
- `adapters/http/` — `record.controller.ts` + `dto/`（zod，无 `.dto` 后缀）
  - `image-upload.service.ts` + `symptom-catalog.service.ts`。
- `infrastructure/persistence/` — `records`（`PrismaRecords`）、
  `record-queries`（reader port）、`record-mapper`。
- `infrastructure/llm/` — `candidate-generator` + `candidate-generator-binding`。

## 依赖方向（四层）

- `domain/**` 只 import 同 `domain/` 树内的文件（`ddd-domain-purity`）；
  需要外部类型时把类型定义在 domain 内。
- `application/**` 不 import 任何模块的 `infrastructure|adapters`，也不直连 Prisma；
  需要传输形状时定义在 `application/ports/` 或 `application/services/write-input.ts`，
  由 adapter 反向引用。
- 跨模块只经根 barrel；`suggestion` / `reports` / `analysis` / `assistant`
  取 `DailyRecordReaderPort` / `DailyRecordFact` /
  `DailyRecordsService` / `DailyRecordCandidatesService`。
- 餐食分析端口与 payload 辅助函数从 `meal` barrel 取。

## 测试承接

`adapters/http/record.controller.spec.ts`、
`domain/record/trend.spec.ts`（范围聚合、空档、饮水/睡眠口径与 Δ）、
`domain/record/sleep-stages.spec.ts`（分期校验、上限与坏数据降级）、
`infrastructure/persistence/legacy-repository.spec.ts`、
`infrastructure/llm/*.spec.ts`、
`application/use_cases/record-use-cases.spec.ts`（创建/更新/删除的归属、校验、
附件替换与跨日失效）、`application/use_cases/get-trends.spec.ts`、
`application/services/*.spec.ts`、`test/e2e/record/record.e2e-spec.ts`。
餐食分析单测在 `meal`。
