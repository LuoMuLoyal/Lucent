---
type: how-to
title: 导出 GraphQL schema 并再生客户端类型
description: OpenAPI 合同变更后生成 GraphQL 产物并同步 Luminous 生成类型与插件桥。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-owner: backend
---

# How-To: 导出 GraphQL schema 并再生客户端类型

GraphQL 用户面 schema 的合同源仍是 Lucent 的 OpenAPI 导出；不要手写 ObjectType/DTO 或
修改生成物。完整生成链路见 [模块 README](../../apps/monolith/src/modules/graphql/README.md)。

## 前置

- Lucent 可 `pnpm build`
- GraphQL 生成器依赖已安装（`apps/monolith/package.json` 的 `openapi-to-graphql` / `graphql-ws`）
- Luminous 与 Lucent 平铺在同一工作区

## 第 1 步：先导出 OpenAPI（若 REST 合同有变）

```bash
pnpm export:openapi
```

依次完成 `pnpm prisma:generate`、`pnpm build`、`pnpm openapi:export`，更新
`docs/reference/generated/openapi.{json,yaml}`。GraphQL 输入只读这份导出文档。

## 第 2 步：生成 GraphQL 输入与 SDL

```bash
pnpm graphql:generate
pnpm graphql:check
```

生成（提交，禁止手改）：

- `apps/monolith/src/modules/graphql/infrastructure/generated/openapi-user.json`：
  运行时生成 schema 用的过滤后 OpenAPI（剔除 `/api/v1/admin`、`/api/v1/health`、
  `/api/v1/channels/internal`）。
- `docs/reference/generated/schema.graphql`：对外发布的 SDL，供客户端与工具消费。

`--check` 在 OpenAPI 变化后未重生 GraphQL 产物时退出非零；CI 已接入。
生成器使用 `openapi-to-graphql`（`viewer:false`、`operationIdFieldNames:true`、
`fillEmptyResponses:true`），字段名沿用现有 operationId，类型名沿用 OpenAPI 组件名，不做
命名后处理。

## 第 3 步：再生 Luminous GraphQL 类型

```bash
cd ../Luminous
dart run scripts/contract/generate_graphql.dart
flutter analyze
flutter test test/settings/plugins_graphql_test.dart test/settings/plugins_repository_test.dart
```

生成物 `lib/core/network/graphql/schema.g.dart` 来自 `../Lucent/docs/reference/generated/schema.graphql`，
包含插件目录/安装/保存的模型与 `GraphqlDocuments` 常量；薄网关
`lib/core/network/graphql/gateway.dart` 负责 `/api/v1/graphql` 传输和把 GraphQL
`errors[].extensions` 映射为 `LucentFailure`（与 REST Problem Details 同一错误词汇）。
`PluginsRemoteDataSource` 在注入网关时走 GraphQL 读写，REST 生成客户端仍在 `PluginsApi` 中保留。

## 关系与边界

- REST 客户端传播链（Luminous `dart-dio`、Lumine `openapi-typescript`）仍按
  [sync-openapi-client.md](sync-openapi-client.md) 执行。
- GraphQL 只服务用户面；admin/health/internal 不进入用户 schema。流式 SSE/二进制 REST
  仍走其 HTTP 端点，订阅扩展挂接生成根而不复制类型树。
- 错误契约（Problem Details 与 GraphQL `errors[].extensions` 的 `code` 对齐）见
  [ADR-0012](../reference/adr/0012-error-contract-and-result-boundary.md)。
