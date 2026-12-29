---
title: Logto 聚合 OAuth 与 Pocket ID passkey 登录
---

# Logto 聚合 OAuth 与 Pocket ID passkey 登录

> 状态：**待实施**。2026-12-29 起草。
> 范围：`Lucent`（后端认证、配置、契约）与 `Luminous`（客户端登录链路，见同级
> `Luminous` 仓同名计划 `plans/2026-12-29-logto-pocket-id-auth.md`）。
> 本文件是临时执行源，**其它文档不要链到本路径**；实施完毕后删除（AGENTS.md）。
>
> 决策：**Logto 承载 OAuth 聚合**（微信 / QQ / Apple / Google 等社交连接器全部在
> Logto 控制台配置），**Pocket ID 承载 passkey 登录**，两者是 Lucent 后面两条独立的
> OIDC 登录链路。**老账号不迁移、不做兼容、不留历史遗留**：旧 OAuth 厂商接入、
> 旧端点、旧配置、旧身份行一并清理。本地邮箱/密码/验证码登录、Lucent 自有
> 账号/会话/JWT 模型不变。

## 一、目标与非目标

### 目标

- Lucent 只保留**一个通用 OIDC 上游实现**，实例化为 `logto` 与 `pocket-id` 两个
  provider；不再按社交厂商写任何代码或持有任何厂商 client secret。
- 删除 Lucent 现有的按厂商 OAuth 实现与端点：`wechat_web` / `wechat_mobile` /
  `apple` / `qq` / `google`。
- 对外契约收敛为：查询可用登录方式、通用 authorize、通用 callback。
- 配置驱动：环境变量配齐才启用对应 provider；未配置的 provider 不出现在客户端
  登录入口里（自托管可只开其中一个）。
- 清理历史身份数据与相关文档、环境变量模板、能力目录、模块说明。

### 非目标

- 不迁移旧 OAuth 账号/身份行，不兼容旧客户端契约，不保留旧端点或旧 provider 双轨。
- 不做按邮箱 / `unionId` 自动关联已有账号（详见「账号归属规则」）。
- 不把 Pocket ID 配成 Logto 的 OIDC 连接器，不做 Logto ↔ Pocket ID 串联跳转。
- 不动 `ASSISTANT_MODEL_OAUTH_*` 的模型目录 OAuth、`connectors` 的第三方 OAuth、
  本地凭证登录/注册/找回密码/会话管理/JWT 刷新逻辑。

## 二、现状锚点（改动前）

| 现状                                                                                    | 位置                                                                                                               |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 5 个按厂商实现的 `OAuthProvider`，各带 authorize / token exchange / JWKS / profile 映射 | `apps/monolith/src/modules/auth/infrastructure/oauth/{wechat,apple,qq,google}*`                                    |
| 五个 DI token 注入同一 facade                                                           | `application/ports/oauth-provider.ts`、`application/services/oauth-facade.ts`、`auth.module.ts`                    |
| 按厂商区分的 authorize/callback 端点与 DTO                                              | `controllers/oauth.controller.ts`、`dto/shared/oauth.dto.ts`                                                       |
| 厂商凭证从环境变量读入                                                                  | `src/config/services/oauth.config.ts`、`src/config/env/env-keys.enum.ts`、`environment.validation.ts`              |
| 身份归属规则含 `unionId` 与受信邮箱自动关联                                             | `domain/account/identity-providers.ts`、`domain/account/oauth-identity.ts`                                         |
| 身份存储是通用 `Account` 表（`providerId` / `accountId` / `issuer` / tokens / profile） | `src/prisma/models/account.prisma`                                                                                 |
| callback URI 白名单按固定 provider 路径校验                                             | `AuthOAuthStateService.normalizeCallbackUri`（在 `application/services/` 与 `infrastructure/oauth/state.ts` 周边） |
| 旧登录调用与通知文案引用厂商名                                                          | `modules/auth`、`notifications`、i18n、env 模板、能力目录与 docs                                                   |

## 三、目标架构

```
Luminous ──仅与 Lucent 会话层对话（Bearer / httpOnly cookie）──▶ Lucent
                                                                ├─ Logto（OIDC，OAuth 聚合）── 微信 / QQ / Apple / Google …
                                                                └─ Pocket ID（OIDC，passkey）
```

- `logto` 与 `pocket-id` 都是标准的 **Authorization Code + PKCE + OIDC** 上游：
  Lucent 用 issuer 拉 `/.well-known/openid-configuration`，缓存 JWKS，用
  authorization/token endpoint 换取并校验 ID token（签名、`iss`、`aud`、`exp`、`nonce`），
  再把 claim 归一化成 `OAuthProviderProfile`。
- Lucent 与两个上游都按 **Confidential Client** 对接（client secret 只放 Lucent），
  同时发送 PKCE `S256` 与 `nonce`；state 条目额外保存 `codeVerifier` 与 `nonce`，
  callback 一次性消费。
- 不在 Lucent 侧维护社交连接器：微信/QQ/Apple/Google 的 client id/secret、回调地址、
  上架审核都归 Logto 控制台配置；Lucent 只认识两个 issuer。

### 3.1 公共契约（OpenAPI 事实源）

1. `GET /api/v1/auth/providers`（`@Public()`）
   - 返回当前启用的外部登录方式，按固定顺序：
     ```json
     {
       "providers": [
         { "id": "logto", "kind": "oauth" },
         { "id": "pocket-id", "kind": "passkey" }
       ]
     }
     ```
   - `id` 取值仅 `logto` / `pocket-id`，`kind` 取值 `oauth` / `passkey`；未配置的
     provider 不出现。客户端据此渲染登录按钮，不硬编码配置判断。
   - 明确不包含本地邮箱/密码/验证码方式（它始终可用，客户端已有固定入口）。
2. `POST /api/v1/auth/oauth/:provider/authorize`（`@Public()`）
   - `:provider` 路径参数枚举 `logto | pocket-id`（未知值 → 404 / 稳定错误码）。
   - 请求体可缺省或 `{ callbackUri?: string }`；校验沿用现有
     `normalizeCallbackUri` 规则，但固定 provider 路径白名单只保留
     `/login/oauth/logto` 与 `/login/oauth/pocket-id`（及 loopback / 自定义 scheme 规则）。
   - 响应形状沿用现有 `OAuthAuthorizeResponse`：`authorizeUrl`、`state`、`expiresIn`、
     `callbackUri?`。`authorizeUrl` 由 discovery 元数据拼出，带 `client_id`、
     `redirect_uri`、`response_type=code`、`scope`、`state`、`code_challenge`、
     `code_challenge_method=S256`、`nonce`。
3. `POST /api/v1/auth/oauth/:provider/callback`（`@Public()`）
   - 请求体 `{ code, state }`；消费 state → 校验 PKCE → token endpoint 换 token →
     校验 ID token → 归一化 profile → 落身份/会话 → 返回既有 `LoginResponse`
     （与 `buildAuthResponse` 一致）。
   - **删除**：`/auth/oauth/wechat-web/*`、`/auth/oauth/wechat-mobile/*`、
     `/auth/oauth/apple/*`、`/auth/oauth/qq/*`、`/auth/oauth/google/*` 及其 DTO、
     operationId、响应注册。
   - operationId 显式固定（如 `listAuthProviders` / `createOAuthAuthorizeUrl` /
     `loginWithOAuth`），契约变化后跑 `pnpm export:openapi`。

### 3.2 配置与 provider 注册表

- 新增 `OidcProvider` 注册表，由配置构造 `logto` 与 `pocket-id` 两个实例；
  两者共享同一套 discovery / JWKS / token / ID token 校验实现（以现有
  `infrastructure/oauth/google.ts` 的 JWKS 校验为基线抽取，支持 discovery 声明的
  签名算法；优先不引入新运行时依赖，若现有能力不够再评估成熟 OIDC 库）。
- 新增环境变量（成组出现；**部分配置**启动期校验失败，**整组缺失**则该 provider
  不启用、`/auth/providers` 不返回）：
  - `LOGTO_ISSUER`（或 discovery URL，二选一由实现固定）、`LOGTO_CLIENT_ID`、
    `LOGTO_CLIENT_SECRET`；scope 默认 `openid profile email`。
  - `POCKET_ID_ISSUER`、`POCKET_ID_CLIENT_ID`、`POCKET_ID_CLIENT_SECRET`；scope 默认
    `openid profile email`。
  - 回调地址由客户端按请求传 `callbackUri`（与现状一致），不强制单值；如需要兜底
    可加 `LOGTO_REDIRECT_URI` / `POCKET_ID_REDIRECT_URI`（计划按实现选其一，文档同步）。
- 删除旧环境变量与所有引用：`WECHAT_WEB_APP_ID/SECRET/REDIRECT_URI`、
  `WECHAT_MOBILE_APP_ID/SECRET`、`APPLE_APP_ID/CLIENT_SECRET`、`QQ_APP_ID/SECRET/REDIRECT_URI`、
  `GOOGLE_CLIENT_ID/CLIENT_SECRET/GOOGLE_REDIRECT_URI`；同步
  `config/services/oauth.config.ts`、`env-keys.enum.ts`、`environment.validation.ts`、
  `config/capabilities/catalog.ts`、`.env*` 模板与生成的环境变量文档。
- `OAUTH_CALLBACK_SCHEMES`、`OAUTH_STATE_TTL_MS` 保留；state 中补 `codeVerifier`
  与 `nonce` 字段。

### 3.3 身份落库与账号归属（简化，无兼容）

- 身份行继续用通用 `Account` 表：
  - `providerId = 'logto' | 'pocket-id'`，`issuer = discovery issuer`，
    `accountId = sub`，`providerEmail` / `providerEmailVerifiedAt` 来自 claim，
    可按需保存 token 与 profile 快照。
  - 唯一键 `(providerId, accountId)` 是再次登录的命中依据。
- **账号归属规则**（替换现有含 `unionId` / 受信邮箱自动关联的复杂判定）：
  1. `(providerId, sub)` 已有身份 → 登录该用户；
  2. 否则创建新 `User` + `Account`；昵称/头像/邮箱取 IdP claim，
     `email_verified === true` 时写已验证邮箱；
  3. **不按邮箱合并/接管已有账号**：若该邮箱已被其他 `User` 占用（`users.email`
     唯一），返回稳定错误码 `AUTH_EMAIL_IN_USE`（登记进 problem catalog + i18n，
     客户端提示改用已有方式登录），不静默关联、不改写既有用户。
- 删除 `unionId` 相关判定与 `providerUnionId` 逻辑；确认无其他读者后，Prisma
  迁移删除 `accounts.provider_union_id` 列、旧索引与旧厂商身份行：
  `DELETE FROM accounts WHERE provider_id IN ('wechat_web','wechat_mobile','apple','qq','google')`
  （只删身份行，不删 `users`；旧社交登录用户因此无法再登录，符合「老账号不管」）。
- 不再需要 `TRUSTED_IDENTITY_PROVIDERS` 语义；对应常量/文件与引用一并删除，
  受信邮箱自动关联路径删除。
- 通知（登录提醒）、审计、会话签发沿用现有链路，provider 展示名改为 `logto` /
  `pocket-id` 的人读标签；通知 i18n 中旧文案按新 provider 名称更新。

## 四、实施阶段

### Stage 0：联调验证（先做，写清结论再动旧代码）

- 起本地/测试用 Logto 与 Pocket ID（记录回调地址、client 类型、issuer、discovery
  元数据；确认两者都支持 confidential client + PKCE + `nonce`）。
- 在 Logto 配好微信（Web/Native 按平台）、QQ、Apple、Google 连接器，确认：
  - 移动端微信是否需要客户端 SDK/插件配合（Logto 的 WeChat Native 连接器通常要
    App 侧 SDK 参与）；这点决定 `Luminous` 侧是否保留“SDK 唤起”能力，但**不改**
    Lucent 只作为 OIDC 客户端的边界。
  - Pocket ID 的 passkey 在系统浏览器回调到 App 链路是否顺畅。
- 用真实 discovery 文档跑通一次 authorize → callback → token → ID token 校验；
  保存测试用假 issuer/JWKS 夹具供单测复用。
- 输出：确认 `/login/oauth/logto`、`/login/oauth/pocket-id` 回调路径与自定义
  scheme 方案；确认 scope/claim（`sub`、`email`、`email_verified`、`name`、
  `picture`）字段名。

### Stage 1：通用 OIDC 内核与配置

- 新增 OIDC 基础设施（建议目录 `infrastructure/oauth/oidc/`）：discovery 拉取与缓存、
  JWKS 缓存与 `kid` 轮换、token exchange、ID token 校验（签名、`iss`、`aud`、`exp`、
  `nonce`）、错误分类映射为 `DomainFailure`（超时/不可用/坏网关）。
- 新增 provider 注册表与配置解析；env schema 增加 `LOGTO_*` / `POCKET_ID_*` 并做
  `superRefine` 成组校验；部分配置启动即失败。
- 服务层接入：`oauth-facade` 改为按 provider 取注册表实例；启动期断言保留
  “必须实现 authorize/token/profile”装配校验，去掉五厂商 token 与端口特例。
- 单测：discovery/JWKS 缓存、过期与未知 `kid` 刷新、ID token 校验失败分类、
  provider 未配置/部分配置行为（不触网，全部用本地 HTTP 夹具）。

### Stage 2：端点、账号归属与旧链路清理

- 控制器与 DTO：
  - 新增 `GET /auth/providers`、通用 `POST /auth/oauth/:provider/authorize` 与
    `POST /auth/oauth/:provider/callback`（含响应 schema 注册与 operationId）。
  - 删除 `oauth.controller.ts` 中五厂商全部端点与 `dto/shared/oauth.dto.ts` 的对应
    schema/类型；删除 `types/oauth.types.ts` 的旧 provider 常量与 `unionId` 形状。
  - `AuthOAuthStateService.normalizeCallbackUri` 白名单改为
    `/login/oauth/logto`、`/login/oauth/pocket-id`（https + CORS origin、loopback、
    自定义 scheme 仍生效）。
- 账号归属：
  - 简化 `oauth-identity.ts` 决定函数与事实查询（去掉 `unionId`、邮箱自动关联）；
  - 新增 `AUTH_EMAIL_IN_USE` 错误码/Problem 映射/i18n（zh-CN / en）；
  - 删除 `identity-providers.ts` 及引用，更新 account/delete-account 等关联代码。
- Prisma 迁移：删除旧厂商身份行、删除 `provider_union_id` 列与相关索引（确认无读者）。
- 删除旧基础设施与测试：`infrastructure/oauth/{wechat,apple,qq,google}*`、
  `wechat-*.ts`、旧 spec；全仓 grep `wechat_web|wechat_mobile|qq|google|apple` 清理
  auth/notifications/admin 等引用（保留第三方模型 OAuth 与 connectors 的既有命名）。
- 契约传播：`pnpm export:openapi` → Luminous 按同级计划执行
  `dart run scripts/contract/bootstrap.dart` → 本仓
  `pnpm --filter @luminary/lumine contract`。

### Stage 3：部署、文档与门禁

- 自托管/本地开发：为 Logto 与 Pocket ID 增加可选 compose profile 或接入说明
  （issuer、回调域名、client 创建步骤）；更新 `.env.lite.example` /
  `.env.production.example` 与环境变量文档；若动 catalog 跑
  `pnpm export:capabilities` 与 `pnpm capabilities:check`。
- 文档：新增 ADR 记录“Logto 聚合 OAuth + Pocket ID passkey，旧账号不迁移”；
  更新 `apps/monolith/src/modules/auth/README.md`（身份层两条分流中 OAuth 部分、
  端点命名、归属规则）、`docs/reference/environment-variables.md`（由生成器产出）、
  相关 howto/deploy 文档；按日追加迁移日志。
- 验证：
  - 定向单测 + e2e：`/auth/providers` 配置过滤；两 provider 完整 authorize/callback；
    未知/过期 state、错误 nonce/aud/iss、上游超时/坏网关、邮箱冲突、重放；
  - `pnpm typecheck`、`pnpm lint:check`、`pnpm test:ci`、`docs:verify`、`docs:links`、
    `pnpm --filter monolith arch:check`；
  - 确认仓库内不再存在旧 OAuth 厂商端点、DI token、环境变量与身份写入。

## 五、验收标准

- `grep` 不到旧社交厂商的 Lucent 侧 OAuth 实现、端点、env key 与 DI token；
  旧身份行已被迁移清理，无迁移脚本/兼容分支/双轨端点。
- 只靠 `LOGTO_*` / `POCKET_ID_*` 配置即可启用对应登录；缺省时 `/auth/providers`
  不返回该项且客户端不显示按钮；部分配置启动失败并在日志中明确指出缺哪个键。
- 两条真实联调通过：Logto 聚合登录（至少验证一个社交连接器）与 Pocket ID
  passkey 登录都拿到 Lucent 会话，ID token 经 discovery/JWKS/`nonce`/PKCE 校验。
- 账号规则只有“已有 `(providerId, sub)` 登录 / 新建 / 邮箱冲突报错”，不存在按
  邮箱或 `unionId` 自动接管旧账号的路径。
- `openapi.json` 已重出，Luminous 与 Lumine 生成物已同步；`modules/auth/README.md`、
  ADR、env 文档与迁移日志已更新；计划文件删除。
