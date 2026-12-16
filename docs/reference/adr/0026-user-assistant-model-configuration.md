---
type: architecture-design
title: ADR-0026 用户自配助手模型的配置与执行边界
description: 用户模型配置与部署默认模型池分离；内置目录只在构建期生成，执行绑定按回合解析且无隐式回退。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-16T00:00:00Z'
x-lucent-id: adr-0026
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# ADR-0026: 用户自配助手模型的配置与执行边界

- **Status**: accepted
- **Date**: 2026-12-16
- **Deciders**: LuoMuLoyal

## Context

部署者的 `LlmRuntimeService` 角色模型池由环境变量与运维快照配置，不能被改造成用户的模型设置。
用户需要添加内置或自定义提供商、保存各自凭据、选择模型与思考强度，并且一旦显式选择，
调用必须使用该绑定；失败时不能悄悄回退到部署模型。协议、工具调用、标题润色与工具内生成
也必须共享同一个回合绑定。

## Decision

1. **三个概念分表**：Provider（用户自己的接入目标）、Connection（承载封存凭据与云资源）、
   Model（真实 wire id、逐模型协议、能力与思考等级映射）与 Selection（每用户至多一条）。
   Selection 不写 `UserSetting` 的键值表。
2. **内置目录只在构建期生成**：`scripts/catalog/generate-model-catalog.ts` 从锁定的
   `@earendil-works/pi-ai` 版本生成受版本管理的目录资产，带源版本与摘要校验；运行时只读
   快照，不读宿主环境或外部 harness 安装目录。模板只是创建建议，保存后的端点、协议、模型
   与凭据归用户，目录版本不自动覆盖。
3. **凭据独立封存**：`ASSISTANT_MODEL_ENCRYPTION_KEY` 是独立 AES-256-GCM 密钥，不复用
   `CONNECTOR_ENCRYPTION_KEY`，也不进入运维快照。生产缺密钥拒绝启动；其它环境缺密钥时任何
   带秘密的写入失败而不是降级明文；解密失败、篡改或未知 key 版本不回退为空凭据。修改目标
   端点/协议/云资源会撤销旧凭据并要求重新授权。
4. **回合级不可变绑定**：`ModelExecutionService.resolveTurnModel(userId)` 在回合开始时解析
   选择或部署默认，生成 `ModelExecutionBinding`（协议、端点、认证方式、上游模型、能力、
   有效强度、配置版本）。显式模型不可用时返回具体原因（`MODEL_NOT_USABLE`），绝不回退到
   部署模型；选择不改变进行中的回合。
5. **协议 SPI 与 LangChain 桥接**：`src/llm-runtime/protocols/` 用 pi-ai 的协议实现执行
   全部目录协议，向上桥接为 `BaseChatModel`（文本/思考增量、工具调用、图片块、usage）；
   内置与自定义走同一构造路径。所有用户模型的 HTTP 请求经过出站守卫（DNS 解析后阻断私网/
   回环/云元数据地址、拒绝跨源重定向、私网需部署显式开关）。
6. **助手全链路共用绑定**：主图、deepagents、子智能体、生成兜底、再生成/恢复、标题润色与
   工具内结构化生成使用同一绑定；用户模型的简单回答缓存键包含用户与绑定版本；助手消息持久化
   可空 `generatedBy`（服务名、模型 ID/名称、实际强度），不把凭据写入消息、缓存或日志。
7. **满意度诚实**：`/assistant/capabilities` 按当前用户有效模型计算 `chatModelConfigured`、
   `interactiveChatReady`、`model` 与 `inputModalities`；工具受模型能力门控（
   `model_tool_unsupported` / `model_auth_required`），没有工具能力的模型仍可普通问答。
8. **OAuth 与云账号暂为预留**：本轮不实现第三方 OAuth 授权与云账号交换；目录仍列出真实
   认证方式，连接可保存配置但执行时返回 `auth_unavailable`，预留授权端点返回
   `oauth_not_supported` 不可用信息，不用部署方云身份兜底。

## Consequences

- 部署默认模型池与用户配置互不影响；未选择模型的用户行为保持不变。
- 用户模型的凭据与协议执行集中在一层，新增协议只需补协议适配与目录模板，不需要改助手链路。
- OAuth/云账号流程实现后应替换 `auth_unavailable` 分支并补齐对应真实连接测试，而不改变
  绑定与助手调用边界。
