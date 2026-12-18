# Architecture Decision Records

This directory contains Architecture Decision Records (ADRs) for Lucent.

## What is an ADR?

An ADR captures a significant architectural decision, the context that led to it, the options
considered, and the consequences. ADRs provide historical traceability for why the system is built
the way it is.

## ADRs are edited, not archived

An ADR is a **living document about a decision**, not an append-only ledger. The rules:

- **The decision still holds but the text no longer matches the code** → correct it in place and
  move the front-matter `updated` to the current date. A stale explanation is a bug.
- **A later ADR replaces this decision** → add `Status: superseded by NNNN` at the top and set the
  front-matter to `status: frozen`. A frozen ADR is a historical conclusion and is exempt from the
  freshness check; the new ADR carries the current decision.
- **A new decision** → new file, next number.

Do not write "kept verbatim under the append-only rule" style notes: a decision is either corrected
or frozen.

## Naming

```
NNNN-lowercase-title-with-dashes.md
```

- `NNNN`: sequential number, zero-padded (0001, 0002, ...)
- Title: short, descriptive, kebab-case

## Status Values

- `proposed` — under discussion, not yet implemented
- `accepted` — approved and implemented (or planned for implementation)
- `deprecated` — replaced by a newer ADR; reference the superseding ADR
- `superseded` — no longer applicable

## Template

```markdown
# ADR-NNNN: Title

- **Status**: proposed | accepted | deprecated | superseded
- **Date**: YYYY-MM-DD
- **Deciders**: [list]

## Context

What is the issue or decision point? What constraints or forces are at play?

## Decision

What did we decide to do?

## Options Considered

| Option   | Pros | Cons |
| -------- | ---- | ---- |
| Option A | ...  | ...  |
| Option B | ...  | ...  |

## Consequences

What becomes easier or harder as a result of this decision?
```

## Index

本表由 `apps/monolith/scripts/docs/indexes.ts` 从 `adr/*.md` 生成（标题、状态、日期取自各文件
正文）。新增 ADR 后跑 `pnpm docs:indexes`。

<!-- gen:adr-index:start -->

| ADR                                                    | 标题                                                                                                | 状态                                                                                                                      | 日期               |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-nestjs-prisma-stack.md)                    | NestJS + Prisma Stack                                                                               | accepted                                                                                                                  | 2026-05-27         |
| [0002](0002-ai-pipeline-architecture.md)               | AI Pipeline Three-Layer Architecture                                                                | accepted                                                                                                                  | 2026-06-12         |
| [0003](0003-api-envelope-contract.md)                  | API Envelope Contract                                                                               | superseded by ADR-0012                                                                                                    | 2026-05-27         |
| [0004](0004-deployment-model.md)                       | GitHub Actions + Tencent TCR Deployment Model                                                       | accepted                                                                                                                  | 2026-06-14         |
| [0005](0005-meal-analysis-write-time-pipeline.md)      | Write-Time Meal Analysis With Imported Food Composition Data                                        | accepted                                                                                                                  | 2026-06-17         |
| [0006](0006-observability-strategy.md)                 | Observability Strategy — prom-client + Prometheus/Grafana, Defer OpenTelemetry                      | accepted                                                                                                                  | 2026-07-09         |
| [0007](0007-logging-pino-to-winston.md)                | Logging Framework — Pino (via `nestjs-pino`)                                                        | accepted                                                                                                                  | 2026-07-12（初版） |
| [0008](0008-no-cn-drugbank-medicine-mapping.md)        | No CN ↔ DrugBank Medicine Cross-Source Mapping                                                      | accepted                                                                                                                  | 2026-07-15         |
| [0009](0009-cross-module-data-access.md)               | 跨模块数据访问治理                                                                                  | accepted（「读模型 / 纯 CRUD 模块可跳过 port」豁免由 ADR-0024 取代；其余规则仍有效；2026-12-18 补充 Port 归属与命名约定） | 2026-07-17         |
| [0010](0010-otel-tracing.md)                           | Full-Stack Tracing — OpenTelemetry + Jaeger, Retire requestId                                       | accepted                                                                                                                  | 2026-08-01         |
| [0011](0011-reminder-delivery-at-least-once.md)        | Reminder 投递去重的至少一次语义                                                                     | accepted                                                                                                                  | 2026-08-03         |
| [0012](0012-error-contract-and-result-boundary.md)     | Error Contract and Result Boundary                                                                  | accepted                                                                                                                  | 2026-08-18         |
| [0013](0013-reminder-delivery-three-channel.md)        | 提醒投递记录三通道落库（in_app / local / push）                                                     | accepted                                                                                                                  | 2026-08-16         |
| [0014](0014-object-storage-provider-abstraction.md)    | Object Storage Provider Abstraction                                                                 | accepted                                                                                                                  | 2026-08-17         |
| [0015](0015-config-yaml-coexistence.md)                | .env → .env + YAML Configuration Coexistence                                                        | superseded by [0018](0018-config-env-only.md)                                                                             | 2026-08-24         |
| [0016](0016-observability-victoria-migration.md)       | Observability Stack Migration — VictoriaMetrics + VictoriaLogs + Grafana 保留 + 生产 Trace 后端可选 | accepted                                                                                                                  | 2026-08-24         |
| [0017](0017-coolify-deployment.md)                     | Coolify 部署模型(仓库 compose + Docker Hub 镜像)                                                    | superseded by [0023](0023-three-server-compose-deployment.md)(2026-10-02:                                                 | 2026-09-08         |
| [0018](0018-config-env-only.md)                        | 配置文件回退纯环境变量(YAML 层退役)                                                                 | accepted                                                                                                                  | 2026-09-09         |
| [0019](0019-aliyun-oss-integration.md)                 | 集成阿里云 OSS 专用 SDK(ali-oss provider)                                                           | accepted                                                                                                                  | 2026-09-09         |
| [0020](0020-meal-analysis-multimodal-direct-output.md) | 餐食分析改为一次多模态直出（区间 + 排序结论 + facets）                                              | accepted                                                                                                                  | 2026-09-15         |
| [0021](0021-semantica-english-side-oag.md)             | Semantica 只承接英文侧 OAG（图查询 / 本体治理 / 确定性推理 / PROV-O 溯源）                          | accepted（决定 4「图后端」已被 [ADR-0022](0022-graph-backend-neo4j.md) 取代，其余仍有效）                                 | 2026-09-19         |
| [0022](0022-graph-backend-neo4j.md)                    | 图后端由 Apache AGE 改为 Neo4j                                                                      | accepted（图后端决定已定；**已实施完毕**——AGE 资产于 2026-10-01 整体移除，见决定 7 的后续说明）                           | 2026-09-29         |
| [0023](0023-three-server-compose-deployment.md)        | 三机 Compose 部署模型                                                                               | accepted (supersedes 0017;决定 1/2 于 2026-10-12 修订为一机一文件)                                                        | 2026-10-02         |
| [0024](0024-ddd-bounded-contexts-and-aggregates.md)    | 采用标准 DDD 的限界上下文与聚合边界                                                                 | accepted                                                                                                                  | 2026-10-21         |
| [0025](0025-domain-events-vs-queues.md)                | 领域事件与任务投递的分界                                                                            | accepted                                                                                                                  | 2026-10-24         |
| [0026](0026-user-assistant-model-configuration.md)     | 用户自配助手模型的配置与执行边界                                                                    | accepted                                                                                                                  | 2026-12-16         |

<!-- gen:adr-index:end -->
