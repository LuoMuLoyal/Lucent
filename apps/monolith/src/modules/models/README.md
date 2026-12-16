---
type: module-design
title: 用户助手模型配置
description: 用户自配助手模型的服务、连接、凭据、模型与选择；与部署者角色模型池分离。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-16T00:00:00Z'
x-lucent-id: mod-models
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# models

用户自配助手模型的垂直切片。部署者的角色模型池仍在 `src/llm-runtime/`；这里只存
每个用户自己的服务、连接、模型与选择，二者不混表、不共享凭据。

## 概念

- **Provider**：用户配置的接入目标。内置模板只提供创建建议（端点、协议、模型、
  认证方式），保存后的字段归用户；自定义服务必须显式声明协议与归一化基础 URL。
- **Connection**：承载凭据与云资源的连接。一个服务可挂多个连接，秘密只存
  `assistant_model_credentials` 密文；接口只返回脱敏身份摘要和 `hasCredential`。
- **Model**：真实 `wireModelId`、逐模型协议、能力与思考档位声明、可选上下文/输出上限。
- **Selection**：每用户至多一条；无行或 `modelId = null` 等价部署默认。
  `reasoningEffort = null` 表示模型默认，显式 `off` 只在模型声明了该档位时有效。

## 边界与安全

- 加密密钥是独立的 `ASSISTANT_MODEL_ENCRYPTION_KEY`（base64，32 字节），不复用连接器密钥。
  生产缺密钥拒绝启动；其他环境缺密钥时任何秘密写入失败，不降级明文。
- 篡改密文、错误密钥或未知 key 版本一律解密失败，不回退为空凭据。
- 修改服务端点/协议/云配置会撤销该服务下已有凭据并置连接为 `needs_reauth`，旧密钥
  不会跟到新主机或新云资源。
- 内置目录由 `scripts/catalog/generate-model-catalog.ts` 从锁定版本的
  `@earendil-works/pi-ai` 生成到 `src/llm-runtime/catalog/generated/model-catalog.json`；
  运行时只读这份受版本管理的资产，不读宿主环境或上游包目录。
- 模型服务 / 连接 / 模型属于发起用户；跨用户访问按 404 处理。选中模型、仍有子资源的服务
  删除返回 409。

## 接口

挂在 `/api/v1/user/models`，全部需要登录：

- `GET /catalog`、`GET /catalog/:key`：内置模板目录（只读、内存快照、游标分页）。
- `GET|POST /providers`、`GET|PATCH|DELETE /providers/:id`：服务维护。
- `POST /providers/:id/connections`、`PATCH|DELETE /connections/:id`：连接与凭据维护。
- `GET|POST /configured`、`PATCH|DELETE /configured/:id`：已配置模型维护。
- `GET|PUT /selection`：用户模型与思考强度选择。
- `POST /discover-models`：针对尚未保存的自定义表单探测候选模型（地址校验、出站守卫、响应上限与超时；不支持的类型明确返回 `supported: false`）。
- `POST /providers/:id/test`、`POST /configured/:id/test`：服务校验（内置模板走本地目录）与已存模型的有界推理探测，不返回上游正文。
- `POST /connections/:id/oauth/start`、`GET /oauth/authorizations/:attemptId`、`POST /oauth/authorizations/:attemptId/cancel`：预留 OAuth 入口，当前返回 `available: false` / `oauth_not_supported`。

公开 API 在 `index.ts`：`ModelsModule`、`ModelsService`、`ModelExecutionService` 及资源视图类型。`assistant`
只应经这个 barrel 依赖模型目录，不反向被 `models` 引入。

## 执行绑定

`ModelExecutionService.resolveTurnModel(userId)` 在回合开始时把选择解析成一份不可变
`ModelExecutionBinding`：用户选中的模型优先；没有选择时跟随部署 `chat` 角色；显式选择的
连接缺失、断连、凭据缺失/被篡改、强度不再支持时返回不可用原因，**绝不回退到部署模型**。
OAuth 与云账号连接暂时返回 `auth_unavailable`，不会拿部署凭据顶替。
`createChatModel(binding)` 对内建/自定义共用 pi-ai 协议适配器，模型实例只在真正调用时构造。

## 验证

- `domain/**/*.spec.ts`：能力/思考声明、选择规则、游标与配置校验。
- `infrastructure/crypto/model-keyring.spec.ts`：缺密钥 fail-closed、生产门禁、篡改失败。
- `src/llm-runtime/catalog/catalog.spec.ts`：目录版本、摘要与无凭据泄漏。
