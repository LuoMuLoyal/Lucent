---
title: 健康组件与后端逻辑搬运计划
---

# 健康组件与后端逻辑搬运计划

> 状态：**进行中**。2026-12-19 起草并更新。
> 关联 issue：Lucent #94（餐单计划）、#95（化验报告/参考区间）、#96（药品库存/泡罩/减量/历史）、#97（周期/症状/流量）；Luminous #42（待后端组件接入）、#43（新一批 UI 接入）。
> 不追求「一切皆插件」：组件仍进宿主 `ComponentRegistry`，按领域挂到官方 builtin 插件（health/meal/workout 或按领域新建包）独立挂闸。

## 原则与边界

- 只搬运 **MIT / Apache-2.0 / BSD** 源码；GPL / AGPL / 无许可证不复制（只读思路）。
- 每个 vendored 文件保留来源仓库、文件路径、commit、许可证与版权头；同步 `THIRD_PARTY_NOTICES.md` 与完整 MIT 许可文本。
- 组件缺数据时保持隐藏/不可用，不伪造健康数据；后端字段缺失时旧记录按未知处理。
- 数据落点固定：Lucent Prisma/Postgres 是服务端事实源；Luminous 结构化健康数据存 Drift（原生 SQLCipher），写失败进 `pending_sync_queue`，`hive_ce` KV 只放偏好/轻量状态。**Drift/Hive 相关源码可以搬**：表结构、DAO、查询、事务与纯数据逻辑可接进现有 Drift/SQLCipher；只替换对方整套数据库初始化和引擎选择，不照搬其独立 DB 文件/同步队列布局。
- 新功能默认走「Lucent 新模块/表或扩展字段 + OpenAPI 契约 → Luminous domain 模型 + Drift 表/DAO + cache-first repository + pending-sync」；只在前端临时预览的组件用受控 props + fixture 出截图，不对外假装已持久化。
- 餐食/营养/运动公式都是 wellness 估算，不作为医疗建议；新增阈值或公式需带边界与单测。
- 后端既有 `reminder` 通知调度、`dose` 槽位幂等、`reports` 依从汇总、Luminous `reminder_notification_planner` 与 `health_record_mapper` 已覆盖的部分不重复造。

## 一、待搬运的后端/数据聚合逻辑

### P1 — 健康会话聚合与睡眠指标

来源：My-Workouts（MIT © 2026 Chathushka Imasara，`32ea39b`）、Open Wearables（MIT © 2025 Momentum，`8211379`）。

- My-Workouts `lib/data/health_sync_service.dart`：抽离 `aggregateSessionMetrics`（区间样本时间加权重叠、24 点心率降采样、重叠运动区间合并算 active minutes、步数/kcal 阈值兜底、watch workout 提取）。重写为纯 Dart DTO helper，落 `health_data`；对应结果可写 Lucent `record` 活动 payload。
- Open Wearables `backend/app/utils/sleep_stages.py`（阶段裁剪、连续清醒段累计、>5 分钟觉醒计数）、`backend/app/services/sleep_naps.py`（小睡分类规则）、`backend/app/services/summaries_service.py` 的睡眠/活动/心率区间汇总规则：只搬纯规则，不搬 FastAPI/SQLAlchemy/DB。
- Open Wearables `backend/app/utils/units.py` 的单位枚举/别名/十进制精确换算：TS 版本适合 Lucent 入库归一化；Dart 侧现有 `units_converter` 已覆盖常用场景，不重复。

### P2 — 运动分析域（若做运动计划/训练记录）

- My-Workouts `lib/state/workout_state.dart`（Epley 1RM/PR、按周几排程、打卡统计）与 `lib/models/workout_models.dart`；PulseFit（MIT，`3b4282f`）`workout_data.dart`（训练量、7 日容量、动作历史）——抽象为 Luminous 新 workout domain，不复用 ChangeNotifier/Hive/Firebase 胶水。
- Lucent 侧只在需要跨设备/报表聚合时新增类型化表或投影；不要搬对方 Drift/Firestore/Supabase 模型。

### P2 — 周营养统计口径

Caloris `health_statistics_service.dart`：周均只按有记录的天数求平均（不把缺测日补 0）、达标天数、体重首尾变化、高频食物。规则可落到 Lucent `reports`/`analysis` 聚合或 Luminous review 组件。

### 复用/跳过

- 不搬提醒通知调度（已有 `reminder_notification_planner`/BullMQ）、Firestore/Supabase/Cloud Functions、Medplum FHIR 预约/排班、健康平台商业评分。Drift/Hive 类本地存储源码可搬其表/DAO/查询/纯逻辑并接入现有 Drift+SQLCipher / `hive_ce` KV，不照搬对方整套 DB 引擎与初始化。
- 不搬 GPL/AGPL/无许可证项目（wger、OpenFoodFacts server、fasten-onprem、Mealie、OpenNutriTracker 等）。

## 二、数据层与后端配合口径

| 数据类别                                                 | Lucent                                                                    | Luminous                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 餐单/饮食计划摘要（#94）                                 | 扩展记录/报告 payload 或新模型 + 接口                                     | Drift 缓存 + repository + meal 组件                        |
| 化验单/指标结果/参考区间（Cura、health_tracker_reports） | 新增 `labs` 模块/Prisma 表 + REST/OpenAPI（报告、结果、参考区间、时间线） | 新 domain 模型 + Drift 表/DAO + cache-first + pending-sync |
| 药品库存/泡罩/减量计划/历史月历（medication-tracker）    | 扩展 `context`/`medicine` 当前用药与计划字段或新表 + 接口                 | Drift 本地表 + sync handler + 现有 medicine 页面           |
| 周期/症状/流量（period tracker）                         | 新周期模块或 `context` 扩展 + 隐私边界                                    | Drift 表 + 同步                                            |
| 习惯打卡（mhabit，可选）                                 | 如做，新增轻量习惯模型                                                    | Drift 表 + 同步                                            |
| 已有体重/睡眠/活动记录（FITNS 体重趋势、睡眠摘要卡）     | 复用现有 DailyRecord 读取/投影                                            | 现有 Drift 缓存 + repository                               |

## 三、待接入的新 UI 组件（源码已 vendored，待数据/接线）

### 复用现有记录数据（可先接线）

- FITNS `weight_trend_card.dart` + `insights.dart` → `vitals.weight_trend`（需 ≥2 次称重数据）。
- FITNS `sleep_card.dart` → `sleep.summary_card`（昨夜时长 + 周均 + 自动追踪状态）。

### 1) Tarun-032/Cura（Apache-2.0，© 2026 Tarun-032，`b417455`）→ Lucent #95

- 化验/指标趋势带：`lab.trend_band`（record / review）；数据为结构化 `TrendSeries` + `DocumentResult{label,value,unit,range,labFlag}`。
- 化验结果行：`lab.result_rows` / `records.document_row`（record / review）。
- 文档时间线：`timeline.documents`。
- 许可证：仓库有 NOTICE，任何 vendored 代码必须同步 NOTICE；保留 Apache-2.0 NOTICE。

### 2) DevMostafaHegazy/medication-tracker（MIT，© 2026 Mostafa Hegazy，`9e8c23d`）→ Lucent #96

- 泡罩板/库存可视化：`medicine.blister_strip`（medicine/today），数据 7 槽 `BlisterSlot{id,name?,accent?,isFilled}`。
- 减量计划时间线：`dose.taper_timeline`（medicine），需要 taper phases。
- 剂量历史月历：`dose.history_calendar`（medicine/review）。
- 带库存余量的药品卡：`medicine.card`（尚未 vendored），纯 props 化后可用。
- 可选高成本：`day_arc.dart`（实时剂量弧）、notice 内容卡，先不列入首批。

### 3) mandarnilange/health_tracker_reports（MIT，© 2025 Mandar Nilange，`146409e`）→ Lucent #95

- 化验指标卡：`lab.biomarker_card`（正常/偏高/偏低 badge + 实测值 + 参考区间 chip）。
- 生命体征趋势图：`vitals.trend_chart`（血压双线/参考带/状态点/Avg-Min-Max）。
- 跨报告对比表：`lab.comparison_table`（值/变化百分比/箭头/状态 chip）。
- 可顺带：`trend_indicator.dart`、`vital_input_field.dart` 作为小 primitive。

### 4) photosunthesis/awesome-period-tracker（BSD-3-Clause，© 2025 Sun Adriann Envidiado，`25a8692`）→ Lucent #97

- 周期日历：`cycle.calendar`（经期/易孕/亲密标记，预测透明度）。
- 症状 chip / 流量选择：`cycle.symptom_chips`、`cycle.flow_picker`。
- 周期阶段卡：`cycle.phase_cards`（尚未 vendored；数据：周期日/阶段/距离下次经期/易孕期）。
- 需保留 BSD-3 版权、许可与免责声明，且确认不依赖其 RapidAPI/Gemini 预测逻辑。

### 5) 餐单摘要 → Lucent #94

- `meal_plan_summary_card.dart`（已 vendored）→ 待 #94 数据后注册为 `meal.plan_summary`。

### 6) 可选补充（视产品优先级）

- **Yigtwxx/WaterPulse**（MIT，© 2025 Yiğit ERDOĞAN，`d0388ee`）：`water_progress_bar.dart` → `water.drop_gauge`（已有饮水 tile/ring，优先级低）。
- **FriesI23/mhabit**（Apache-2.0，© 2023 Fries_I23，`4fa1ec3`）：`habit_progress_indicator.dart` → `habit.progress_ring`；热力图因依赖 `simple_heatmap_calendar` + provider 且与 DoseWise 重叠，不搬。

### 明确不搬 / 空白

- 心情/心理健康：没有找到许可证干净、独立可搬的心情选择/图表组件；`star_book` 依赖商业 `syncfusion_flutter_charts`，AuraCare/tracking_app 强绑 Firebase/Gemini/RevenueCat/Bloc，只做只读参考。
- 症状追踪：没有独立 MIT/Apache 组件，优先复用周期应用与 Cura/FITNS 的列表行模式。
- 拒绝 GPL/AGPL/无许可证：OpenNutriTracker、Hidroly、Menstrudel、Habo、InlitX/streak、CikeSeven/jotsy、SuperDaveOrg/Nexpill、flowlytics，以及无许可证的 period-tracker-web-app、HabitNow、Flutter_Health-Management-App。

## 四、待实现的后端 issue

| Lucent issue | 后端能力                                     | 解锁组件                                                                                                                                              |
| ------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| #94          | 餐单/饮食计划摘要数据                        | `meal.plan_summary`                                                                                                                                   |
| #95          | 化验报告/结果/参考区间/时间线（`labs` 模块） | `lab.trend_band`、`lab.result_rows`、`records.document_row`、`timeline.documents`、`lab.biomarker_card`、`vitals.trend_chart`、`lab.comparison_table` |
| #96          | 药品库存/泡罩/减量计划/历史月历              | `medicine.blister_strip`、`dose.taper_timeline`、`dose.history_calendar`、`medicine.card`                                                             |
| #97          | 周期/症状/流量                               | `cycle.calendar`、`cycle.symptom_chips`、`cycle.flow_picker`、`cycle.phase_cards`                                                                     |

客户端接入统一走 Luminous #42/#43：契约同步 → provider/adapter → catalog + 对应领域插件清单（现有
`health-kit` / `meal-kit` / `workout-kit`，化验/用药/周期按领域新建内置插件）→ ARB/测试/截图 fixture →
`THIRD_PARTY_NOTICES` 与迁移日志。

## 五、执行顺序

1. **#94 餐单摘要**：Lucent 后端 → meal-kit 接入 `meal.plan_summary` 与截图。
2. **#95 化验**：Lucent `labs` 模块/表/接口 → Luminous Drift/DAO/sync → 接线 Cura 与 health_tracker_reports 组件并新建化验领域插件。
3. **#96 用药库存/泡罩/减量/历史**：后端字段或新表 + 接口 → Luminous Drift/sync + 现有 medicine 页面接线。
4. **#97 周期/症状/流量**：新模块/隐私边界 → 后端 + Luminous Drift/sync → 接线周期组件并补 `cycle.phase_cards`。
5. **P1/P2 纯逻辑**：健康会话聚合/睡眠指标、运动分析域、周营养统计口径按优先级另立切片。
6. **FITNS 体重趋势/睡眠摘要卡**：复用现有记录数据接入并归入对应内置插件。
7. **可选组件**：WaterPulse / mhabit 按产品优先级决定是否搬运。

## 六、验收（每切片）

- 源码/算法有来源头与 `THIRD_PARTY_NOTICES` 登记；无 GPL/AGPL/无许可代码。
- 纯逻辑有单测（含 DST/空数据/旧数据/越界/跨用户隔离等边界）。
- 组件按所属插件独立挂闸：关闭插件后不注册、不进默认布局；启用后可选并出对应 `plugins/<plugin-id>` 截图。
- `flutter analyze`、相关测试与 Lucent typecheck/lint/契约导出通过。
