---
title: 插件慢迁移与外部 Flutter 功能借鉴
---

# 插件慢迁移与外部 Flutter 功能借鉴

> 状态：**待实施（慢迁）**。2026-12-17 起草。
> **其它文档不要链到本路径**；做完即删（AGENTS.md）。本文件自洽，不依赖仓外草稿。
>
> **执行裁决**
>
> 1. **不是「一切皆插件」**：registry 与官方样例已通；Today/Record/Medicine/Review 默认壳与核心业务仍是宿主编译代码。本计划只排**可拆且不伤产品面**的慢迁切片。
> 2. **外部应用禁止整仓搬 Dart**：AOT / 商店规则下插件不能下发可执行 `.dart`。借鉴 = 产品切片 + UX/领域模型，在宿主贡献面上**重写**为 builtin / declarative / server，不是 vendor 对方源码。
> 3. **优先 Flutter 且栈贴近 Luminous 的开源应用**：Riverpod + Drift/SQLite + go_router（或同等声明式路由）优先；纯 GetX / 无许可证 / GPL 进闭源产品线的只读思路。
> 4. **贡献天花板不变**：`contributes` = components（需宿主已有或新建 Descriptor）/ layoutTemplates / skills / connectors / rules（闸已有规则）/ tools（`plugin_*`，Lucent 执行）。schema 里 `components.render` / `settings` / `assets` 尚无完整加载器——**不能**靠包内 JSON 注册新 Dart Widget。新原生 Widget 必须先 PR 进宿主，再挂 builtin 开关。
> 5. **Marketplace / `.lpk` / 社区沙箱仍延期**；本计划不打开第三方可执行插件路径。
> 6. **本文件留在工作树、不提交**，直到某一迁移切片真正开工并需要用计划驱动提交为止（或按约定删除）。

---

## 一、现状锚点（已落地，勿重复造）

官方通路（2026-12-17 垂直切片）：

| 形态        | 插件 id                       | 贡献                       |
| ----------- | ----------------------------- | -------------------------- |
| builtin     | `luminous.safety-tip`         | `safety.tip_card` 注册闸   |
| builtin     | `luminous.ocr`                | 药盒离线 OCR 闸            |
| declarative | `luminous.medication-skill`   | SKILL.md → Lucent skills   |
| declarative | `luminous.notes-connector`    | connector 预设同步         |
| declarative | `luminous.today-focus-layout` | today 布局模板             |
| declarative | `luminous.lifestyle-rules`    | 规则包闸（宿主已编译规则） |
| server      | `luminous.health-ping-tool`   | `plugin_health_ping`       |

契约与路径（实施时以仓内源码为准）：

- 清单 schema：`Luminous/plugins/schemas/plugin.schema.json`
- 官方目录：`Luminous/plugins/index.json` + 各 `plugins/<id>/`
- Lucent：`/api/v1/plugins` directory/installs；`BundledIndex`；`ResolveDisabledRuleIds` / `ResolveEnabledPluginTools`
- 设置页：Settings → AI → Plugins（`settings_ui`，行副文案 `kind · v{version}`）
- 宿主组件目录仍在 feature catalogs：`today` / `record` / `medicine` / `review` 的 `presentation/components/catalog.dart`

三层外延能力（决定「能不能只靠插件」）：

1. **纯客户端 UI**（本地时钟类）→ 声明式/builtin 组件即可，不需要新 Lucent API。
2. **对方服务器上的数据/动作** → 自建 MCP + connector 预设；宿主 connector 权限是闸。
3. **紧绑 Lucent 官方模型**（服药记录、药库、布局票务等）→ 必须 Lucent 开 API/tool 或宿主 PR；单靠插件包不够。

---

## 二、宿主 → 插件慢迁 backlog

原则：先闸开关与声明式贡献，后抽 Descriptor；**默认布局与五 Tab 壳最后动**。

| 优先级         | 切片                                                         | 建议形态                                                    | 说明                                                                 |
| -------------- | ------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------- |
| P0             | 已有官方七插件                                               | —                                                           | 保持；只修回归与文档                                                 |
| P0             | 更多布局包（medicine 专注、review 精简、record 快记）        | declarative `layoutTemplates`                               | 与 `today-focus` 同路；零新 Widget，最便宜的慢迁                     |
| P0             | medicine 目录里已注册、默认布局未挂的 graph 等卡片           | builtin `components[]` 闸                                   | 仿 `safety-tip`：只做 enable，不搬实现                               |
| P1             | 用药依从性视图（taken/skipped/snoozed → 周/月比率）          | 宿主组件先 → builtin + 可选 layoutTemplates / rules / skill | 数据多在 dose/reminder；缺聚合。新 Widget 先进 review catalog 再挂闸 |
| P1             | 饮食注意 / food–drug（DrugBank 已有字段）                    | server tool 或 builtin 详情区块闸 + skill                   | 数据在 Lucent；插件只闸展示或暴露 `plugin_*`                         |
| P1             | 额外 skill 包（补药教练、依从解读）                          | declarative `skills`                                        | 无 UI，扩展 medication-skill 模式                                    |
| P2             | 剩余药量 / 补药提醒                                          | 宿主库存模型先 → builtin + rules                            | 插件不能单独加 stock schema                                          |
| P2             | 条码扫码入库（相对 OCR 的确定性路径）                        | builtin（扫码入口闸）                                       | 类似 OCR：宿主实现，插件只 enable                                    |
| P2             | 检验指标结构化趋势                                           | builtin review 组件 + Lucent 模型                           | 最大空白；插件化只覆盖「可选组件上架」                               |
| P3             | sleep「插件」                                                | 仅 layout / review 配置                                     | 无独立 `sleep.*` 组件，只有 `ReviewDataKind.sleep`                   |
| P3             | 默认 today/record/medicine 布局拆为可关布局包                | declarative `layoutTemplates`                               | disable 不回写（沿用 today-focus）                                   |
| P3             | 更多 lifestyle / 安全 / 低库存规则包                         | declarative `rules`                                         | 仅闸已编译 `ruleIds`                                                 |
| 不做（本计划） | 核心 reminder 调度、dose CRUD、risk engine、药盒引擎拆出进程 | —                                                           | 仍宿主；至多日后 server tools                                        |
| 不做（本计划） | 社区 Marketplace、下载可执行 Dart                            | —                                                           | 延期                                                                 |

验收（每个切片独立）：

- 同一 `plugin.json` + index 条目 + Lucent bundled 清单同步
- 设置页可开关；关后贡献面不可见 / 工具与规则不参与
- 不发明 `luminous.app` 域名；`safetyCritical`/`removable` 不挡启停
- 提交风格：中文 conventional、原子、migration-log 同日条目（真正开工提交时）

---

## 三、外部 Flutter 应用：架构契合与可搬切片

### 3.1 筛选标准

| 维度     | 要                                                                | 不要                                                     |
| -------- | ----------------------------------------------------------------- | -------------------------------------------------------- |
| 技术栈   | Flutter；Riverpod / Drift / go_router / fpdart 等与 Luminous 同族 | 仅借 UI 截图但状态层完全不可对照                         |
| 授权     | MIT / Apache-2.0 / BSD                                            | 无许可证；GPL 进产品需法务（本计划默认只读思路）         |
| 可插件化 | 能映射到 layout / skill / rule 闸 / tool / 已有 Component id      | 必须动态加载对方 Widget 树才能复现                       |
| 产品     | 用药提醒、依从、补药、家庭档案、离线提醒等与五 Tab 重叠的切片     | 地图找药店等与主路径无关的整页（除非将来独立 connector） |

**「搬过来」操作定义**：阅读对方领域模型与交互流程 → 在 Luminous/Lucent 用自有 Forui/HIG 与 API **重实现** → 用官方插件形态上架。允许对照对方 MIT 代码学习算法与状态机；**禁止**把对方 `lib/` 拷进 `plugins/`。

### 3.2 候选表（Flutter 优先）

| 应用               | 仓库                                                | 许可          | 栈契合                                                          | 可借鉴切片                                                   | 映射到 contributes                                                                | 契合度             | 备注                                                       |
| ------------------ | --------------------------------------------------- | ------------- | --------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------- |
| **Healsense**      | https://github.com/iamnijat/healsense               | MIT           | **高**（DDD + Riverpod + Drift + go_router + fpdart + freezed） | 本地提醒调度、离线药程、药房地图（后置）                     | P1：review/today 依从与今日剂量组件（builtin）；地图 → 远期 connector/tool        | **高**             | 仓内 OSS 清单已点名；栈与 Luminous 最接近，优先精读 domain |
| **MedTrack**       | https://github.com/M1IkyWay/medtrack                | MIT           | **高**（Riverpod 3 + Drift + go_router + local_notifications）  | 剂型/单位/与餐关系、疗程与 PRN、take/skip/postpone、依从月历 | `components`（medicine/review）+ 可选 skill「如何记一剂」；模型字段需 Lucent/宿主 | **高**             | 数据模型文档可直接对照缺口 6/7；星少但模型质量高           |
| **DoseWise**       | https://github.com/MalicKAbdullah/dosewise          | MIT           | 中高（Flutter 离线）                                            | 通知内 take/skip、补药、依从热力、家庭档案、就诊 PDF         | 热力/streak → review builtin；补药 → P2；家庭档案 → 需身份模型（P3+）             | **中高**           | PDF/导出偏宿主能力；加密备份对照本地存储计划，非插件       |
| **MedPulse**       | https://github.com/TarekMohammedgg/medpulse         | MIT           | 中（Flutter + sqflite）                                         | 复杂周期 routine、7 日滚动通知窗、streak、依从图             | layoutTemplates（today 进度）+ review 组件；通知窗逻辑进宿主                      | **中**             | Drive 备份不走插件                                         |
| **Dozunda**        | https://github.com/itsmertdemirr/dozunda            | MIT           | 中                                                              | 多剂量时刻、关键药高亮、周依从、SQLCipher                    | rules 闸 + review 组件；加密对照宿主存储，不进插件包                              | **中**             |                                                            |
| **Pills Reminder** | https://github.com/MoazSalem/pills-reminder-flutter | MIT           | **低**（GetX + Hive）                                           | 通知 action、日/周调度 UX                                    | 只借交互，不借状态层                                                              | **低**             | 栈漂移大                                                   |
| Pharmaco-reminder  | https://github.com/itsherifAhmed/Pharmaco-reminder  | 未核          | 中（Riverpod）                                                  | 加药流、提醒列表                                             | 低优先级只读                                                                      | **低**             | 先核许可证再引用代码                                       |
| Planned Medication | https://github.com/joao-lgomes/planned-medication   | **未核 SPDX** | 中（Flutter + Drift）                                           | 库存递减、补药日、reorder 流                                 | 仅 UX 对照缺口 7；许可清前不引代码                                                | **中（许可风险）** | 补药优先 DoseWise/medTimer                                 |
| FitBook / Flex     | brandonp2412/*                                      | MIT           | 中                                                              | 饮食日记 / 训练日志                                          | record 布局或 OpenFoodFacts → connector；非用药主路径                             | **低–中**          | 外围域                                                     |
| Waico              | sitatec/Waico                                       | Apache-2.0    | 低（端侧 AI）                                                   | 教练 agent                                                   | 需宿主原生 AI，声明式盖不住                                                       | **低**             |                                                            |

非 Flutter、但功能仍可映射（只借产品，不借 UI 栈）：

| 应用               | 栈                    | 切片                  | 插件映射                                                |
| ------------------ | --------------------- | --------------------- | ------------------------------------------------------- |
| medTimer (Futsch1) | Android/Kotlin MIT    | 依从、剩余药量        | 同 P1/P2；OSS 清单缺口 6/7；非 Flutter 但思路源最优之一 |
| dose-android       | Kotlin MIT            | 剂量日志 UX           | 同左                                                    |
| mirobody           | 非 Flutter Apache-2.0 | 化验结构化 + 参考区间 | P2 检验趋势；偏 Lucent 模型 / `tools`                   |

### 3.3 建议首批外部原型（三个）

1. **依从总览（DoseWise / MedTrack / medTimer 思路）**
   - 宿主先决：reminder 响应 ↔ dose-logs 聚合出依从率。
   - 插件：review `layoutTemplates` + skill「如何读依从」；有 Descriptor 后再 builtin 闸 heatmap/strip。
   - 不新建 Lucent 表优先；聚合不够再开 API。

2. **今日剂量时间线 + take/skip/postpone 教练（MedTrack + Healsense 离线提醒 UX）**
   - 宿主：通知 action 与剂量状态仍在宿主。
   - 插件：today/medicine 专注 `layoutTemplates` + skill（与餐 / PRN）；MedTrack 字段进官方模型需另 ADR。

3. **补药 / 剩余天数（DoseWise + medTimer；Planned Medication 只读 UX）**
   - 宿主先决：库存 / 每次用量字段。
   - 插件：medicine 低库存布局 + 编译后的 `low_supply` rules 闸 + 可选 `plugin_refill_status`；许可未清前不碰 Planned Medication 源码。

明确不做的「直接搬」：

- 把 Healsense 的 maps/geolocator 整页当插件装进 Luminous。
- 把 GetX/Hive 应用状态机嵌进 Riverpod 树。
- 以插件形式下发对方 Widget 源码或 so/dex。
- FitBook/Flex/Waico 抢用药主路径排期。

---

## 四、工作流（每个切片）

```text
选切片 → 判定三层外延（纯 UI / MCP / 官方模型）
      → 若需新 Widget：先宿主 catalog PR + 测试
      → 写 plugin.json + index + Lucent bundled 副本
      → 设置页开关 + 关断验收
      → migration-log + 原子中文 commit
```

外部借鉴额外一步：在切片说明里写清「对照仓库 / 许可证 / 学了什么 / 一行未拷」。

慢迁节奏：不设大爆炸里程碑；**一次一个官方插件或一个 builtin 闸**。与 IM channels、runner、Marketplace 正交。

---

## 五、与仓内其它计划的边界

- OSS 功能缺口总表仍以 `plans/2026-10-17-open-source-medical-projects-reference.md` 为参考池；本文件只收**插件形态可落地**的子集，并收窄到 **Flutter 架构可对照** 的应用。
- A2UI / genui 声明式组件渲染增强可降低「新 UI 必须进宿主」的比例，但是**另一条线**；本计划默认仍以现有 ComponentRegistry + A2UI 已支持面为准，不把 genui 升级当前置。
- Lucent **全量用户面 GraphQL**（Query + Mutation，与 REST 能力对等）是并行线；不挡、不替代本文件的插件形态切片。
- IM / runner / 自托管计划不改本文件范围。

---

## 六、完成定义

- 宿主慢迁 backlog 中至少 P1 两项以官方插件形式上架且可开关。
- 外部表中至少完成一轮「Healsense 或 MedTrack」精读纪要（写入本文件附录或迁移日志，**不**链回已删计划）。
- 无第三方可执行 Dart 插件通路被误开。
- 本计划删除前，耐久结论进入 plugins README / ADR / migration-log，其它文档不链本路径。
