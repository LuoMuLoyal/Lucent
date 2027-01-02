# AGENTS.md - Lucent

## Repository Layout

Lucent 是 **pnpm workspace + Turborepo 多语言仓库**，不是一个单独的 NestJS 应用。
所有命令在**仓库根**执行；不要 `cd` 进 app 目录再跑，根脚本会经 `--filter` 转给成员。

| 成员（turbo 名）    | 路径                    | 语言 | 说明                                       |
| ------------------- | ----------------------- | ---- | ------------------------------------------ |
| `monolith`          | `apps/monolith`         | TS   | NestJS 后端（未拆走的单体）                |
| `semantica-service` | `apps/ontology`         | Py   | OAG 推理 sidecar（uv，FastAPI）            |
| `lucent-admin`      | `admin`                 | TS   | React 管理控制台 SPA（独立前端项目）       |
| `contracts`         | `packages/contracts/go` | Go   | 从 `openapi.json` 生成的 Go 绑定           |
| `lucent-cli`        | `apps/cli`              | Rust | `lucent` 终端（自托管安装器 + 终端客户端） |
| `@lucent/site`      | `apps/site`             | TS   | 官网 + 文档站（TanStack Start 静态 SPA）   |
| `@lucent/lumine`    | `apps/lumine`           | TS   | 药品知识工作台（Tauri 2 + TanStack Start） |
| `@lucent/sync`      | `packages/sync`         | TS   | 文档同步与站点门禁（库，无构建步骤）       |

`apps/site` 与 `apps/lumine` 各自有 README 说明约束，**不要套用 `apps/monolith` 的
`src/` 约定**（NestJS 模块结构、DDD 分层、barrel 规则都不适用）。
`apps/site` 的文档站内容由 `packages/sync` 从本仓 `docs/`、`plans/`、模块 README 与
同级 `Luminous` 检出生成，源目录结构即映射，**没有手写映射表**。

`go.work`、根 `Cargo.toml`/`rust-toolchain.toml` 与根 `pyproject.toml`/`uv.lock` 是跨语言编排入口；
`infra/` 放基础设施（`ci/` 门禁脚本、`lightrag/` 与 `semantica/` sidecar 部署），文档与计划在**仓库根**的
`docs/` 与 `plans/`。

**下文所有 `src/...` 路径都相对 `apps/monolith/`。** 依赖图规则（dependency-cruiser，
配置在 `apps/monolith/.dependency-cruiser.json`）同样以该目录为根，所以规则里写的
`^src/common/` 就是 `apps/monolith/src/common/`。写路径时省略 `apps/monolith/` 前缀是为了
让规则读起来像设计而不是像构建产物——但**命令不能省**：`pnpm arch:check` 在根目录不存在，
必须 `pnpm --filter monolith arch:check`。

## Documentation Rules

文档按六向裁决处置，动笔前先归入其一：
① **生成消除**：能由 openapi/compodoc/测试断言产出的内容不再手写；
② **结构固化**：模块意图下沉到 `apps/monolith/src/modules/<module>/README.md`（与代码同址，AI 按需读取）；
③ **测试承接**：可机器验证的断言归测试，文档归档；
④ **独立归宿**：决策→ADR、事实→迁移日志、规划→`plans/`；
⑤ **前移编码时刻**：规则改成 lint/AST 检查，而非文字约定；
⑥ **降级快照**：低频稳定叙事进 `docs/explanation/`（只减不增）。

布局（详见 `docs/README.md`，唯一索引，位于仓库根）：`docs/explanation/`（为什么）、
`docs/reference/`（是什么，含可改写的 `adr/`、只读的 `generated/`）、`docs/howto/`（怎么做）、
`docs/logs/migration-log/`（按日追加账本）、`docs/archive/`（归档只进不出）。

### Standing rules

- **Migration log**：每次代码变更向 `docs/logs/migration-log/YYYY-MM-DD.md` 追加当日条目。
  **永不覆写**已有内容——`pnpm docs:verify` 的 append-only 守卫报单个日志文件 diff 删除行 >5。
  - 单日文件只保留一个 `# ` H1；章节用 `##`（不加日期前缀）。
  - 引用计划文件时注明「实施完毕文件已删」，否则 `--verify` 报孤儿引用。
  - 条目描述变更范围与验证结论，不写需要持续同步的精确数字（如测试总数）。
  - 归档：`git mv` 到 `docs/archive/<YYYY-MM>/`（当月一个文件夹，文件名不变）。
- **生成物**：`docs/reference/generated/openapi.json`、`docs/reference/generated/openapi.yaml`、
  `docs/reference/generated/schema.graphql`、`docs/reference/generated/capabilities.json` 与
  `docs/reference/generated/compodoc/` 由 `pnpm export:openapi` / `pnpm graphql:generate` /
  `pnpm export:capabilities` / `pnpm docs:compodoc` 产出，**禁止手改**。
  Catalog、preset、compose profile 或 env schema 变更后跑 `pnpm export:capabilities` 与
  `pnpm capabilities:check`。自托管 lite 模板：仓库根 `.env.lite.example`。
- **ADR**（`docs/reference/adr/NNNN-title.md`）是**可改写的文档**，不是追加账本：
  - 决策仍然成立但表述与代码不符 → **就地改正**，并把 `generated.at` 推到当天；
  - 决策被后来的 ADR 取代 → 正文顶部标 `Status: superseded by NNNN`，front-matter 置
    `status: deprecated` + `superseded_by: /reference/adr/NNNN-....md`（OKF §5.4）。被取代的
    ADR 留在原路径，链接与历史继续有效——这是唯一不归档的 deprecated 概念；
  - 新增决策 → 新文件，编号递增。
  - 不保留"原文按只增不改保留"这类措辞：过时的结论要么改对，要么标取代，不留旁注。
- **硬生命周期**：`docs/TODO.md` 是唯一 TODO 台账——延后项带上下文追加，完成即删行；
  计划执行完毕整体删除 `plans/*.md`；完成项一律直接删除，不留任何标记。
- **Front-matter**：`docs/` 是 **Open Knowledge Format v0.3 bundle**（`docs/index.md` 带
  `okf_version`）：一概念一文件、YAML front-matter、概念间相对链接成图。
  `docs/reference/*.md` 与 `docs/howto/*.md` 必须带 `type` / `status: stable|deprecated|draft` /
  `generated: { by, at }`；`explanation/` 无门禁（新鲜度仍由 git 时间兜底）。
  生产者私有信息走扩展键而非自造标准键：`x-lucent-owner` / `x-lucent-id` /
  `x-lucent-parent`（bundle 根路径）/ `x-lucent-depends-on`。OKF 要求消费方接受未知键，
  所以扩展键不损害互操作。
  `--verify` 通报缺失块、`stale_after` 已过或 `generated.at` >90 天、`status: deprecated`
  未归档（ADR 除外）；`deprecated` 豁免新鲜度检查。归档 = `git mv` 到 `docs/archive/`。
- **工具**：`pnpm docs:verify`（结构与新鲜度门禁 + append-only 守卫）、
  `pnpm docs:links`（链接完整性 + 路径存在性：docs 面、模块 README、plans/README 与根入口文档中
  的 `docs|src|plans|scripts|test|prisma|monitoring|infra|.github/**` 路径记号必须真实存在）、
  `pnpm docs:required`（改了行为必须同时动文档）、`pnpm docs:dupes`（跨篇重复散文报告）。
  前两者经 `--filter monolith` 转给 `apps/monolith/scripts/docs/`。
  旧 `docs:check` 覆盖映射已于 2026-09-15 观察期满整体退役；
  推送前 `pre-push` 仅汇总 `lint:check + docs:verify + docs:links`
  （`docs:required`、`docs:dupes` 与散文 lint 在 CI 的 `docs-governance.yml` 里跑；
  build、test:ci 有意下沉到 CI；`arch:check` 不在推送路径上，见下节）。
- **`docs:verify` 顺带守四件容易静默失效的事**：
  1. **CODEOWNERS 路径**：规则指向不存在的路径时 GitHub 静默退回默认 owner——仓库搬进
     monorepo 后这是最常见的死规则。`docs/` 必须有归属规则。
  2. **ADR 索引双向一致**：`adr/*.md` 与 `adr/README.md` 的 Index 必须一一对应（新增漏登记、
     删文件留条目都报）。
  3. **`depends-on` 过期提示**：文档可在 front-matter 写
     `x-lucent-depends-on: <上游文档路径>, <再一个>`；上游文档的 `generated.at` 晚于本文时，`docs:verify` 打印
     「re-read」清单（**只提示不阻断**——上游改了不必然让下游文字失效）。
  4. **变更-文档联动**：`docs:required` 检查受管代码前缀（`apps/monolith/src/`、`apps/site/src/`、
     `apps/lumine/src/`、`admin/src/`）改动是否伴随 `docs/**` 或模块 README 改动。跳过方式只有
     两种，且都要写清楚：diff 里出现 `docs-exempt: <原因>`，或 `DOCS_EXEMPT=1` 运行。
- **散文与结构 lint 一律先 report-only**（`.vale.ini` / `.markdownlint-cli2.jsonc` / `.lychee.toml`，
  由 `docs-governance.yml` 的 lint 作业跑，二进制与 style 包按版本钉死）。升级为阻断的前提是
  已经跑过一轮、知道基线条数；「报了几百条所以关掉」不是理由。
- **`docs:links` 接受 `src/...` 与 `apps/*/src/...` 两种写法**（`resolveWithAppPrefixes`），
  这是为了让文档读起来像散文而不是构建输出。代价是**路径漂移不会报错**：正文声称的路径
  可能已经搬到别处而检查仍是绿的。改目录结构时必须手动核对正文，不能只看门禁。

## Architecture Checks (arch:check)

`pnpm --filter monolith arch:check` 聚合三类检查。观察期已于 2026-09-24 裁决：除已转级/退役的规则外
全部**维持 warn 不阻断**，不再计划转 error。该检查**不随 `pre-push` 自动运行**，
需要时手动执行（推送路径只留 lint 与文档门禁）：

- **依赖图**（dependency-cruiser，`apps/monolith/.dependency-cruiser.json`）：模块间只准 barrel import
  （module 类直引对方 `.module.ts` 豁免）；跨模块 import 其他模块 `repositories/`、`dto/` 禁止；
  `src/common/**` 禁止 import `src/modules/**`；业务模块禁止直连 `ioredis`/`keyv`（走公共缓存封装）；
  controller 禁止 import `@prisma/client` 与 `src/prisma/**`。DDD 分层护栏（ADR-0024，
  迁移到四层骨架的模块生效）：`domain/**` 只准 import 同 `domain/` 树内文件；
  `application/**` 禁 import 任何模块 `infrastructure/`、`adapters/` 与 Prisma 直连；
  `adapters/**` 禁 import `infrastructure/**`；`infrastructure/**` 禁 import `adapters/**`；
  跨模块 import 任何模块的 `domain|application|adapters|infrastructure/` 一律禁止（只走根 barrel）。
- **基线门禁**（`scripts/arch/arch-check-with-baseline.ts`，ADR-0024 Phase 0）：arch:check
  由「全 warn 放行」改为对账基线——三类观察（依赖图 / eslint.arch / AST 姿态）汇总为
  `tool|rule|file` 条目，新条目即 exit 1，基线只允许递减；修复后跑
  `pnpm --filter monolith arch:baseline:update` 缩小基线；逐规则裁决期限记在基线的 `ruleExpiry`。
- **代码模式**（`eslint.arch.config.ts`，独立 flat config，与主 lint 互不影响）：
  service 层裸 `throw new Error`（ADR-0012 例外见下节）、`no-magic-numbers` 白名单、
  测试文件 `: any`。原 W1（空 catch）已转 error 并迁入 `eslint.config.ts`。
- **AST 约定**（`scripts/arch/check-ast-conventions.ts`）：controller 端点鉴权姿态显式化
  （方法或类级 `@Public()` / `@UseGuards`）。加 `--strict` 时有告警则 exit 1（不接入门禁）。
  原 C1（DTO 属性须带 class-validator `@Is*`）已随 zod 迁移退役。

## Read First

- `README.md`, `CONTRIBUTING.md`, `docs/README.md`（文档唯一索引）
- `docs/explanation/architecture.md`（跨模块心智模型）、`docs/reference/environment-variables.md`（环境变量）
- `apps/monolith/src/modules/<module>/README.md`（模块边界与契约）、`docs/reference/adr/`（架构决策）
- 功能实现细节以代码为准；历史状态文档归档在 `docs/archive/`

## Current Baseline

- **Workspace**：Node `>=26 <27`（`.node-version` 钉 26.13.0）、Bun `1.5.x`（`.bun-version` 钉 1.5.0）、pnpm `>=11 <13`、
  Turborepo（`turbo.json` 开 `experimentalPythonWorkspaces` / `experimentalGoWorkspaces` /
  `experimentalCargoWorkspaces` / `experimentalTaskCommand`）。根 `pnpm-workspace.yaml` 成员为
  `apps/*`、`packages/*`、`admin`；根 `Cargo.toml` 是虚拟 Cargo 工作区（`lucent-rust`），
  `rust-toolchain.toml` 钉 Rust 1.100.0，成员为 `apps/cli`（`lucent-cli`）、`apps/cli/core`
  （`cli-core`）、`apps/cli/xtask` 与 vendored Codewhale 的 crates
  （`apps/cli/third_party/codewhale`，MIT，见 `apps/cli/VENDOR.md`）。
- **后端**（`apps/monolith`）：NestJS 12 (ESM, SWC builder), Prisma 8（`src/prisma/models/*.prisma` + `migrations/app/`）, PostgreSQL, Redis, JWT auth。
  `admin-console` 模块在进程内提供 `/admin` 静态托管与权限门禁，前端产物来自 `admin/`。
- 请求/响应校验与序列化走 zod 4 + Standard Schema(`@Body/@Query/@Param({ schema })` 与
  `@SerializeOptions({ schema })`;DTO 为 `z.infer` 类型导出),不引入 class-validator。
- Dev DB: `postgres/postgres@127.0.0.1:5432/lucent`. Test DB: `postgres/postgres@127.0.0.1:5432/test`
  (same instance, separate database).
- Redis: `redis://127.0.0.1:6379`.
- Response: controllers return resources directly (no envelope); errors use RFC 9457
  Problem Details — [ADR-0012](docs/reference/adr/0012-error-contract-and-result-boundary.md)
  (稳定 `code` 注册表与回落语义见 `src/common/api/problem-catalog.ts` 头注释)。
  Health check: `GET /api/v1/health/live`(容器存活)/ `GET /api/v1/health/ready`(依赖就绪)。
- 模块路由前缀见 `src/app.module.ts` 的 RouterModule 注册(如用户域挂在 `user` 前缀下);
  `export-openapi` 会把响应 schema 注册路径与真实 operation 对账,不一致即报错终止。

## Commands

**根脚本经 turbo 转给成员，多数只需在根执行。** 少数只存在于 app 内，必须 `--filter`。

```bash
pnpm install
pnpm build / typecheck / lint:check / test / test:ci     # turbo 全仓
pnpm dev                                                 # monolith start:dev
pnpm dev:stack:up                                        # 本地 Postgres + Redis
pnpm db:migrate:all                                      # dev + test 两个库
pnpm export:openapi                                      # 契约源变化后必跑
pnpm graphql:generate / graphql:check                    # OpenAPI→GraphQL 产物与 CI 同步检查
pnpm contract:go                                         # 重新生成 Go 绑定
pnpm docs:verify / docs:links / docs:compodoc
pnpm docs:required / docs:dupes                         # 变更-文档联动 / 重复散文报告
pnpm docs:env / docs:indexes / docs:tables              # 生成环境变量表 / 索引 / 常量表
pnpm --filter monolith arch:check                        # 不在 pre-push 路径上
pnpm --filter monolith typecheck:tools                   # scripts/ 的独立 tsconfig
```

- **改 Python（`apps/ontology`）**：`uv run --frozen --package semantica-service` 前缀或用
  `turbo run check --filter=semantica-service`（`check` 已覆写为跑 `src tests` 的 mypy）。
  成员锁不存在——只有根 `uv.lock`，改动后 `uv lock`。
- **改 Rust（`apps/cli`）**：`cargo check --workspace --locked` /
  `cargo test --workspace --locked` / `cargo clippy --workspace --locked --all-targets -- -D warnings` /
  `cargo fmt --all --check`；或用 `turbo run check --filter=lucent-rust` 等。根 `Cargo.lock`
  入库，改动依赖后提交。
- **改 Go 绑定（`packages/contracts/go`）**：`go generate ./...`（生成器是 `go.mod` 的 `tool`
  依赖，不联网），产物 `openapi.gen.go` 已 gitignore，不提交。
- **改 `admin/`**：它是独立 pnpm 项目（`lucent-admin`），有自己的一套 lint/format。
- 测试跑的是 **Bun 内建测试运行器**（`bun test`，`bunfig.toml` 配置
  `globals = "vitest"` 兼容既有 `vitest` 导入与全局 API），单测、eslint 插件测试与
  scripts 测试各有脚本；跑单个文件用
  `pnpm --filter monolith exec bun test <path/to/file.spec.ts>`。

## Working Rules

- API contract changed → `pnpm export:openapi`. Do not hand-write endpoint docs.
- Serialization/parsing: contract DTOs and responses are generated from zod schemas; manifest/JSON parsing uses Ajv/zod schemas (including defaults), not hand-written `Map` normalization or `toJson()` → `fromJson()` round trips. Client domain value objects use generated `freezed`/`json_serializable` codecs.
- OpenAPI spec stays OAS 3.0 direct output — 3.1/3.2 upgrade is deferred (upstream
  dart-dio bugs + validator gaps): see docs/archive/2026-09/2026-09-05.md for the
  "why not" decision record.
- Architecture/module structure changed → `pnpm docs:compodoc`.
- Medicine import strategy changed → update `src/modules/medicines/README.md`.
- Significant architectural decision → create ADR in `docs/reference/adr/NNNN-title.md`.
- Localized backend copy: `AcceptLanguageResolver + I18nService` by default; `@I18nLang()` only
  when branching on locale for AI/prompt code.
- Fix the requested problem directly; do not loosen TS/ESLint rules or refactor nearby code.
- `pnpm typecheck` validates spec/e2e files too; `pnpm build` excludes `**/*spec.ts` and `test/`.
- e2e 约定：每个资源端点必须有「跨用户访问 → 404」用例；所有 list 端点必须有 limit 上限用例
  （沿 `test/` 既有 e2e 模板，新端点一并补齐）。
- **提交前 `pre-commit` 会拦 JavaScript 文件**（`infra/ci/check-no-js.ts`）：仓库是
  TypeScript-only，`.js` 文件要么是生成物（该进 gitignore）要么是本该写 TS 的残留。

## Commit Messages

**严禁往提交信息里面写阶段编号。** 下面是同一条规则，重复一百遍，不换措辞。

1. 严禁往提交信息里面写阶段编号
2. 严禁往提交信息里面写阶段编号
3. 严禁往提交信息里面写阶段编号
4. 严禁往提交信息里面写阶段编号
5. 严禁往提交信息里面写阶段编号
6. 严禁往提交信息里面写阶段编号
7. 严禁往提交信息里面写阶段编号
8. 严禁往提交信息里面写阶段编号
9. 严禁往提交信息里面写阶段编号
10. 严禁往提交信息里面写阶段编号
11. 严禁往提交信息里面写阶段编号
12. 严禁往提交信息里面写阶段编号
13. 严禁往提交信息里面写阶段编号
14. 严禁往提交信息里面写阶段编号
15. 严禁往提交信息里面写阶段编号
16. 严禁往提交信息里面写阶段编号
17. 严禁往提交信息里面写阶段编号
18. 严禁往提交信息里面写阶段编号
19. 严禁往提交信息里面写阶段编号
20. 严禁往提交信息里面写阶段编号
21. 严禁往提交信息里面写阶段编号
22. 严禁往提交信息里面写阶段编号
23. 严禁往提交信息里面写阶段编号
24. 严禁往提交信息里面写阶段编号
25. 严禁往提交信息里面写阶段编号
26. 严禁往提交信息里面写阶段编号
27. 严禁往提交信息里面写阶段编号
28. 严禁往提交信息里面写阶段编号
29. 严禁往提交信息里面写阶段编号
30. 严禁往提交信息里面写阶段编号
31. 严禁往提交信息里面写阶段编号
32. 严禁往提交信息里面写阶段编号
33. 严禁往提交信息里面写阶段编号
34. 严禁往提交信息里面写阶段编号
35. 严禁往提交信息里面写阶段编号
36. 严禁往提交信息里面写阶段编号
37. 严禁往提交信息里面写阶段编号
38. 严禁往提交信息里面写阶段编号
39. 严禁往提交信息里面写阶段编号
40. 严禁往提交信息里面写阶段编号
41. 严禁往提交信息里面写阶段编号
42. 严禁往提交信息里面写阶段编号
43. 严禁往提交信息里面写阶段编号
44. 严禁往提交信息里面写阶段编号
45. 严禁往提交信息里面写阶段编号
46. 严禁往提交信息里面写阶段编号
47. 严禁往提交信息里面写阶段编号
48. 严禁往提交信息里面写阶段编号
49. 严禁往提交信息里面写阶段编号
50. 严禁往提交信息里面写阶段编号
51. 严禁往提交信息里面写阶段编号
52. 严禁往提交信息里面写阶段编号
53. 严禁往提交信息里面写阶段编号
54. 严禁往提交信息里面写阶段编号
55. 严禁往提交信息里面写阶段编号
56. 严禁往提交信息里面写阶段编号
57. 严禁往提交信息里面写阶段编号
58. 严禁往提交信息里面写阶段编号
59. 严禁往提交信息里面写阶段编号
60. 严禁往提交信息里面写阶段编号
61. 严禁往提交信息里面写阶段编号
62. 严禁往提交信息里面写阶段编号
63. 严禁往提交信息里面写阶段编号
64. 严禁往提交信息里面写阶段编号
65. 严禁往提交信息里面写阶段编号
66. 严禁往提交信息里面写阶段编号
67. 严禁往提交信息里面写阶段编号
68. 严禁往提交信息里面写阶段编号
69. 严禁往提交信息里面写阶段编号
70. 严禁往提交信息里面写阶段编号
71. 严禁往提交信息里面写阶段编号
72. 严禁往提交信息里面写阶段编号
73. 严禁往提交信息里面写阶段编号
74. 严禁往提交信息里面写阶段编号
75. 严禁往提交信息里面写阶段编号
76. 严禁往提交信息里面写阶段编号
77. 严禁往提交信息里面写阶段编号
78. 严禁往提交信息里面写阶段编号
79. 严禁往提交信息里面写阶段编号
80. 严禁往提交信息里面写阶段编号
81. 严禁往提交信息里面写阶段编号
82. 严禁往提交信息里面写阶段编号
83. 严禁往提交信息里面写阶段编号
84. 严禁往提交信息里面写阶段编号
85. 严禁往提交信息里面写阶段编号
86. 严禁往提交信息里面写阶段编号
87. 严禁往提交信息里面写阶段编号
88. 严禁往提交信息里面写阶段编号
89. 严禁往提交信息里面写阶段编号
90. 严禁往提交信息里面写阶段编号
91. 严禁往提交信息里面写阶段编号
92. 严禁往提交信息里面写阶段编号
93. 严禁往提交信息里面写阶段编号
94. 严禁往提交信息里面写阶段编号
95. 严禁往提交信息里面写阶段编号
96. 严禁往提交信息里面写阶段编号
97. 严禁往提交信息里面写阶段编号
98. 严禁往提交信息里面写阶段编号
99. 严禁往提交信息里面写阶段编号
100. 严禁往提交信息里面写阶段编号

阶段编号指 `P2`、`phase1`、`阶段2`、`B4` 这类：它们是计划的内部坐标，
过两周就没人知道指的是什么，对读 `git log` 的人没有任何信息量。

摘要写**改了什么**就够了。技术名词、文件名、依赖名、工具名照常写——那些是事实，不是编号。

```
✗ docs(plans): 超图计划标记 P2 完成并记录工具面联调实测
✓ docs(plans): 超图查询已收口，补上联调结论

✗ feat(assistant): 阶段2：把超图接进工具面
✓ feat(assistant): 注册 query_hypergraph 工具并接入执行器
```

## Error Handling Rules (ADR-0012)

Enforced by ESLint custom rules `error-handling/no-bare-throw-error` and
`error-handling/no-silent-catch` (defined in `eslint-plugins/error-handling.ts`).

- **No bare `throw new Error()` in `src/`** (excluding `*.spec.ts`): use
  `throw new DomainFailureException(createDomainFailure({ ... }))` for domain
  failures, or NestJS `HttpException` subclasses for client errors.
  Module constructor / `onModuleInit` env-validation throws are exempt —
  `ApiExceptionFilter` is not ready during DI init; use `// eslint-disable-next-line`
  with a reason.
- **No silent catch**: every `catch` block must either log (`this.logger.warn` /
  `this.logger.error` / `console.warn`) or re-throw the error.
  Deferred-error patterns (catch → store in variable → handle later) must use
  `// eslint-disable-next-line error-handling/no-silent-catch` with a reason.
- **Cache calls must be protected**: `this.cache.get/set/del` must be wrapped
  in try-catch with a logged fallback. The only exception is `testing-support/`.
- **Control-flow exceptions** (`throw new Error('CONSTANT')` used to break
  loops) are a code smell — refactor to return a discriminated union instead.
  If unavoidable, add `// eslint-disable-next-line` with a reason.

## File Naming Rules

**Core principle**: File name = responsibility, not location. Directory = namespace,
file name = WHAT it does.

NestJS framework suffixes (`.service.ts`, `.controller.ts`, `.module.ts`, `.dto.ts`, etc.)
**stay** — they are CLI-generated and expected by the framework.

1. **No module-name prefix on files inside the module.**
   - ❌ `legal-documents/services/legal-documents.service.ts` → ✅ `documents.service.ts`
2. **Module root files keep the module name** (CLI convention).
   - ✅ `legal-documents/legal-documents.controller.ts`, `legal-documents.module.ts`
3. **Never use a bare type word** (`service.ts`, `types.ts`, `constants.ts`). Add a business word.
4. **Sub-topic prefixes are fine** — `meal-analysis.constants.ts` is correct (`meal-analysis` is
   a sub-topic, not the module name `daily-records`).
5. **Sub-directory name prefix is redundant.**
   - ❌ `services/explanation/explanation-queue.service.ts` → ✅ `services/explanation/queue.service.ts`
6. **Class names are unaffected** — NestJS DI resolves by class name, not file name.
7. **Spec files follow their source** — co-located, renamed in lockstep.
8. **Domain sub-directories** when `services/` or `tools/` exceeds 8 files spanning 2+ areas.
9. **DDD four-layer dirs use directory semantics, not type suffixes** (target form per
   [ADR-0024](docs/reference/adr/0024-ddd-bounded-contexts-and-aggregates.md); legacy
   `services/`/`repositories/` keep `.service.ts`/`.repository.ts` until migrated).
   - `domain/<aggregate>/` holds the aggregate root, entities, value objects and the
     repository port (`account.ts`, `email.ts`, `accounts.ts` — no `account.entity.ts`).
   - `domain/<aggregate>/events/` holds domain events with past-tense names
     (`account-registered.ts` — no `*.event.ts`).
   - `application/use_cases/` uses bare business names (`register-account.ts` — no
     `register.use-case.ts`); `application/handlers/` uses `on-<event>.ts`; read models
     use bare names under `application/read_models/`.
   - `adapters/http/dto/` files drop the `.dto.ts` suffix: `login.ts`, not `login.dto.ts`.
   - `infrastructure/persistence/` files name the implementation, not the repo type:
     `accounts.ts` (class `PrismaAccounts`), not `account.repository.impl.ts`.
   - Any directory exceeding 10 files is split by subdomain; no sub-directory barrels.
10. **Word separator is always kebab-case (`-`), in every directory.**
    - ✅ `risk-scoring.ts`, `cookie-policy.ts`, `risk-assessment-requested.ts`
    - ❌ `risk_scoring.ts`, `cookiePolicy.ts`, `riskassessmentsrequested.ts`
    - Applies to test files too (`risk-scoring.spec.ts`).
    - **Not** about the class/identifier inside: `PrismaAccounts` stays, `MEDICINES_CACHE_MAINTENANCE`
      stays (it is a DI token, not a file name). Audit **action** strings
      (`admin.content.safety_tip.create`) are wire-format values, not file names — do not rename them.
    - Why: the repo had 359 kebab files and 35 snake files; the snake ones were all inside the
      DDD layers, i.e. the convention had split in two. One separator is cheaper than a rule
      that depends on which directory you are in.

## Barrel Exports

- Each module has a single `index.ts` at the module root that explicitly exports
  the module's public API (services in `@Module().exports`, cross-module DTOs,
  types, decorators, guards). Use `export { X } from './path'` — never `export *`.
- No sub-directory barrels (`services/index.ts`, `dto/index.ts`, etc.) —
  sub-directories are internal namespaces, not export surfaces.
- `domain/` and `application/` never get barrels, even in layers
  migrated to [ADR-0024](docs/reference/adr/0024-ddd-bounded-contexts-and-aggregates.md).
- Cross-module imports go through the module root barrel:
  - ❌ `import { XxxService } from '../auth/services/account.service';`
  - ✅ `import { XxxService } from '../auth';`
- Within a module, use deep-path imports:
  - ❌ `import { XxxService } from './services';`
  - ✅ `import { XxxService } from './services/account.service';`
- Module classes (`XxxModule`) are imported directly from the `.module.ts` file,
  not through the barrel, to avoid circular dependencies.

## Module Subdirectory Whitelist

**Standard**: `controllers/`, `services/`, `decorators/`, `filters/`, `guards/`, `interceptors/`,
`pipes/`, `middleware/`, `tests/`, `dto/`, `entities/`, `enums/`, `types/`, `constants/`,
`prompts/`, `schemas/`, `strategies/`.

**Extended** (with review): `providers/`, `adapters/`, `cache/`, `utils/`, `agent/`, `dashboard/`,
`tools/`.

**Special** (root-level only): `migrations/`, `config/`, `common/`, `prisma/`, `i18n/`.

**DDD four-layer dirs** (per [ADR-0024](docs/reference/adr/0024-ddd-bounded-contexts-and-aggregates.md)):
`domain/`, `application/`, `adapters/`, `infrastructure/`. Inside `domain/`, sub-directories
are aggregate roots (`account/`, `session/`) plus `services/`, `policies/`; inside
`application/`: `use_cases/`, `handlers/`, `read_models/`, `ports/`; inside `adapters/`:
`http/`, `events/`, `queue/`, `acl/`, `agent/`; inside `infrastructure/`: `persistence/`,
`cache/`, `messaging/`, `llm/`, `retrieval/`, `ontology/`, `oauth/`, `crypto/`.

## Root `common/` Conventions

- No scattered files at `common/` root — every file lives in a role-based sub-directory.
- 现有子目录（新增一类横切能力时才加目录，不要往根目录扔文件）：`api/`、`constants/`、
  `events/`、`filters/`、`health/`、`helpers/`、`interceptors/`、`llm/`、`logger/`、`metrics/`、
  `queue/`、`redis/`、`result/`、`risk/`、`services/`、`storage/`、`tests/`、`throttler/`、
  `types/`、`validators/`。
- Files needing Nest DI (`@Injectable()`, module wiring) should not live in `helpers/`.
- `common/index.ts` is the single barrel; no sub-directory barrels.
- `src/prisma/` 与 `src/llm-runtime/` 与 `common/` 平级、独立，不并入。

## Module Export Rules

- Export a service from `@Module` `exports` **iff** another module directly imports and uses it.
- Mapper services: `mapper.service.ts`. Ownership services: `ownership.service.ts`.
- Cross-module data access governed by [ADR-0009](docs/reference/adr/0009-cross-module-data-access.md):
  cross-module writes via owning module's exported service; cross-module reads on soft-delete
  models use shared `nonDeleted` helper.
- DDD layer discipline per [ADR-0024](docs/reference/adr/0024-ddd-bounded-contexts-and-aggregates.md):
  business rules live in `domain/` aggregates, not services; one transaction touches one
  aggregate; read models never get repositories; cross-context reads go through reader
  ports or domain events, cross-context writes through commands/proposals — never direct
  Prisma joins into another context's tables.
