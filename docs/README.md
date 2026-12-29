---
type: reference
description: 文档目录：唯一索引与放置规则。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-01T00:00:00Z'
x-lucent-owner: backend
---

# Lucent Docs

唯一文档索引。目录即裁决:`explanation/` 讲为什么;`reference/` 讲是什么(含可改写的 `adr/`、
禁手改的 `generated/`);`howto/` 讲怎么做;`logs/migration-log/` 按日追加、永不覆写;
`archive/` 归档只进不出。实现状态以代码为准。新增文档先做六向裁决,详见根 [AGENTS.md](../AGENTS.md)。

**一份文档只负责一件事**:先问它属于哪一件,再决定并入还是新建;跨文档只放链接,不复述结论。

## Specs

规格图节点（声明式文档，图根在本目录）。节点分布、站点同步与 `depends-on` 的两处耦合见
[specs/README.md](specs/README.md)。

- [goal-and-requirements.md](specs/goal-and-requirements.md) — Lucent 后端的目标、能力、非目标与原则
- [architecture.md](explanation/architecture.md) — 跨模块心智模型（图内 `lucent-architecture`）
- [context-map.md](reference/context-map.md) — 限界上下文与集成契约

## Explanation

- [architecture.md](explanation/architecture.md) — 跨模块心智模型
- [contract-generation-and-errors.md](explanation/contract-generation-and-errors.md) — 合同生成、补登记、错误码与回落
- [dual-graph-retrieval.md](explanation/dual-graph-retrieval.md) — 双图谱、检索编排、确定性入图、溯源
- [runtime-config-lifecycle.md](explanation/runtime-config-lifecycle.md) — 运行时配置生命周期

## Reference

- [glossary.md](reference/glossary.md) — 术语单一来源
- [context-map.md](reference/context-map.md) — 限界上下文与集成契约
- [environment-variables.md](reference/environment-variables.md) — 环境变量与本地基线（含自托管能力槽）
- `reference/generated/capabilities.json` — 自托管能力目录 / presets（`pnpm export:capabilities`，禁止手改）
- [deployment.md](reference/deployment.md) — 三机 compose 部署模型
- [retention.md](reference/retention.md) — 数据保留与账户删除级联
- [assistant-safety.md](reference/assistant-safety.md) — AI 医疗红线
- [database-conventions.md](reference/database-conventions.md) — 数据模型与表约定
- [logging-conventions.md](reference/logging-conventions.md) — 日志字段名
- [adr/](reference/adr/README.md) — 架构决策记录,可改写、被取代则冻结

## Howto

- [add-new-module.md](howto/add-new-module.md) — 新增 NestJS 模块
- [build-and-publish-site.md](howto/build-and-publish-site.md) — 构建与发布文档站
- [debug-boot-crash.md](howto/debug-boot-crash.md) — 排查启动崩溃
- [deploy.md](howto/deploy.md) — 部署操作步骤
- [observability-deploy.md](howto/observability-deploy.md) — `OBSERVABILITY_SINK` 与可选 UI 栈
- [run-medicine-import.md](howto/run-medicine-import.md) — 药品数据导入
- [sync-openapi-client.md](howto/sync-openapi-client.md) — 导出契约并再生下游客户端
- [sync-graphql-client.md](howto/sync-graphql-client.md) — 生成 GraphQL schema 并再生 Luminous 类型

延后项见 [TODO.md](TODO.md)(完成即删行)。

## 模块 README

模块意图、边界与陷阱以各模块 README 为准（与代码同址）。下表由 `apps/monolith/scripts/docs/indexes.ts`
从 `src/modules/*/README.md` 生成，新增模块后跑 `pnpm docs:indexes`。

<!-- gen:module-index:start -->

[account](../apps/monolith/src/modules/account/README.md) · [admin](../apps/monolith/src/modules/admin/README.md) · [analysis](../apps/monolith/src/modules/analysis/README.md) · [app-info](../apps/monolith/src/modules/app-info/README.md) · [assistant](../apps/monolith/src/modules/assistant/README.md) · [audit-log](../apps/monolith/src/modules/audit-log/README.md) · [auth](../apps/monolith/src/modules/auth/README.md) · [channels](../apps/monolith/src/modules/channels/README.md) · [clinic](../apps/monolith/src/modules/clinic/README.md) · [connectors](../apps/monolith/src/modules/connectors/README.md) · [context](../apps/monolith/src/modules/context/README.md) · [corpus](../apps/monolith/src/modules/corpus/README.md) · [cycle](../apps/monolith/src/modules/cycle/README.md) · [dose](../apps/monolith/src/modules/dose/README.md) · [environment](../apps/monolith/src/modules/environment/README.md) · [events](../apps/monolith/src/modules/events/README.md) · [export](../apps/monolith/src/modules/export/README.md) · [files](../apps/monolith/src/modules/files/README.md) · [graphql](../apps/monolith/src/modules/graphql/README.md) · [habit](../apps/monolith/src/modules/habit/README.md) · [labs](../apps/monolith/src/modules/labs/README.md) · [layouts](../apps/monolith/src/modules/layouts/README.md) · [legal](../apps/monolith/src/modules/legal/README.md) · [mcp](../apps/monolith/src/modules/mcp/README.md) · [meal](../apps/monolith/src/modules/meal/README.md) · [medicines](../apps/monolith/src/modules/medicines/README.md) · [meds](../apps/monolith/src/modules/meds/README.md) · [models](../apps/monolith/src/modules/models/README.md) · [notification](../apps/monolith/src/modules/notification/README.md) · [notifications](../apps/monolith/src/modules/notifications/README.md) · [plan](../apps/monolith/src/modules/plan/README.md) · [plugins](../apps/monolith/src/modules/plugins/README.md) · [portability](../apps/monolith/src/modules/portability/README.md) · [product](../apps/monolith/src/modules/product/README.md) · [record](../apps/monolith/src/modules/record/README.md) · [reminder](../apps/monolith/src/modules/reminder/README.md) · [reports](../apps/monolith/src/modules/reports/README.md) · [retention](../apps/monolith/src/modules/retention/README.md) · [reviews](../apps/monolith/src/modules/reviews/README.md) · [runner](../apps/monolith/src/modules/runner/README.md) · [safety](../apps/monolith/src/modules/safety/README.md) · [settings](../apps/monolith/src/modules/settings/README.md) · [skills](../apps/monolith/src/modules/skills/README.md) · [suggestion](../apps/monolith/src/modules/suggestion/README.md) · [summary](../apps/monolith/src/modules/summary/README.md) · [testing](../apps/monolith/src/modules/testing/README.md) · [tickets](../apps/monolith/src/modules/tickets/README.md) · [trail](../apps/monolith/src/modules/trail/README.md) · [user](../apps/monolith/src/modules/user/README.md)

<!-- gen:module-index:end -->

## 生成物与归档

`docs/reference/generated/` 由 `pnpm export:openapi` / `pnpm docs:compodoc` 产出,禁止手改。
ADR 是可改写的决策文档:决策仍成立但表述过时就地改正,被后来的 ADR 取代则置 `status: deprecated` + `superseded_by`。`archive/` 只进不出,不参与链接与新鲜度校验;迁移日志按当月
归入 `archive/<YYYY-MM>/`,文件名不变。
