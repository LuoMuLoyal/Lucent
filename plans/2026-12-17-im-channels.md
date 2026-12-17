---
title: IM 渠道与消息入站
---

# IM 渠道与消息入站

> 状态：**待实施**。2026-12-17 起草（含 QwenPaw / OpenClaw / AgentCore 对标调研全文与执行裁决）。
> **其它文档不要链到本路径**；做完即删（AGENTS.md）。本文件自洽，不依赖仓外草稿。

> **执行裁决**（2026-12-17 修订：**IM 层直接搬 QwenPaw，不自写飞书/钉钉/企微适配器**）
>
> 1. **IM 渠道 ≠ MCP 连接器**：聊天入站/出站是 `channels` 限界；`connectors` 只管远程 MCP。禁止把钉钉/飞书塞进 UserConnector。
> 2. **整包照搬 QwenPaw 渠道能力**：`Lucent/apps/channel` vendor/依赖上游 **完整** QwenPaw（源码树或 `pip` 按上游 `pyproject` **原样安装全部 dependencies**，含 agentscope 等；各 `plugins/channel/*/plugin.json` 的 optional 一并装齐）。**禁止**「依赖太重就裁掉」；**禁止**在 Nest 重写 driver；**禁止**只挑三家渠道。
> 3. **唯一自写接缝：`ProcessHandler`**：指向 Lucent assistant（推理仍在 Lucent）。这是接线，不是砍依赖——上游包该装的全装，只是入站后的 `process` 不走 QwenPaw 自己的 agent turn。
> 4. **运行形态：`Lucent/apps/channel` 侧车**（目录名 `channel`，Apache 允许改名，留 NOTICE）：起 `ChannelManager` + 全渠道插件。产品 UI 仍是 Luminous（不把 QwenPaw Console 当我们的壳）；**安装面不作轻量化 excise**。
> 5. **渠道目录（上游 `plugins/channel/`，交付时全带）**：`azure_bot`、`dingtalk`、`discord`、`feishu`、`imessage`、`matrix`、`mattermost`、`mqtt`、`onebot`、`qq`、`sip`、`slack`、`telegram`、`voice`、`wechat`、`wecom`、`xiaoyi`、`yuanbao`（以钉死的上游 tag 目录为准；上游增删跟 tag 升）。平台特有限制（如 iMessage 仅 macOS）跟上游行为，不在 Lucent 侧再砍清单。
> 6. **安全**：沿用上游 access_control / 群策略，映射 Lucent 用户绑定；凭证进 secret box；未 pairing 不静默挂用户。
> 7. **验收**：全目录插件可发现/可配置；至少多条异构渠道（含中国系 + Telegram/Discord 等）端到端闭环；其余渠道有启用冒烟或上游等价测试门禁；NOTICE 完整。

---

# 调研：QwenPaw、OpenClaw 与 AgentCore 的 harness / IM

调研日期 2026-12-17。目的：在 lucent-runner 已落地后，决定 Lucent 要不要、怎样做 IM 渠道，以及 harness 边界如何划。

## 结论

- **OpenClaw** 是 channel-first：Gateway 常驻，主入口是各 IM；agent turn 是组件。另有 **node host** 做本机执行——Lucent 已对齐的是这一侧（`lucent-runner`），不是整套 Gateway。
- **QwenPaw** 是个人工作站：Console / TUI / IM 共用同一 agent；渠道配置在 `agent.json`，插件化、热更新；中国 IM（钉钉/飞书/企微/微信/QQ）一等公民。
- **阿里云 AgentCore** 把 QwenPaw 等当作托管 Harness；应用侧走 AG-UI+SSE；平台级外渠对接钉钉/飞书/企微。
- Lucent 应学：**渠道入站管线 + 严格与 MCP 分家 + DM/群策略**；不学：在 runner 里重写模型循环，或把所有 IM 塞进 connectors 表。

## 对比总表

| 维度       | QwenPaw                                 | OpenClaw                                            | Lucent 现状 / 目标                         |
| ---------- | --------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| 产品重心   | 本机工作站 + 多入口                     | 渠道即产品，Gateway 常驻                            | Luminous 主 UI；IM 为可选入口              |
| Harness    | 本机 loop；云上 AgentCore 托管引擎      | Gateway 内 turn + 可插拔 harness；node 执行本机命令 | 循环在 Lucent；runner = node               |
| 中国 IM    | 钉钉/飞书/企微/微信/QQ 优先             | 飞书/QQ 有；微信/企微偏外部插件                     | vendor 全套（含飞书/钉钉/企微/微信/QQ…）   |
| 西方 IM    | Discord/Telegram/iMessage 等            | Telegram bundled；WhatsApp/Slack/Discord 等极宽     | vendor 全套（含 Telegram/Discord/Slack…）  |
| 配置       | `~/.qwenpaw/workspaces/{id}/agent.json` | `channels.*` + 插件安装                             | Lucent DB + 用户设置；凭证加密             |
| 主动推送   | `channels send` / channel_message skill | Gateway 出站                                        | 渠道出站 + 现有 notifications              |
| 与工具关系 | Skills + MCP + Sandbox                  | 渠道插件 + 节点能力面                               | connectors=MCP；runner=本机；channels=聊天 |

## QwenPaw

- 仓库：https://github.com/agentscope-ai/QwenPaw （Apache-2.0；AgentScope）
- 文档：https://github.com/agentscope-ai/QwenPaw/blob/main/website/public/docs/channels.en.md 、config.en.md、cli.en.md
- 站点：https://qwenpaw.agentscope.io/
- 渠道：console、dingtalk、feishu、discord、telegram、qq、imessage（仅 macOS）、mattermost、matrix、wecom、wechat（iLink）、xiaoyi、mqtt、voice 等。
- 配置方式：Console Settings → Channels，或编辑 `agent.json`；保存热重载。渠道卡可先于插件出现，「Plugin not installed」需先装插件。
- CLI：`qwenpaw channels list|config|send`；主动通知需 `--agent-id/--channel/--target-user/--target-session/--text`，先用 `chats list` 查会话，禁止猜 ID。
- 安全：Sandbox（Seatbelt / Bubblewrap / AppContainer）、Tool Guard、File Guard、Skill Scanner、Access Policy。
- Harness 角色：本机完整 agent；Console/TUI/IM 同一 memory/skills/MCP/session。

## OpenClaw

- 文档：https://docs.openclaw.ai/channels 、https://docs.openclaw.ai/concepts/architecture 、https://docs.openclaw.ai/nodes/node-host
- 解读：https://dpsm.github.io/agent-harness-anatomy/openclaw/
- Gateway：单机一个长驻进程；渠道 in-process；WS 控制面（默认 `127.0.0.1:18789`）。
- 入站管线：ingest → classify → preflight → resolve → assemble → dispatch → finalize；持久化先于执行；可有 SQLite ingress 队列。
- DM：`dmPolicy` = pairing | allowlist | open | disabled；群：`groupPolicy` + mention gating + allowlists。
- 渠道面极宽：Telegram（bundled）、WhatsApp/Discord/Slack（官方插件）、Signal、iMessage、Matrix、飞书、QQ、Teams、LINE、Mattermost、SMS、WebChat，以及 WeCom/微信等外部插件；另有 A2A、Reef。
- Node：`role: node` 出站连 Gateway；`system.run` 审批在节点本地；与 Lucent runner 同构。

## AgentCore 托管 Harness

- 文档：https://www.alibabacloud.com/help/en/agentcore/agent-instructions-managed-harness
- Harness = 执行 Agent Loop 的引擎（调模型、工具、决定下一步）。类型含 QwenPaw、Qoder、Codex、Pi、Hermes、DeepSeek Harness。
- 应用接入：AG-UI + SSE Endpoint；平台外渠：钉钉 / 飞书 / 企微。
- 能力矩阵共性：Skill、MCP、沙箱会话；QwenPaw 用 Platform 模型连接便于换模型。

## 对 Lucent 的含义

已完成的 runner 计划解决了「本机工具面」；本计划解决「人从哪说话进来」。

**怎么搬（结论）：** QwenPaw 渠道层已经是完整产品——`BaseChannel` + `ChannelManager` + 统一队列 + **`plugins/channel/*` 全目录**。接缝只有 `process`。Lucent **整段 vendor**，只换 `ProcessHandler` → assistant；不要 Nest 重写任何平台，也不要人为缩成「先三家」。

不要做：

- 在 Nest 里重写任一 IM 协议栈。
- 交付物只含 feishu/dingtalk/wecom，其余「以后再说」。
- 在 lucent-runner 内嵌第二套模型循环。
- 把 IM bot token 当成 UserConnector / MCP。
- 把 QwenPaw Console 替换成 Lucent 的产品壳（Luminous 仍是 App UI）。
- 以「依赖重」为由裁 pyproject / 少装插件依赖。

要做：

- `apps/channel` **按上游完整依赖安装** + 全渠道插件；`ProcessHandler` → Lucent assistant。
- Lucent 绑定 / pairing / 密钥 / Luminous 全渠道列表 / compose。
- Apache-2.0 NOTICE；上游 tag 钉死。

---

# 执行计划

## 发行物边界

- **`Lucent/apps/channel`（Python 侧车）**：上游 QwenPaw **完整安装**（`pyproject` 依赖原样，不裁）+ **`plugins/channel/*` 全集**；入口 `ChannelManager.from_config(process=lucent_process_handler, ...)`，按配置 `start`。
- **Lucent monolith `channels` 模块**：Prisma 绑定、pairing、密钥、侧车配置、目录 API、`sendChannelMessage`、OpenAPI；不含平台协议实现。
- **Luminous**：全渠道列表；绑定/解绑/状态。
- **产品壳不换**：不把 QwenPaw Console 当成 Luminous；推理默认走 Lucent `ProcessHandler`（上游 agent 依赖照装，不当借口删除）。

## 端到端目标

1. Luminous 展示并支持配置上游全渠道目录中的任一渠道（平台限制如 iMessage/macOS 按上游）。
2. Lucent 下发配置；`apps/channel` 装载全插件，仅对 `enabled` 的渠道 `start`。
3. 任意已启用渠道：IM → QwenPaw 插件 → `lucent_process_handler` → assistant → 出站回会话。
4. 审计在 Lucent；主动推送经侧车 `send`。

## 架构裁决

```text
各 IM 平台（飞书/钉钉/企微/微信/QQ/Telegram/Discord/Slack/…）
   │  QwenPaw plugins/channel/* 原样
   ▼
apps/channel (Python)
   ChannelManager + 全量 BaseChannel 插件
   │  AgentRequest(content_parts)
   ▼
ProcessHandler ──► Lucent assistant
   │  Event 流
   ▼
BaseChannel.send_* ──► 对应 IM 平台

lucent-runner 仍只经由 Lucent runner 网关；不直连 IM。
```

### Vendor 范围（钉死）

| 搬 / 装                                         | 说明                                                                                                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 上游 QwenPaw **完整依赖**                       | 按钉死 tag 的 `pyproject.toml` `dependencies`（及上游文档推荐的 extra，如 `full`）**原样 pip/镜像安装**；agentscope、playwright、mcp 等凡上游列出的一律装，**禁止**以体积/「无关」为由删除       |
| `src/qwenpaw/app/channels/` + 所需 `qwenpaw` 包 | 整包可用；目录可落在 `apps/channel`，改名留 NOTICE                                                                                                                                               |
| **`plugins/channel/*` 全部**                    | azure_bot、dingtalk、discord、feishu、imessage、matrix、mattermost、mqtt、onebot、qq、sip、slack、telegram、voice、wechat、wecom、xiaoyi、yuanbao（跟 tag）；各插件 `optional_dependencies` 全装 |
| Lucent `ProcessHandler`                         | 自写接线；不是砍包                                                                                                                                                                               |

| 不做（产品边界，不是砍依赖）                    | 说明                      |
| ----------------------------------------------- | ------------------------- |
| 用 QwenPaw Console 替换 Luminous                | UI 壳仍是我们的 App       |
| 默认用 QwenPaw agent turn 替代 Lucent assistant | 入站仍进 Lucent；依赖照装 |

### `ProcessHandler` 合同（上游原文语义）

```python
# qwenpaw.app.channels.base
ProcessHandler = Callable[[Any], AsyncIterator["Event"]]
# 入参：AgentRequest（含 content_parts、session/user 元数据）
# 出参：异步迭代 Event（含 completed 消息事件），供渠道 send_event / send_content_parts
```

Lucent handler 职责：解析 `content_parts` 文本/图片 → 解析 platform user / session meta → **查 Lucent ChannelBinding**（可 HTTP 问 monolith）→ 调 assistant → 把助手输出收成 QwenPaw `Event`/`TextContent` yield 回去。确认态 `confirmation_required` 先映射成渠道纯文本。

### 多租户与会话

- 绑定表在 Lucent：`(userId, channel, platformUserId)`；侧车每条入站用 meta 问 Lucent「这是谁」。
- 会话键：`(userId, channel, platformConversationId)` → Lucent `conversationId`。
- 禁止默认「一个群 bot = 一个 Lucent 用户」。

## 落地顺序

1. **上游钉 tag + vendor**：`channels/` 核心 + **`plugins/channel` 整树**；NOTICE；锁定版本。
2. **`apps/channel`**：插件发现测试——目录内每个 channel id 可 load；echo `ProcessHandler`；任选 1～2 个渠道做真机连通冒烟（工程顺序，**不是**产品范围）。
3. **真 handler** + Lucent 绑定 API。
4. **monolith**：Prisma、pairing、密钥、**全渠道 directory/OpenAPI**、侧车 config。
5. **Luminous**：全渠道列表 UI + 主动出站。
6. **矩阵验收**：中国系 + 国际系至少各 2 条真闭环；其余渠道 enabled 冒烟或 CI 加载门禁全绿。
7. compose `channels` capability + migration-log；删本计划。

## 明确不做（本期）

- Nest 手写任何 IM 协议栈。
- 只交付三家中国 IM。
- **裁剪上游依赖**或「轻量 channel 发行物」。
- 用 QwenPaw Console 替换 Luminous。
- 为「干净」重写 `BaseChannel`。

## 验收清单

- [ ] `apps/channel` 安装与上游 tag 依赖一致（含 extras/插件 optional）；CI 可断言未私自删依赖。
- [ ] `plugins/channel/*` 全员可配置；插件数 == 上游目录数。
- [ ] ≥2 条中国系 + ≥2 条国际系真闭环；其余可注册/可启用。
- [ ] pairing / 群策略 / confirmation / runner 降级可测。
- [ ] Apache NOTICE；OpenAPI + 客户端；migration-log；删本计划。

## 运维注意（不是砍功能的理由）

- 镜像会更大——接受，照搬成本。
- 上游漂移：钉 tag；升级显式 chore。
- 双进程：健康检查；密钥权限。

## 参考链接

- https://github.com/agentscope-ai/QwenPaw （Apache-2.0）
- `src/qwenpaw/app/channels/base.py`、`manager.py`
- `plugins/channel/*`（全集）
- https://github.com/agentscope-ai/QwenPaw/blob/main/website/public/docs/channels.en.md
