---
type: how-to
title: 导出 OpenAPI 并再生下游客户端
description: 后端契约变化后，导出 OpenAPI 并再生两个下游客户端。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-01T00:00:00Z'
x-lucent-owner: backend
---

# How-To: 导出 OpenAPI 并再生下游客户端

两个下游客户端：Flutter 客户端在 `../Luminous`，Lumine 客户端在本仓库 `apps/lumine`。

## 前置

- Lucent 可正常 `pnpm build`
- Prisma client 已生成（`pnpm prisma:generate`；`export:openapi` 已包含这一步）
- 如在 Luminous 侧操作，确认 `../Lucent/docs/reference/generated/openapi.json` 路径可达
  （两仓必须平铺）

## 第 1 步：导出合同（本仓库）

```bash
pnpm export:openapi
```

先 `pnpm build`，再同时导出 `docs/reference/generated/openapi.json` 与等价的 `openapi.yaml`
（同一份内存文档的两种序列化；下游客户端仍读 JSON）。两者已跟踪在 git 中，**不手动编辑**；
API 变更后重新导出并提交。生成机制与补登记见
[contract-generation-and-errors](../explanation/contract-generation-and-errors.md)。

### operationId 写在哪里

`operationId` 是端点自身的属性，**写在 handler 的 `@ApiOperation` 上**，不集中在任何映射文件里：

```ts
@Get('browser/register')
@ApiOperation({
  operationId: 'registerInBrowser',
  summary: 'Register (httpOnly cookie session)',
})
async register(...) {}
```

这样重命名 handler 与改 `operationId` 是同一次编辑、同一份 diff，也不存在"查表 miss 就静默退回
`Controller_method`"这种失败模式。

导出时有两道硬校验，任一不满足即 `exit 1`：

1. 每个导出的 operation 都必须有 `@ApiOperation({ operationId })`；
2. `src/` 里的每个 `operationId` 都必须唯一，且必须对得上一个真实导出的 operation。

新增端点时**必须**写 `operationId`；命名沿用 AIP-190/136 口径（动词开头、camelCase，如
`listDoseLogs`、`getAdminUser`）。

## 第 2 步：再生 Flutter 客户端

```bash
cd ../Luminous
dart run scripts/contract/bootstrap.dart
```

该脚本会：

1. 读取 `../Lucent/docs/reference/generated/openapi.json`；
2. 用 `openapi-generator-cli`（`dart-dio` 生成器）生成 API 客户端与模型，清空
   `generated/lucent_api/lib/` 后重建精确镜像（合同侧删名/改名时不残留旧文件）；
3. 合并 ARB 分片、`flutter gen-l10n`、跑 `build_runner` 生成 `.g.dart`。

```bash
flutter analyze
flutter test
```

仅验证合同同步、不实际再生：

```bash
dart run scripts/contract/verify_openapi.dart
```

## 第 3 步：再生 Lumine 客户端（本仓库）

```bash
pnpm --filter @luminary/lumine contract
```

产出 `apps/lumine/src/generated/lucent-api.ts`（`openapi-typescript`），消费方是 `openapi-fetch`。
该文件**随契约变更一起提交**，路径写错在编译期暴露。

## 常见问题

- **生成后 `flutter analyze` 报错**：确认 `pnpm export:openapi` 成功；新端点的响应 schema 是否已在
  补登记表中登记（未登记时导出仍会通过，但客户端拿到的是 `Response<void>`）。
- **nullable 字段丢失类型**：确保 zod schema 用 `.nullable()`，不依赖推断。
- **SSE 端点不匹配**：流式端点不走生成客户端，而是手动解析；确认
  `Luminous/lib/core/network/client/sse.dart` 与最新 schema 一致。
- **过滤生成的模型清单失配**：`bootstrap.dart` 的 `_filteredClients` 用的是生成器解析出的
  **原始 schema 名**，写错会被静默忽略；脚本已用 `_verifyFilteredModelsProduced` 做 fail-fast 校验。

## 参考

- [Luminous/docs/reference/openapi-client.md](../../../Luminous/docs/reference/openapi-client.md) —
  生成物边界与使用规则（跨仓）
- `docs/reference/generated/openapi.json` / `openapi.yaml` — 合同唯一事实源的双格式产物（生成物，禁手改）
