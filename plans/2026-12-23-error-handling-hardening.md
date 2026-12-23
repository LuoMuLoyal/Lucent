---
title: 错误处理加固（全栈 Result 边界与最严门禁）
---

# 错误处理加固（全栈 Result 边界与最严门禁）

> 状态：**待实施**。2026-12-23 起草。
> 范围：`Lucent`（NestJS + Fastify）与 `Luminous`（Flutter/Dart），含当前在途的 GraphQL
> 网关与生成的 GraphQL 客户端。实施完毕后删除本文件（`AGENTS.md`）；其它文档不要链接本路径。
>
> 目标：把错误处理收紧到**一种契约、一个 Result 边界、一套可机器检查的门禁**。
> 预期可恢复的领域失败一律走 Result；异常只留在真正的边界（框架/基础设施/编程错误），
> 并且必须被记录、映射、可观测；不允许裸 `throw new Error()`、静默 `catch`、未消费的
> `ResultAsync`、泄露 SQL/堆栈/内部宿主信息的 Problem Details/GraphQL 错误。

## 一、调查结论（2026-12-23）

### 1.1 现有基础与仍然存在的缺口

**Lucent**

- 契约事实源：`docs/reference/adr/0012-error-contract-and-result-boundary.md`（已部分取代
  ADR-0003）定义 RFC 9457 Problem Details、稳定 `code` 注册表与 Result 边界；稳定错误码
  注册表与回落实现在 `src/common/api/problem-catalog.ts` 与 `src/common/api/status-fallback.ts`。
- Result 入口：`src/common/result/index.ts` 只从 `neverthrow` 再导出 `Result/ResultAsync/
ok/err/okAsync/errAsync/fromPromise`，并提供 `DomainFailure`、`DomainFailureException`、
  `unwrapResult`、`mapUnknownToInternalFailure()`、`mapUnknownToDependencyFailure()`。
  业务代码原则上只能从该入口取 Result 类型。
- 门禁：`eslint-plugins/error-handling.ts` 已有 `error-handling/no-bare-throw-error` 与
  `error-handling/no-silent-catch`；`eslint.config.ts` 仍保留一组按文件关闭规则的 override
  块（如 `problem-catalog.ts`、`redis-url.ts`、`queue.factory.ts`、`environment.validation.ts`、
  `smtp.transport.ts`、`setup-app.ts` 等），说明存量代码尚未完全收口。
- 存量仍有：平台/基础设施 helper 裸 `throw new Error()`；若干 `catch { ... }` 通过
  `eslint-disable` 豁免或只做隐式回落；部分模块服务仍用 `throw new DomainFailureException`
  作为控制流，而不是把失败放进 `ResultAsync` 链；`ResultAsync` 的消费点与映射点分散。
- 新增的 GraphQL 网关（`src/modules/graphql/`）已经用 `GraphqlRestFetcher` 把 REST
  Problem Details 转成 `GraphQLError.extensions`，但错误转换、解析失败与执行兜底仍需集中到
  同一套契约 helper 并纳入本计划门禁；`openapi-to-graphql` 生成的 resolver 委托 REST，
  因此它的错误边界必须与 REST/SSE 的稳定 `code` 完全一致。

**Luminous**

- Result 现状：`fpdart` 已在 `pubspec.yaml`（`^1.2.0`，锁定解析到当前稳定版 1.2.0）；
  仓库已有 `LucentFailure`、`LucentFailureFromWire`、`LucentErrorMapper`，多数 repository
  返回 `TaskEither<LucentFailure, T>`，`domain/` 不依赖框架/网络类型。
- 缺口：网络层/对象上传/SSE/auth interceptor 仍混用 `throw LucentFailure` 与
  `LucentFailureException` 的边界表达；`LucentErrorMapper` 仍保留旧
  `LucentApiException` 兼容分支；若干 `catch` 使用静默回落；GraphQL 客户端与插件桥需要
  统一把 `errors[].extensions` 映射为同一个 `LucentFailure`，不允许自定义第二套错误文本分支。
- 架构门禁已有 `tool/luminous_lints` CLI 与 `scripts/arch/guard.dart`（层依赖/循环依赖），
  但尚未把错误处理规则（静默 catch、未消费 Result、边界外裸异常）纳入本地检查。

### 1.2 依赖与最佳实践结论

| 项                 | 结论                                                                                                                                                                                                                                                                          | 依据/备注                                                                                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lucent Result 库   | 继续使用 `neverthrow` **8.2.0**（当前锁定版本，已是稳定版；不引入替代 Result 库）                                                                                                                                                                                             | ADR-0012 已否决 `@backendkit-labs/result`、`@sapphire/result`、`antithrow`；尤其禁止其 NestJS `ResultInterceptor`/`{ok,data}` 适配                                                                    |
| Luminous Result 库 | 继续使用 `fpdart` **1.2.0**（`^1.2.0`；不采用仍在 dev 的 2.x）                                                                                                                                                                                                                | `pub.dev` 最新稳定版为 1.2.0；`Either<TaskEither>` 与仓库既有分层一致                                                                                                                                 |
| Lint 辅助          | 评估 `eslint-plugin-neverthrow` **1.1.4**（devDependency）；若与 ESLint 10 flat config/项目包装不兼容，则在现有 `eslint-plugins/error-handling.ts` 内实现等价规则，不引入运行时依赖                                                                                           | `must-use-result` 对应「Result 必须被消费」；`no-throw-in-result-function` 对应 Result 边界                                                                                                           |
| RFC 9457           | 维持 Lucent 现有传输契约：`application/problem+json`，`type/title/detail/code` + 可选 `errors/retryable/retryAfter/traceId`；HTTP status 是唯一传输权威（不在 body 重复 status），不泄露堆栈/SQL/内部地址/密钥                                                                | ADR-0012；RFC 9457 的 type/title/detail/status 与扩展成员；现有客户端与 OpenAPI 已按此契约生成。GraphQL 错误在 `errors[].extensions` 使用同一稳定 `code` 与相同可选元数据；SSE 的 `event: error` 同理 |
| 异常原则           | 预期业务失败 → `Result/ResultAsync` 或 `TaskEither`；基础设施/第三方/框架/编程错误 → 在边界被捕获并翻译为带 `cause` 的 `DomainFailure`/`LucentFailure` 或交给全局 filter；catch 只能 translate / enrich / recover，不能吞掉；日志只在边界集中记录一次                         | NestJS exception filter + neverthrow wiki + Flutter/Dart Either 最佳实践；避免把 `HttpException` 当业务语言                                                                                           |
| GraphQL 错误       | `GraphqlRestFetcher` 与 REST Problem Details 共用回落表（`problemCodeForStatus`/`PROBLEM_CODE_UNMAPPED`），`extensions` 包含稳定 `code`、HTTP `status`、`type/title/detail/errors/retryable/retryAfter/traceId`；解析错误/校验错误/执行异常分别归类，禁止泄露原生异常 message | 与 ADR-0012 对齐；客户端只按 `code`/status 分支，不按 message/detail 文案分支                                                                                                                         |
| 可观测性           | 过滤器和边界映射补 OTel event/metric（按稳定 `code`、依赖名、降级结果），结构化日志带 `code`/operation/traceId；query body/请求体/密钥不进入日志                                                                                                                              | ADR-0010/0016 与 ADR-0012 的边界约束；不要因 Result 迁移丢失 trace 关联                                                                                                                               |

参考来源（实施时可在代码注释保留简短指针，不把计划本身留在文档里）：

- RFC 9457 Problem Details for HTTP APIs：<https://www.rfc-editor.org/rfc/rfc9457>
- neverthrow 错误处理与 `ResultAsync` 实践：<https://github.com/supermacro/neverthrow/wiki/Error-Handling-Best-Practices>
- neverthrow `ResultAsync`：<https://github.com/supermacro/neverthrow/wiki/Working-with-ResultAsync>
- fpdart `Either`/`TaskEither` API 文档：<https://pub.dev/documentation/fpdart/latest/fpdart/TaskEither-class.html>
- Flutter 官方 Result 模式（仅作客户端错误值建模参考）：<https://docs.flutter.dev/app-architecture/design-patterns/result>
- NestJS exception filters：<https://docs.nestjs.com/exception-filters>

## 二、硬规则（实施验收口径）

### 2.1 Lucent

1. **领域/应用预期失败只返回 Result**：`domain/` 与 `application/` 的可恢复失败返回
   `ResultAsync<T, DomainFailure>`（同步用 `Result<T, DomainFailure>`）；服务/用例内部用
   `andThen`/`map`/`mapErr` 组合，不在中途 `await` 后手动抛业务异常。
2. **异常只能出现在边界**：Nest 守卫/管道/控制器传输层可使用 `HttpException` 并有稳定
   `code`；基础设施适配器（Prisma/Redis/HTTP/队列/LLM）可在边界抛原始异常，但必须由
   `fromPromise`/`mapUnknownToInternalFailure`/`mapUnknownToDependencyFailure` 立即翻译为
   `DomainFailure`，保留 `cause`。禁止业务服务/用例 `throw new Error()`；禁止无说明的
   `eslint-disable error-handling/*`。
3. **唯一 Result 入口**：`src/common/result/` 之外不得 import `neverthrow`（测试也走入口）。
   控制器只允许用 `unwrapResult`/显式 `match` 折叠；禁止未处理的 `ResultAsync`（悬空 Promise/
   `.then` 忽略 Left）；禁止 `_unsafeUnwrap` 等绕过边界的方法。
4. **唯一 HTTP/SSE/GraphQL 映射**：Problem Details 由 `DomainFailureMapper`/ProblemCatalog
   生成；SSE 经 `SseProblemDetailsMapper`；GraphQL 经共享的
   `problemDetailsToGraphQLError()`（与 REST 同一回落表与稳定码）；禁止在 controller/service
   手拼 `{code, message, status}`。错误 body/GraphQL extensions 不得含堆栈、SQL、内部主机、
   供应商原始响应、密钥、prompt 或健康数据正文。
5. **catch 必须 translate/enrich/recover**：每处 `catch` 要么 `throw`/返回 `Err` 并记录，
   要么有**显式**降级返回值（返回类型/注释/测试证明该降级是产品语义）且记录 warn/error +
   OTel event/metric；禁止空 catch、只写注释、用 `catch` 把失败伪装成成功。
6. **错误码不漂移**：新增/修改业务错误码必须进 `problem-catalog.ts`（含 kind/status/i18n/
   retryable 默认值/OpenAPI Problem Details），客户端只按稳定 `code`/status/retryable 分支；
   状态回落只使用 `status-fallback.ts`。
7. **删除逃生口**：清空 `eslint.config.ts` 中 `error-handling/*` 的按文件 override 块；
   如确保留启动期环境校验豁免，必须在规则注释中写明「模块构造/onModuleInit 启动期」原因并
   收敛到唯一文件，其他文件全部改为符合规则。`arch:check` 基线不得因本计划升高。

### 2.2 Luminous

1. **仓库边界统一为 `TaskEither<LucentFailure, T>`**（同步纯函数可用
   `Either<LucentFailure, T>`）；data source 保留 `Future`/`Stream`，repository 把第三方/
   Dio/GraphQL 错误翻译为 `LucentFailure`，不把 `DioException`/`FormatException`/GraphQL
   `GraphQLError` 直接抛给 application/presentation。
2. **UI/Provider 不新增 try-catch 兜网络错误**：`AsyncValue`/`Either.fold` 是消费通道；
   需要主动抛出时仍使用统一 `LucentFailureException`（现有 channel 约定），并保持业务码/
   `cause`；禁止在 presenter 里用 `Actor`/原生异常 message 作为用户文案分支。
3. **错误映射唯一**：HTTP 仍按 `LucentErrorMapper` + `ProblemDetails` 严格解析
   `application/problem+json`；GraphQL 失败统一在 GraphQL gateway 把
   `errors[].extensions`/HTTP 错误映射为 `LucentFailure`（同一 `code/status/retryable/
retryAfter/errors/traceId` 词汇）；旧 `LucentApiException` 兼容分支若无调用方则删除，
   不保留双轨。
4. **catch 规则与 Lucent 相同**：translate 必须带 `cause`；recover 必须有显式降级结果、
   日志/上报（Sentry/Talker 走既有观测通道）与测试；禁止 `catch (_) {}` / 吞掉错误返回空值
   且无测试。新增 `luminous_lints` 或本地检查覆盖静默 catch 与未消费 Result。
5. **测试固定错误契约**：每个 repository/gateway 的错误映射至少覆盖 4xx Problem Details、
   5xx、网络超时/断网、SSE 断流、GraphQL `errors`（含 `extensions.code` 与可重试字段）、
   空响应；UI 不因错误文本变化而改变分支。

## 三、实施阶段

> 每阶段先做定向测试再收尾全量；不混入无关脏文件。当前工作树中已有 GraphQL 改动，
> 实施时把 GraphQL 错误路径并入本计划的统一映射，不另开第二套错误处理。

### Stage 0：基线与机器门禁

- 记录当前状态：运行 `pnpm --filter monolith typecheck`、`lint:check`、`arch:check`、
  `test:ci`（或定向单测/e2e）与 `flutter analyze`、`flutter test` 中与错误路径相关的
  测试基线；不强行清理与本计划无关的旧失败，但列出阻断项。
- Lucent lint：
  - 清点 `eslint.config.ts` override 块和 `src/` 内 `throw new Error` / 静默 `catch` /
    `from 'neverthrow'` 导入位置；
  - 在 `eslint-plugins/error-handling.ts` 增加（或启用等价规则）：
    - 禁止 `src/common/result/**` 之外直接 import `neverthrow`；
    - 禁止未消费的 `ResultAsync`/floating Result（若 `eslint-plugin-neverthrow@1.1.4` 与
      ESLint 10 兼容则作为 devDependency 启用其 `must-use-result`/`no-throw-in-result-function`，
      否则落地到现有插件并用 spec 固定）；
    - 保留并扩大现有 `no-bare-throw-error`/`no-silent-catch` 覆盖，不降低规则级别。
  - 把 lint 规则接入 `pnpm --filter monolith lint:check`（已存在规则自动跑；新增规则加
    单元测试）。
- Luminous 检查：
  - 在 `tool/luminous_lints` 或 `scripts/arch/` 增加错误契约观察/阻断检查：扫描
    `catch` 无日志/无重抛/无显式降级、`throw` 非 `LucentFailureException` 出现在
    data/application 边界、`Either`/`TaskEither` 未消费（`fold`/`match`/返回仓库）；先在
    现有基线上报告，修完存量后转阻断并纳入 `daily.dart`（文档只写机制，不写基线数字）。
- 验收：规则单测/自身测试通过；误报不高于当前真实违规；不把旧规则关掉换取绿灯。

### Stage 1：Lucent 存量错误处理收口

按 `eslint.config.ts` override 文件和搜索清单逐文件处理，全部保持行为兼容（除明确的错误
码/状态修正外，先补测试锁住）：

- `src/common/api/problem-catalog.ts`、`src/common/helpers/format/json.utils.ts`、
  `src/common/helpers/infra/redis-url.ts`、`src/common/helpers/infra/retry.utils.ts`、
  `src/common/queue/queue.factory.ts`、`src/config/env/environment.validation.ts`、
  `src/mail/smtp.transport.ts`、`src/modules/legal/services/documents.service.ts`、
  `src/setup-app.ts` 及同类 helper：
  - 纯 helper 的非法输入优先返回 `Result`/显式校验错误或使用
    `DomainFailureException(createDomainFailure(...))`（保留 `cause`），不裸 `throw new Error`；
  - `catch` 改为 translate/enrich/recover，记录必要日志；启动期环境校验的 throw 仅保留
    唯一、注明原因的启动期豁免。
- 各业务模块（auth/account/context/record/dose/reminder/medicines/health-events/layouts/
  connectors/plugins/assistant/models/files/export/reports/settings/...）：
  - 检索 `throw new DomainFailureException`、返回 `Promise` 的 service/use case 与
    controller：能由调用方分支的失败改为 `ResultAsync<T, DomainFailure>`，链式组合；
  - 控制器统一只做 `unwrapResult`/`match` 折叠，不捕获业务异常拼响应；
  - 基础设施实现（Prisma/Redis/对象存储/HTTP/LLM/sidecar）用 `fromPromise` +
    `mapUnknownToDependencyFailure`/`mapUnknownToInternalFailure`，保留原始 `cause` 与
    trace 关联；确认没有 catch 后丢失 error；
  - 删除无调用方的旧 envelope/错误 helper 与多余 fallback；`docs/reference/adr/0012` 的
    错误契约不放松。
- GraphQL 模块（在途改动一并收口）：
  - 抽出共享 Problem Details → `GraphQLError` 转换（使用 `problemCodeForStatus`、稳定码、
    可选字段白名单与日志），`rest-fetcher`、`gateway.controller` 及后续订阅共用；
  - `gateway.controller` 的 parse/validate/execute 三类错误分别映射：语法/校验错误返回
    `VALIDATION_FAILED`（HTTP 400），执行异常记录结构化日志并返回 `INTERNAL_ERROR`（不泄露
    原生异常），Resolver 业务错误保留 REST filter 生成的全部稳定字段；
  - `GraphqlSchemaService` 初始化失败、schema getter 未初始化均走
    `DomainFailureException`（`INTERNAL_ERROR`），禁止裸 `Error`；订阅鉴权失败返回
    `AUTH_REQUIRED`；补充 GraphQL error extension contract 测试（错误码、状态、retryable、
    权限/跨用户、REST/GraphQL 同码一致性）。
- 验收：`eslint.config.ts` 的 error-handling override 清零；`rg`/lint 无裸 throw 与静默
  catch（除已登记的启动期唯一豁免）；`ResultAsync` 全部消费；模块定向测试 + e2e +
  `arch:check` 通过。

### Stage 2：Luminous 客户端与 GraphQL 插件桥收口

- 网络/GraphQL 边界：
  - 审阅 `core/network/client/`（Dio、interceptors、SSE、object_upload、session_store）、
    `core/network/contract/`（error_mapper、problem_details、failure）、generated GraphQL
    gateway；
  - 统一 `LucentFailure` 构造：HTTP Problem Details、SSE error 事件、GraphQL `errors`
    与网络异常只经 `LucentErrorMapper`/GraphQL gateway 映射，`cause` 保留诊断对象，不把
    原始异常 message 变成用户文案；
  - 清除 `LucentApiException` 等已无调用方的兼容分支；所有 `catch` 改为显式 translate 或
    记录后的显式降级（补测试）；
  - 仓库 repository 全部返回 `TaskEither<LucentFailure, T>`，插件桥读写（目录读取、安装/
    启用写）走生成客户端 + 统一错误映射；空目录/空安装列表是合法 Right，不是错误。
- Provider/页面：
  - 移除展示层对网络异常的直接 try-catch/文案判断；统一消费 `AsyncValue`/`Either.fold`；
  - 失败态测试覆盖：GraphQL `AUTH_REQUIRED`/`RESOURCE_NOT_FOUND`/`VALIDATION_FAILED`/
    `DEPENDENCY_UNAVAILABLE`/`RATE_LIMITED` 与网络超时/断网，保留旧数据或明确空态；
  - 若发现旧 `Result`/`runGuarded`/`AppError` 残留，直接删除而非兼容保留。
- 验收：`flutter analyze`、新增/修改定向 `flutter test`（网络/GraphQL/插件桥/错误映射）、
  `dart run scripts/docs/verify.dart --verify`（若文档变更）；不新增运行时依赖，不改生成物
  手写规则。

### Stage 3：观测、文档与全量门禁

- 观测与日志：
  - 核对 `ApiExceptionFilter`、`SseProblemDetailsMapper`、GraphQL gateway 的日志字段只
    含稳定 `code`/operation/status/traceId/耗时，不含 body、token、密钥、健康数据；
  - 对降级操作补 OTel event/metric 或既有指标，避免「有 fallback 无观测」；
  - 检查错误日志不重复（边界记录一次，内层只 enrich cause 或按需 debug）。
- 文档与决策：
  - 更新仍成立的约定到既有文档（`docs/reference/adr/0012-...`、错误处理说明/模块 README、
    Luminous `docs/reference/data-layer.md` 与 feature README）；不新建重复 ADR，不保留
    计划链接；在本计划完成后更新 migration log（Lucent 与 Luminous 各自当日账本）。
  - 若错误码/契约有变化，按既有流程 `pnpm export:openapi`、`pnpm contract:go`/Lumine/Luminous
    客户端再生（仅实际合同变更时）。
- 全量验证（收尾必须全绿）：
  - Lucent：`pnpm --filter monolith typecheck`、`typecheck:tools`、`lint:check`、
    `format:check`、`arch:check`、定向/全量 `test:ci`、`test:e2e:ci`（至少 contract/e2e/
    graphql/security 相关）、`docs:verify`、`docs:links`、`docs:required`（若适用）、
    `capabilities:check`（若 catalog/env 变更）；
  - Luminous：`flutter analyze`、`flutter test`（至少 core/network + settings/plugins +
    受影响 feature）、`dart run scripts/arch/guard.dart`（若架构检查可用）、
    `dart run scripts/workflows/daily.dart`（若环境允许）；生成物必须由脚本重建，不手改；
  - 跨仓：GraphQL/REST/SSE 错误 code/status/扩展字段一致性测试；OpenAPI 生成物与客户端
    无未提交漂移。
- 完成后：删除本计划文件，在当日 migration-log 追加条目（Lucent 与 Luminous 各自账本）；
  **不**在其它文档保留对本路径的链接。

## 四、明确不做

- 不引入新的 Result/Effect 框架，不替换 `neverthrow` / `fpdart`；不采用
  `@backendkit-labs/result` 及其 NestJS 拦截器；不把 Result 改成全局 HTTP 信封。
- 不把错误处理迁成第二套 GraphQL-only 或客户端-only 文案/码表；不为旧 envelope 保留
  长期兼容层。
- 不以降低 lint/arch 规则、增加永久 eslint-disable 或放宽检查换取绿灯；确需启动期例外
  必须最小化并写清原因与测试。
- 不顺手重构无关 UI/接口字段；不改生成物手写；不碰兄弟仓库无关脏文件。
