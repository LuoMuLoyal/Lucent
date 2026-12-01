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

- [0001](0001-nestjs-prisma-stack.md)
  - Title: NestJS + Prisma Stack
  - Status: accepted
  - Date: 2026-05-27
- [0002](0002-ai-pipeline-architecture.md)
  - Title: AI Pipeline Three-Layer Architecture
  - Status: accepted
  - Date: 2026-06-12
- [0003](0003-api-envelope-contract.md)
  - Title: API Envelope Contract (historical; fully superseded by 0012)
  - Status: superseded by 0012
  - Date: 2026-05-27
- [0004](0004-deployment-model.md)
  - Title: GitHub Actions + Tencent TCR Deployment Model
  - Status: accepted (amended 2026-07-17: blue-green → single-slot downtime deploy); operational model superseded by 0017
  - Date: 2026-06-14
- [0005](0005-meal-analysis-write-time-pipeline.md)
  - Title: Write-Time Meal Analysis With Imported Food Composition Data
  - Status: accepted
  - Date: 2026-06-17
- [0006](0006-observability-strategy.md)
  - Title: Observability Strategy — prom-client + Prometheus/Grafana, Defer OpenTelemetry
  - Status: accepted
  - Date: 2026-07-09
- [0007](0007-logging-pino-to-winston.md)
  - Title: Logging Framework — Pino (via `nestjs-pino`); revised 2026-10-27
  - Status: accepted
  - Date: 2026-07-12
- [0008](0008-no-cn-drugbank-medicine-mapping.md)
  - Title: No CN ↔ DrugBank Medicine Cross-Source Mapping
  - Status: accepted
  - Date: 2026-07-15
- [0009](0009-cross-module-data-access.md)
  - Title: 跨模块数据访问治理（表归属 + 读/写规则 + 提供方 reader port）
  - Status: accepted（「读模型 / 纯 CRUD 豁免」由 ADR-0024 取代，其余规则仍有效）
  - Date: 2026-07-17
- [0010](0010-otel-tracing.md)
  - Title: Full-Stack Tracing — OpenTelemetry + Jaeger, Retire requestId
  - Status: accepted
  - Date: 2026-08-01
- [0011](0011-reminder-delivery-at-least-once.md)
  - Title: Reminder 投递去重的至少一次语义（唯一约束部分已被 0013 修订）
  - Status: accepted
  - Date: 2026-08-03
- [0012](0012-error-contract-and-result-boundary.md)
  - Title: Error Contract and Result Boundary
  - Status: accepted
  - Date: 2026-08-18
- [0013](0013-reminder-delivery-three-channel.md)
  - Title: 提醒投递记录三通道落库（in_app / local / push）
  - Status: accepted
  - Date: 2026-08-16
- [0014](0014-object-storage-provider-abstraction.md)
  - Title: Object Storage Provider Abstraction
  - Status: accepted
  - Date: 2026-08-17
- [0015](0015-config-yaml-coexistence.md)
  - Title: .env → .env + YAML Configuration Coexistence
  - Status: superseded by 0018
  - Date: 2026-08-24
- [0016](0016-observability-victoria-migration.md)
  - Title: Observability Stack Migration — VictoriaMetrics + VictoriaLogs + VictoriaTraces
  - Status: accepted
  - Date: 2026-08-24
- [0017](0017-coolify-deployment.md)
  - Title: Coolify 部署模型(仓库 compose + Docker Hub 镜像)
  - Status: superseded by 0023 (Coolify 与 staging 模型均已退役)
  - Date: 2026-09-08
- [0018](0018-config-env-only.md)
  - Title: 配置文件回退纯环境变量(YAML 层退役)
  - Status: accepted
  - Date: 2026-09-09
- [0019](0019-aliyun-oss-integration.md)
  - Title: 集成阿里云 OSS 专用 SDK(ali-oss provider)
  - Status: accepted
  - Date: 2026-09-09
- [0020](0020-meal-analysis-multimodal-direct-output.md)
  - Title: 餐食分析改为一次多模态直出（区间 + 排序结论 + facets）
  - Status: accepted（retires ADR-0005 的成分表接地、人工确认与 coverage 读侧约定）
  - Date: 2026-09-15
- [0021](0021-semantica-english-side-oag.md)
  - Title: Semantica 只承接英文侧 OAG（图查询 / 本体治理 / 确定性推理 / PROV-O 溯源）
  - Status: accepted (决定 4「图后端是 Apache AGE 1.7.0」已被 0022 取代)
  - Date: 2026-09-19
- [0022](0022-graph-backend-neo4j.md)
  - Title: 图后端由 Apache AGE 改为 Neo4j
  - Status: accepted（supersedes 0021 的决定 4）
  - Date: 2026-09-29
- [0023](0023-three-server-compose-deployment.md)
  - Title: 三机 Compose 部署模型(跨云公网 + 安全组收口)
  - Status: accepted（supersedes 0017；决定 1/2 于 2026-10-12 修订为一机一文件）
  - Date: 2026-10-02
- [0024](0024-ddd-bounded-contexts-and-aggregates.md)
  - Title: 采用标准 DDD 的限界上下文与聚合边界
  - Status: accepted（取代 ADR-0009 的「读模型 / 纯 CRUD 豁免」；其余规则仍有效）
  - Date: 2026-10-21
- [0025](0025-domain-events-vs-queues.md)
  - Title: 领域事件与任务投递的分界
  - Status: accepted（细化 ADR-0024 的事件与 outbox 决策；实现其「事件经 outbox 发布」）
  - Date: 2026-10-24
