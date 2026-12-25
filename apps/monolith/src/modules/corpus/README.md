---
type: module-design
title: 检索语料
description: LightRAG / Semantica / Hypergraph 检索客户端与医学问答语料编辑面。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-corpus
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# corpus

LightRAG / Semantica / Hypergraph 检索客户端与医学问答语料编辑面。
助手工具仍归 `assistant`，只经本模块 barrel 取端口。

## 边界

- 管：sidecar 客户端、检索端口、QA chunk 仓储与 admin 编辑。
- 不管：助手会话与工具编排（`assistant`）。

## 接口

Admin 挂在 `/api/v1/admin/corpus/qa-chunks`。

- `GET qa-chunks`
- `PUT qa-chunks/:id`

## Dependencies

- 引用：Prisma、audit-log
- 被引用：`assistant`（检索端口）、`admin`（语料编辑）
- Barrel 导出：检索端口与 token、`QaChunksAdminService`、三个 sidecar 客户端
