---
title: 外部连接器与 Skills
---

# 外部连接器与 Skills

> 状态：**待实施**。2026-11-30 起草。
> 目标：把 Lucent 的 assistant 从「运维配置一个 MCP server」改造成「用户安装 N 个连接器 +
> 自带 Skills」，能力由用户挂载而非改代码。实施完毕后本文件删除（AGENTS.md：计划执行完即删）。

## 一、起点：已经有什么

**已落地的**（不需要重写）：

| 能力          | 位置                                                       | 说明                                             |
| ------------- | ---------------------------------------------------------- | ------------------------------------------------ |
| MCP server 端 | `adapters/mcp/`                                            | `/api/v1/mcp`，Streamable HTTP，9 个知识检索工具 |
| MCP client 端 | `infrastructure/mcp/amap-client.ts`                        | 接高德，含按需加载与信封化失败                   |
| 命名契约      | `domain/mcp/external-tools.ts`                             | `<server>__<remote>`，纯函数                     |
| 按需加载      | `adapters/agent/nodes.ts` `selectLoadedExternalTools`      | 每轮只绑 `load_tools` + 已加载                   |
| 每步重解析    | `adapters/agent/deps.ts` `resolveAllowedTools`             | DSH `when({agent})` 对应物                       |
| 目录渲染      | `domain/mcp/external-tools.ts` `renderExternalToolCatalog` | 名字 + 首行摘要，schema 不进上下文               |
| OAuth state   | `modules/auth/infrastructure/oauth/state.ts`               | Redis 存 state、TTL、一次性消费、回调 URI 白名单 |
| 常量时间比较  | `common/helpers/infra/crypto.utils.ts` `safeCompare`       | 已从 barrel 导出                                 |

**缺的是「按用户」这一层**：

1. 一个 `ASSISTANT_EXTERNAL_MCP` token → 需要变成 N 个 server 的注册表
2. `AMAP_MCP_SERVER_NAME` 常量 → 需要变成用户级 `slug`
3. 凭据只从 `.env` 读 → 需要按用户加密存储 + OAuth 刷新
4. 没有 Skill 概念 → 需要新建

---

## 二、数据模型

新增 Prisma 模块 `prisma/models/connectors.prisma`（违规边界：这是新上下文，不与
`assistant.prisma` 混放）。

```prisma
model UserConnector {
  id             String   @id @default(cuid())
  userId         String
  slug           String   // 工具前缀，用户级唯一
  displayName    String
  kind           String   @default("mcp")
  transport      String   // 'streamable-http' | 'sse'
  url            String
  staticHeaders  Json?    // 非敏感头
  authMode       String   // 'none' | 'token' | 'oauth'
  enabled        Boolean  @default(true)
  toolAllowList  Json?    // null = 全部
  requireConfirm Boolean  @default(false)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  credential     ConnectorCredential?
  tools          ConnectorToolCache[]
  @@unique([userId, slug])
  @@index([userId, enabled])
}

model ConnectorCredential {
  connectorId    String   @id
  cipher         Bytes    // AES-256-GCM 密文
  iv             Bytes
  tag            Bytes
  refreshCipher  Bytes?   // 可选：OAuth refresh token 同上加密
  refreshIv      Bytes?
  refreshTag     Bytes?
  expiresAt      DateTime?
  scopes         String[]
  updatedAt      DateTime @updatedAt
  connector      UserConnector @relation(fields: [connectorId], references: [id], onDelete: Cascade)
}

model ConnectorToolCache {
  connectorId  String
  remoteName   String
  description  String
  inputSchema  Json
  hash         String   // 列表变化检测
  fetchedAt    DateTime @default(now())
  connector    UserConnector @relation(fields: [connectorId], references: [id], onDelete: Cascade)
  @@id([connectorId, remoteName])
}

model ConnectorOauthTxn {
  state        String   @id
  connectorId  String
  userId       String
  codeVerifier String   // PKCE
  redirectUri  String
  resource     String?  // RFC 8707 resource indicator
  expiresAt    DateTime
  @@index([expiresAt])
}

model UserSkill {
  id          String   @id @default(cuid())
  userId      String
  slug        String
  name        String
  description String   // 进提示词目录的那一行
  body        String   // SKILL.md 正文，按需注入
  allowedTools Json?   // 该 skill 生效时收窄候选集；null = 不收窄
  enabled     Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, slug])
}
```

## 三、凭据加密

**没有现成的对称加密工具**（`crypto.utils.ts` 只有 `safeCompare`），需要新建：

```
src/common/helpers/infra/secret-box.ts
  sealSecret(plaintext: string, key: Buffer): SealedSecret
  openSecret(sealed: SealedSecret, key: Buffer): string
```

- AES-256-GCM，每条独立 IV（12 字节随机），tag 单独存
- key 来自 `CONNECTOR_ENCRYPTION_KEY`（base64，32 字节）
- **`onModuleInit` 里 fail-fast**：`AUTH_MODE` 需要连接器功能但 key 缺失/长度错误 → 启动失败。
  不允许静默降级成明文，也不允许降级成"存不了就不存"
- 加进 `env-keys.enum.ts` 的 secrets 段（不进 runtime-config 快照，与 `AMAP_MCP_KEY` 同处理）

## 四、运行时改造

### 4.1 端口

替换 `application/ports/external-mcp.ts`：

```ts
export interface ResolvedServer {
  readonly connectorId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly status: 'ready' | 'unreachable' | 'auth_expired';
  readonly timeoutMs: number;
  readonly tools: readonly RemoteToolDescriptor[];
}

export abstract class ExternalMcpPort {
  abstract listServers(userId: string): Promise<readonly ResolvedServer[]>;
  abstract listTools(
    connectorId: string,
  ): Promise<readonly RemoteToolDescriptor[]>;
  abstract callTool(
    connectorId: string,
    remoteName: string,
    args: Record<string, unknown>,
  ): Promise<RemoteToolCallResult>;
}
```

`AmapMcpClientService` 保留，但降级为「内置目录的一条」：不再实现端口，改为由
`UserConnector` 表里 `slug='amap'` 的种子数据表达；它的 key 从加密凭据读，运维密钥只在
播种时用一次。

### 4.2 多 server 注册表

```
src/modules/assistant/infrastructure/mcp/registry.ts
  class McpConnectorRegistry   // 实现 ExternalMcpPort
    - listServers(userId)     // 查表 + 解密 + 每 server 独立工具缓存
    - callTool(...)           // 按 connectorId 取凭据，新建 client（沿用 amap 的每调用新连接）
    - 每 server 独立超时/熔断（复用现有 circuit breaker 抽象）
```

**关键点：每调用新建 client 不变**（`amap-client.ts` 头注释已论证：SDK client 持有 session
与流式响应体，复用会让一条挂住的请求拖住另一轮）。改成按 connectorId 组装 URL + header。

### 4.3 工具名路由

`external-tools.ts` 保持不变（`externalToolName` / `isExternalToolName` 已是纯函数）。
执行器侧唯一改动：

```ts
// tool-executor.ts executeExternal
const slug = call.name.slice(0, call.name.indexOf('__'));
const server = await this.registry.findBySlug(context.userId, slug);
if (server == null) return unavailable('unknown_connector');
```

**未知前缀是信封不是异常**：`{ unavailable, reason: 'unknown_connector' }`。

### 4.4 目录与加载器

`renderExternalToolCatalog` 从单 server 扩成按 server 分段拼接。`nodes.ts` 里
`AMAP_MCP_SERVER_NAME` 字面量改成遍历 `servers`：

```ts
const loaders = servers.map((s) => buildLoaderTool(s.slug));
```

`loadedExternalTools` 通道不变（存的就是带前缀的名字）。
新增一个 `list_connectors` 工具，让模型能回答「我连了什么」。

### 4.5 预算

新增 runtime-config keys（`runtime/schema/connectors.schema.ts`）：

| key                                    | 默认  | 说明                             |
| -------------------------------------- | ----- | -------------------------------- |
| `CONNECTOR_DEFAULT_TIMEOUT_MS`         | 10000 | 单 server 默认调用超时           |
| `CONNECTOR_MAX_TOOLS_PER_SERVER`       | 50    | 防止一个 server 塞爆工具列表     |
| `CONNECTOR_MAX_SERVERS_PER_USER`       | 20    | 用户级上限                       |
| `CONNECTOR_CATALOG_SUMMARY_MAX_LENGTH` | 160   | 目录摘要截断（有现成常量可对齐） |

## 五、Skills

### 5.1 只加两个工具

```
list_skills()          → 名字 + description 列表
load_skill(slug)       → 正文（走 tool result，不写 system）
```

**不是每个 skill 一个工具**：skill 多了会撑爆工具列表，而工具列表每轮都进上下文。
**正文走 tool result 不写 system**：`state.messages` 是 append reducer，先写 system
再改会追加出第二份（README 记录的 2026-10-07「一轮两条 System」）。

### 5.2 目录注入

系统提示词加一段 `### Available skills`，与外部工具目录并列，都经
`assistantSystemPromptVariables` 的变量通道（保证运维发布的 prompt override 也能摆位）。

### 5.3 `allowedTools`

`UserSkill.allowedTools` 为数组时，该 skill 被加载后收窄本轮候选集。接入点是**已有的**
`resolveAllowedTools` 每步钩子，不需要新增通道。

### 5.4 不带可执行脚本

Lucent 没有沙箱执行环境（`deepagents` 的 `LocalShellBackend` 是另一条路径，且明确
unsafe）。skill 只支持文本 + `references`（后续再谈），脚本执行不进本计划。

## 六、OAuth

### 6.1 复用现有 state 机制，不新造

`AuthOAuthStateService` 已经提供了本计划需要的全部语义：Redis 存储、TTL、一次性消费
（`consume`）、回调 URI 白名单（`normalizeCallbackUri`，loopback http 或
`CORS_ORIGIN` 内的 https）。

**两种做法，选其一（见 §十一 待决）**：

- **A（推荐）**：连接器 OAuth 在 auth 模块内部扩一个 `purpose: 'connector'`，
  复用 `normalizeCallbackUri` 与缓存 state。需要改动 auth 模块的 `OAuthStateEntry` 联合类型。
- **B**：`connectors` 模块自建 `ConnectorOauthTxn` 表，白名单逻辑照抄一份。

A 少一份实现但跨上下文耦合；B 干净但要维护第二份 URI 校验。**默认按 A 实施**，因为
「回调 URI 校验」重复实现的代价是安全边界分叉。

### 6.2 回调 URI 由客户端算

```
POST /connectors/oauth/start  { connectorId, callbackUri }
  → { authorizationUrl, state }
```

服务端用 `normalizeCallbackUri` 校验，**不退化成宽松匹配**。客户端传什么由客户端决定，
但服务端只接受白名单内的。

### 6.3 客户端侧的真实约束（已核对代码）

- **Android / iOS**：`https://<LUMINOUS_DEEP_LINK_HOST>/<path>` 走 App Link；
  assetlinks.json 未就绪时退回构建期注册的自定义 scheme
- **Web**：回调走 GoRouter query（`useOAuthCallbackHandler`），与 auth 同路径
- **Windows / Linux**：`deepLinkSource` 返回 `NoopDeepLinkSource`，**没有深链接收器**。
  桌面端只能走「打开浏览器 → 用户手动粘贴回调 URL」的降级路径，与现有 auth OAuth 在
  桌面端的降级一致
- **macOS**：`NativeDeepLinkSource` 可用，`Info.plist` 的 `$(DEEP_LINK_SCHEME)` 受支持

> `luminous://` 这个 scheme **不存在**。仓库里注册的是构建期注入的
> `DEEP_LINK_SCHEME`（`build.gradle.kts` 默认 `applicationId` 反向域名）与
> `DEEP_LINK_HOST`（默认 `luminous.invalid` 占位）。不要在文档或代码里写死。

### 6.4 刷新

调用前按 `expiresAt` 判断，单飞（同一 connectorId 的并发刷新合并为一次）。
刷新失败 → `status: 'auth_expired'`，不进异常路径。

## 七、Skills 与连接器的关系

**独立安装，不打包**。理由是两条命令的不同生命周期：连接器有网络/凭据/失效，
skill 是纯文本。打包会把「装一个提示词」升级成「装一段能读数据的凭据」的同一次点击。

前端可以并列展示（设置 → 连接器 / 设置 → Skills），但 API 与表是分开的。

## 八、接口

```
GET    /connectors                 用户已装
GET    /connectors/catalog         可选目录（内置 + 远程拉取）
POST   /connectors                 { catalogId } | { url, displayName, slug, authMode }
PATCH  /connectors/:id             { enabled, displayName, toolAllowList, requireConfirm }
DELETE /connectors/:id
POST   /connectors/:id/refresh     重拉 tools/list
GET    /connectors/:id/tools       给客户端授权页
POST   /connectors/oauth/start
GET    /connectors/oauth/callback

GET    /skills
POST   /skills                     { slug, name, description, body, allowedTools }
PATCH  /skills/:id
DELETE /skills/:id
```

`GET /assistant/capabilities` 扩展：

```ts
externalServers: [{ slug, displayName, status, tools: [{ name, enabled }] }];
skills: [{ slug, name, description, enabled }];
```

`TOOL_DISABLED_REASONS` 新增 `connector_unavailable` / `connector_auth_expired`。

## 九、客户端（Luminous）

新 feature `lib/features/connectors/`，四层照现有规矩：

```
domain/          连接器实体 + 仓库接口 + Skill 实体
data/            datasources/remote.dart（生成客户端）、repositories/cached.dart（KV 缓存）
application/     add_connector.dart / oauth_flow.dart
presentation/    pages/connectors.dart、pages/connector_detail.dart、
                 pages/skill_editor.dart、providers/list.dart
```

- 入口在 settings，与「AI」同级
- 添加三条路径：目录点选 / 粘 URL / 粘 JSON（`{"mcpServers": {...}}` 批量导入）
- 详情页列工具开关（写 `toolAllowList`）
- OAuth 回前台重查一次，不轮询
- `AssistantCapabilitiesPanel` 加「外部连接器」分区，复用现有分组样式

## 十、实施顺序

| 阶段   | 内容                                                 | 完成判据                            |
| ------ | ---------------------------------------------------- | ----------------------------------- |
| **P0** | 5 张表 + `secret-box.ts` + CRUD + 静态 token 鉴权    | 能加一个 URL 并拉到工具列表         |
| **P1** | 多 server 注册表：前缀路由、多段目录、每 server 超时 | 两个 connector 同时挂上，模型都能调 |
| **P2** | OAuth（复用 auth state）+ 目录接口 + 桌面降级路径    | 飞书能一键连上                      |
| **P3** | Skills：两工具 + 目录 + `allowedTools` 接入          | 装一个 SKILL.md，模型按它做事       |
| **P4** | 客户端四层 + 设置入口 + JSON 导入                    | 全流程不用敲 API                    |

P1 之后 `AMAP_MCP_*` 降级为内置目录的一条种子数据。

## 十一、待决

1. **OAuth state：复用 auth 还是自建表**（§6.1 的 A/B）。默认 A，需要改 auth 模块的
   状态类型联合。
2. **外部工具是否需要 run 级确认**。`requireConfirm` 已建在表上、默认关闭；是否在 P1
   就给客户端一个「写类工具弹确认」的开关，还是彻底不做。
3. **目录来源**：内置 JSON 硬编码，还是从某个远端地址拉取。P0 先内置，P2 再谈远端。

## 十二、回归与文档

- 单测：`external-tools.spec.ts`（多 server 前缀）、`secret-box.spec.ts`（加密往返 +
  篡改检测）、`registry.spec.ts`（凭据缺失/过期/不可达三态）
- e2e：每个连接器端点必须有「跨用户 → 404」用例（AGENTS.md 强制）；list 端点补 limit 上限
- 契约：改完 `pnpm export:openapi`，再在 `Luminous` 跑 `bootstrap.dart`、
  `Luminary/apps/lumine` 跑 `pnpm contract`
- 文档：`assistant/README.md` 的 MCP 章节重写；新增 ADR（外部连接器的信任边界与
  Skills 的注入方式）；迁移日志按日追加
