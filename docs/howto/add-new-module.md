---
type: how-to
title: 新增 NestJS 模块
description: 新增 NestJS 模块的目录、分层与登记步骤。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-01T00:00:00Z'
x-lucent-owner: backend
---

# How-To: 新增 NestJS 模块

## 前置

- 本地 Docker stack 已运行（`pnpm dev:stack:up`）
- 数据库已迁移（`pnpm db:migrate:all`）
- 读过 [architecture](../explanation/architecture.md) 与 `AGENTS.md` 的 Module Subdirectory
  Whitelist

## 步骤

### 1. 创建模块目录

新模块从 [ADR-0024](../reference/adr/0024-ddd-bounded-contexts-and-aggregates.md) 的四层骨架开始，
不要回到 `controller → service → Prisma`：

```
src/modules/{module}/
├── domain/{aggregate}/          # 聚合根、实体、值对象、repository port、领域事件
├── application/
│   ├── use_cases/               # 裸业务名：register-account.ts
│   ├── handlers/                # on-<event>.ts
│   └── read_models/
├── adapters/http/
│   ├── {module}.controller.ts
│   ├── {module}.module.ts
│   └── dto/                     # 无 .dto.ts 后缀：login.ts
├── infrastructure/persistence/  # 命名实现，不命名类型：accounts.ts（class PrismaAccounts）
└── index.ts                     # 模块根唯一 barrel，显式 export { X } from './path'
```

约束（`AGENTS.md` 有完整清单）：

- **没有子目录 barrel**：不建 `dto/index.ts`、`services/index.ts`。
- `domain/` 与 `application/` 永不建 barrel。
- 文件名单词分隔一律 kebab-case；目录已表达类型时不再加 `_service` / `_page` 之类后缀。

### 2. 写请求与响应结构

请求/响应校验与序列化走 **zod 4 + Standard Schema**，不引入 class-validator：

- `@Body({ schema })` / `@Query({ schema })` / `@Param({ schema })`；
- 响应用 `@SerializeOptions({ schema })`；
- DTO 类型用 `z.infer` 导出。

响应**不使用信封**：controller 直接返回资源，错误用 RFC 9457 Problem Details，见
[contract-generation-and-errors](../explanation/contract-generation-and-errors.md)。

### 3. 注册路由

在 `src/app.module.ts` 的 `RouterModule.register()` 中加路由前缀映射；controller 上用裸资源路径，
前缀集中配置。用户级模块挂 `user` 前缀。

### 4. 迁移数据库（如需要）

```bash
pnpm db:migrate:all     # 生成 client + 迁移 dev 与 test 两个库
```

### 5. 补 e2e（不可省）

沿 `test/` 既有模板补齐两条约定用例：

- 每个资源端点必须有「跨用户访问 → 404」；
- 每个 list 端点必须有 limit 上限用例。

### 6. 验证

```bash
pnpm lint:check          # oxlint + eslint --max-warnings=0
pnpm typecheck           # 含 spec 与 test
pnpm build
pnpm test:ci
pnpm export:openapi      # 确认新端点出现在合同里
pnpm docs:verify && pnpm docs:links
```

### 7. 更新文档

- 追加今日 `docs/logs/migration-log/YYYY-MM-DD.md` 条目。
- 在 `src/modules/<module>/README.md` 写下模块意图、边界、依赖方向与陷阱——模块契约的唯一归宿
  就在这里（`docs:verify` 检查每个模块目录都有 README）。
- API 合同由 `docs/reference/generated/openapi.json` 承接，不另建合同文件。
- 重大架构决策才写 ADR；普通新模块不需要。
