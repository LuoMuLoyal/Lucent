---
okf_version: '0.3'
title: Lucent
description: NestJS 后端的目标、架构决策、模块边界与运维手册，供人和 agent 直接读取。
---

# Specs

- [Lucent 后端的目标与需求](specs/goal-and-requirements.md) — 目标、能力、非目标与原则（图根）

# Explanation（为什么这样设计）

- [Lucent 架构（跨模块心智模型）](explanation/architecture.md) — 分层、依赖方向与请求生命周期
- [合同生成与错误回落](explanation/contract-generation-and-errors.md) — 合同生成、补登记、错误码与回落
- [双图谱检索与溯源](explanation/dual-graph-retrieval.md) — 双图谱、检索编排、确定性入图与溯源
- [运行时配置生命周期](explanation/runtime-config-lifecycle.md) — 配置的解析、热更新与失效路径

# Reference（是什么）

- [术语表](reference/glossary.md) — 术语单一来源
- [限界上下文与集成契约](reference/context-map.md) — 限界上下文清单与集成契约
- [环境变量](reference/environment-variables.md) — 环境变量与本地基线（含自托管能力槽说明）
- [部署模型](reference/deployment.md) — 三机 compose 部署模型
- [数据库设计规范](reference/database-conventions.md) — 数据模型与表约定
- [日志约定](reference/logging-conventions.md) — 日志字段名与分级约定
- [数据保留与账户删除](reference/retention.md) — 保留策略与级联
- [AI 医疗红线](reference/assistant-safety.md) — AI 输出边界
- [ADR](reference/adr/README.md) — 架构决策记录，可改写、被取代则 `deprecated`

# How-To（怎么做）

- [新增 NestJS 模块](howto/add-new-module.md) — 目录、分层与登记步骤
- [部署 Lucent](howto/deploy.md) — 三机 compose 的上线顺序、健康检查与回滚
- [上线与灰度：队列编排器](howto/deploy-orchestrator.md) — 队列编排器的上线与灰度
- [可观测性后端部署与切换](howto/observability-deploy.md) — `OBSERVABILITY_SINK`（OpenObserve / SigNoz / Grafana）与可选 UI 栈
- [运行药品数据导入](howto/run-medicine-import.md) — 从 `DrugDataBase/` 导入药品知识
- [导出 OpenAPI 并再生下游客户端](howto/sync-openapi-client.md) — 契约变化后的传播链
- [导出 GraphQL schema 并再生客户端类型](howto/sync-graphql-client.md) — 用户面 GraphQL 生成与 Luminous 客户端
- [构建与发布文档站](howto/build-and-publish-site.md) — docs 站构建与 GitHub Pages 发布
- [排查应用启动崩溃](howto/debug-boot-crash.md) — 启动即崩且无输出的排查路径

# 台账

- [TODO](TODO.md) — 延后项与缺口跟踪

按日迁移日志在 `logs/migration-log/YYYY-MM-DD.md`（追加式，永不覆写）。
