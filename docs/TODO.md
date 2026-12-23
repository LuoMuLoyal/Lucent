---
type: reference
title: Lucent TODO
description: 延后项与缺口跟踪；完成即删行。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-owner: backend
---

# Lucent TODO

本文件是唯一 TODO 台账,条目完成即删行。

Last updated: 2026-12-23

This file keeps active backend follow-up items that are intentionally deferred.
Keep durable implementation context in the owning code comments when the TODO is tightly coupled to
one branch or security check, but do not scatter project-level follow-up lists across changelogs or
random docs.

**When a follow-up item is completed:** delete it from this file, and record the completion in
today's `Lucent/docs/logs/migration-log/YYYY-MM-DD.md`(跨仓事项在各自仓库的迁移日志留痕)。

## 2026-12-15 tickets 调度后续（单独计划再开）

- **Watchdog Agent**（模型判断进度漂移 / 自然语言修规则）：当前由 `AssignmentHealth`
  超时与失败累加做确定性阻塞，不引入模型 Watchdog。
- **投机执行**（群聊/场景静默预计算）：健康场景涉及隐私与误触成本，待 Mandate 与授权边界稳固后再评估。
- **水平分片 Router / 全局记忆跨月**：当前 `workerSessionId` 只是每 Ticket 的磁盘会话柄，
  Router LLM 会话未落。
- **Luminous 任务看板 UI 与 OpenAPI 任务列表**：先稳定后端任务合同，再开客户端计划。
- **更多 Source**：record / suggestion / health_event 尚未统一为 Trigger；接入时调用
  `TicketPasses.receive`，仍先过 Gate。
- **Input 表与 Outbox 扩展**：routed 直通暂用 Trigger disposition；Outbox 目前只写站内通知，
  SSE / 对话回复另接。

## 2026-09-18 LightRAG 中文散文检索（剩余为生产核对）

剩余为生产侧动作：

- **`validity_period` 的「暂定」信号已在库内丢失**：2026-09-26 的就地归一化把
  `暂定一年半` 覆盖为 `18个月`，抹平了「厂家未定稿」这层含义（实测 1,491 行）。
  需要该信号时只能回 `DrugDataBase/derived/v3-dedup/leaflets_dedup.parquet` 取。
- **workspace 隔离（已知限制，不做）**：上游 #2527 确认单实例仅支持单
  workspace，实测 `LIGHTRAG-WORKSPACE` 头不改变实际读写位置。因此同实例上
  `leaflet` 与 `qa` 共享一个命名空间，靠 doc id 前缀区分；需要物理隔离要另起
  实例。已在 assistant README / env 文档 / deployment 记录。

`VectorStoreFactory` / `createLucentVectorStore` 与 `ASSISTANT_VECTOR_*` **不删**：
`search_drugbank`（英文侧）走 Lucent 段落向量（`VECTOR_PROVIDER`，默认
`pgvector`；可改 milvus / qdrant / chroma / none），与 LightRAG 的
`LIGHTRAG_VECTOR_STORAGE` 分离。

## 后续可做

### B7：餐食分析 v1 历史记录的展示回填（P3，2026-09-15 五日审查 P3）

餐食分析 v2 重构后，迁移前已分析的餐食记录在客户端不再显示分析结果：v1→v2 新增的热列
（状态/标题/热量/revision）在旧行上全是默认值，读路径按「没有分析」处理；`version: 2` 的
schema 校验又会让 v1 的 `mealAnalysis` 被判为形状不匹配并置 null（`types/meal-analysis.types.ts`
头注释记了完整表现与「不做回填」的理由）。当前不打算回填——v1 的自由形状 `mealInput` 与人工确认
快照，和 v2 的一次多模态直出模型没有可靠映射，猜出来的结论比「没有结论」更糟。

验收：若产品要求旧记录可见，方案是**重新分析**（用户对该记录点一次「重新分析」即得 v2 数据）
而非数据迁移；需要时把这条口径写进对用户可见的说明。

### 药物结构式 2D 可视化

`drugbank_structures` 已入库并随详情下发（SMILES / InChI / 分子式 / 分子量 / pKa /
类药性规则等），前端以文本 + 复制呈现。2D 结构式图形渲染未做：Flutter 生态无成熟
的 SMILES 出图包，且 `structures.sdf` 为纯 2D（z 恒为 0），没有构象数据可消费。
若将来要出图，需先引入/自研 SMILES 布局渲染，并评估移动端渲染成本。

## DDD 四层迁移收尾遗留（2026-10-25）

六条轨道合并后 `typecheck` / `lint` / `arch:check` / 单测 / e2e 全绿，以下是这轮
刻意未做的项，按需处理：

### `product` 的 `FunnelData` 形状镜像

`application/commands/` 与 `adapters/http/dto/` 各有一份形状定义（`application → adapters`
被 arch 规则禁止）。已由 `adapters/http/dto/product-event-mirror.spec.ts` 的双向
`expectTypeOf` 钉住，任一侧加字段/改可空性都会编译失败。若将来想根除重复，
需要把 schema 移到中立位置——那要改架构规则，目前不值得。

### `assistant` 的跨层集成 spec

`adapters/acl/tools/retrieval/knowledge.service.spec.ts` 直接构造真实
`LightragClientService` 当集成替身，保留 1 条既有的 `ddd-adapters-no-infrastructure`。
它测的是「adapter 的校验/映射 + infrastructure 的响应解析」两层互相印证，
拆成两个 spec 会丢失这个验证点。策略逻辑已由 `knowledge-policy.spec.ts` 覆盖，
传输逻辑由 `lightrag-client.service.spec.ts` 覆盖，**这条留作端到端接线**。

## RabbitMQ 跨服务事件通道（2026-11-16，通道已建、待接入首个消费方）

连接、durable topic exchange 与 confirm 发布器已落地并通过真实 broker 验证
（`src/common/events/rabbitmq-*.service.ts`）；`DomainEventFanOutService` 已支持
`subscriptions.ts` 中 `transport: 'amqp'` 的订阅（与 queue 订阅可并存做双投递）。
当前订阅表尚无 AMQP 行，以下是接入首个跨服务消费者前的必要项。

### 消费侧幂等尚未实现

投递是至少一次（confirm 超时可重投），每个 job 带 `eventId`，但**还没有任何消费者
持久化已处理的 `eventId`**。第一个跨服务消费者落地时必须同时实现去重存储，
否则重复投递会产生重复副作用。各消费者对「已处理」的定义与保留期不同，
不做公共去重表。

### quorum queue / DLQ / 重放工具未做

当前只声明了 exchange，未声明任何队列。接入消费者时需要：quorum queue、
每队列 DLX/DLQ 隔离毒消息、以及查看/重放/丢弃积压的工具。发布侧已开 confirms，
消费侧的失败语义还是空白。

## deepagents 灰度收尾（2026-11-18 登记，2026-11-22 收缩）

`ASSISTANT_AGENT_RUNTIME`（默认 `graph`）已接通：`runtime.ts` 按轮分流，deepagents
路径失败自动回落 graph。checkpointer、提案 interrupt、用户级开关已于 2026-11-22 补齐
（见当日迁移日志），剩余项：

- 灰度放量后观察 tool 轮数与 token 变化，再考虑把默认值切到 `deepagents`。

背景事实（接线时已按此落地）：

- **流式形状不同**：`graph.ts` 通过 `onText` 逐块推送；deepagents 拥有自己的 run
  loop 与 `messages`/`files` 状态。SSE 契约（`chunk`→`result`→`done`）必须保持不变。
- **两套 thread 命名空间**：graph 用裸 `conversationId`，deepagents 用
  `deep-{conversationId}`。共用一个 id 会让两份不同形状的状态互相覆盖。

## assistant 沙箱缺失（2026-11-22，原计划 §6.3 的明确取舍）

`LocalShellBackend` 是**无 confinement 的宿主 shell**，它的原文把「web servers, APIs,
multi-tenant」列为不适用场景，而 assistant 正是这一类。三大模式的沙箱
（`read-only` / `workspace-write` / `danger-full-access`）**没有实现**。

已做的两件事（零成本、消除不需要攻击者就会发生的失败）：每会话独立 cwd
（否则 `pwd` 是仓库根，`.env.development` 与源码都在那儿）、环境变量清洗
（`/KEY|PASSWORD|SECRET|TOKEN|CREDENTIAL|URL|DSN|CONN/i` 与 `DSH_*`）。
注意 `virtualMode: true` **只约束文件工具，不约束 shell 命令**——两道理应分开。

**真正隔离需要每会话一个容器**（独立命名空间、无网络、只挂临时卷），那是独立的基础设施
改动，不是本模块能长出来的一层围栏。验收：shell 默认只能读；写只能落 workspace；
越界被拒绝且以结果事实呈现，升级需要一句话理由；无 runner 时报错而不是静默直跑。

## 台账回补（2026-12-18，清单发现条目曾静默脱落）

以下工作仍未完成，但曾从本文件消失、只剩模块 README / 代码注释引用：

### 餐食分析模型面中文标签

`analysis-context.ts` 的 `MEAL_*` 字符串面向模型、故意未做 i18n（facts JSON 与英文
prompt 耦合）。用户可见文案已走 i18n；改模型面语言需连带评估提示与评测。
