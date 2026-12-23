---
type: module-design
title: GraphQL 用户面网关
description: 由过滤后的 OpenAPI 生成的用户面 GraphQL API、REST 委托、订阅与错误映射。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-id: mod-graphql
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# graphql — generated user API

用户面 GraphQL 网关：schema 由 OpenAPI 生成，resolver 委托现有 REST 边界；不维护第二套
业务逻辑或手写 ObjectType 树。

## 边界

- 管：`POST /api/v1/graphql`（HTTP Query/Mutation + 认证转发）、
  `/api/v1/graphql` WebSocket（`graphql-ws` 协议订阅）、`viewer` 别名、过滤 OpenAPI、
  调度生成器与 GraphQL 错误契约映射。
- 不管：业务规则/权限/租户隔离（继续由被委托的 REST controller/守卫/用例执行）；
  admin、health、`/channels/internal` 不进用户 schema；SSE/二进制 REST 传输仍走 HTTP。
- 与 REST 并存：REST 继续由 OpenAPI + 生成客户端服务，GraphQL 与其能力对等，不互相裁切。

## 端点与配置

- `POST /api/v1/graphql`：`{ query, variables?, operationName? }` → GraphQL 标准
  `{ data, errors? }`；控制器标 `@Public()`，每条 resolver 通过 `GraphqlRestFetcher` 携带
  原请求的 `authorization`/`cookie`/`accept-language` 调用现有 REST 路由（Fastify
  `inject()` 进程内转发），保持同一 JWT/cookie 鉴权、请求校验、所有权 404 与 Problem Details
  语义。
- `WS /api/v1/graphql`：`graphql-transport-ws`；`connectionParams` 里的
  Bearer/cookie 经 JWT 校验后写入 `ctx.userId`，订阅按用户过滤。
- 总开关 `GRAPHQL_ENABLED`（默认 `true`）：关闭时 `GraphqlModule` 不进入依赖图；打开即为
  过滤后 OpenAPI 的全量用户面。
- GraphQL 运维面不进入 OpenAPI 文档（`@ApiExcludeController()`）；`viewer` 与 `Subscription`
  根是唯一少量扩展（返回现有生成的 `AccountResponse` / `NotificationDetailResponse` /
  `ReminderDeliveryReceiptResponseItem` 类型）。

## 生成管线（唯一类型来源）

```text
Nest controller/DTO → pnpm export:openapi → docs/reference/generated/openapi.json
  → filterUserOpenApi（剔 admin/health/channels-internal，补 bearer scheme，nullable 归一）
  → openapi-to-graphql（viewer:false, operationIdFieldNames, fillEmptyResponses）
  → generated/openapi-user.json（运行时输入） + docs/reference/generated/schema.graphql（对外 SDL）
```

- `pnpm graphql:generate`（`scripts/graphql/generate.ts`）生成上述产物并校验 schema 合法且
  过滤后的每个 operationId 都出现在 Query/Mutation；`pnpm graphql:check` 在 CI 中检测
  OpenAPI 已变但 GraphQL 产物未重生。
- 运行期 `GraphqlSchemaService` 从生成的 `openapi-user.json` 重新构建同一 schema；生成物
  **禁止手改**。生成器选型钉在 `openapi-to-graphql`（见 ADR-0003 2026-12-23 原地修订与
  ADR-0012 第 5 节）。

## 错误契约与订阅

- `GraphqlRestFetcher` 把 REST 非 2xx 的 Problem Details 转成 `GraphQLError`：
  `extensions` 保留稳定 `code`（缺失时按 `problemCodeForStatus` / `HTTP` 回落）、HTTP
  `status`、可选 `type/title/detail/errors/retryable/retryAfter/traceId`；解析失败记录
  warn 并回落通用消息。
- `GraphqlGatewayController`：请求畸形/语法错误/校验错误 → `VALIDATION_FAILED`（HTTP 400）；
  执行抛出 → 记录结构化日志并返回不泄露内部信息的 `INTERNAL_ERROR`（500）；不记录 query 正文。
- `GraphqlEvents`（`src/common/events/graphql.service.ts`）提供进程内用户隔离事件流；
  通知创建与提醒回执写入后发布；订阅字段为 `notificationCreated`、
  `reminderDeliveryUpdated`。

## 关键文件

- `adapters/http/gateway.controller.ts` — HTTP 执行与错误归类
- `adapters/http/ws-gateway.service.ts` — WebSocket 鉴权与生命周期
- `infrastructure/openapi-filter.ts` — 用户面过滤/归一
- `infrastructure/schema.service.ts` — 运行时 schema 构建与订阅/`viewer` 扩展
- `infrastructure/rest-fetcher.ts` — Fastify `inject()` 委托与 Problem Details → GraphQLError
- `infrastructure/generated/` — 生成物（提交，禁手改）

## 测试承接

- `test/e2e/graphql/graphql.e2e-spec.ts` — introspection 覆盖全部过滤 operation、
  读写 Mutation/Query、GraphQL 错误 code/status 对齐、`viewer`、订阅隔离。
- Luminous 侧契约客户端：`lib/core/network/graphql/`（生成物 `schema.g.dart` 由
  `generate_graphql.dart` 从 SDL 生成），插件桥读写走 GraphQL 并
  由 `plugins_graphql_test.dart` 覆盖。
