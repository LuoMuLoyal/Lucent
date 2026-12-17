---
title: IM 渠道与消息入站
---

# IM 渠道与消息入站

> 状态：**待实施**。2026-12-17 起草（含 QwenPaw / OpenClaw / AgentCore 对标调研全文与执行裁决）。
> **其它文档不要链到本路径**；做完即删（AGENTS.md）。本文件自洽，不依赖仓外草稿。
>
> **执行裁决**
>
> 1. **IM 渠道 ≠ MCP 连接器**：聊天入站/出站是 `channels`（或同等命名）限界；`connectors` 继续只管远程 MCP 工具面。禁止把钉钉/飞书塞进 UserConnector。
> 2. **推理循环仍在 Lucent**：渠道只负责 normalize → 用户绑定 → 会话路由 → 调 assistant（及必要的 tickets/通知）；本机 fs/shell/MCP 继续走已落地的 `lucent-runner`，渠道进程不另起一套 agent loop。
> 3. **首发渠道（中国产品优先）**：飞书 / 钉钉 / 企微 第一批；Telegram 作为西方对照第二批。WhatsApp / Discord / Slack 不挡首发，列入后续插件化渠道。
> 4. **安全默认**：DM 默认 pairing 或 allowlist（照 OpenClaw `dmPolicy`）；群默认 require-mention + allowlist；凭证进 secret box，不进日志与提示词。
> 5. **验收**：至少一条渠道端到端（用户在 IM 说话 → Lucent 助手回复回同一会话）；主动推送可走渠道出站或复用 notifications；Luminous 可绑定/解绑渠道账号；与 runner、connectors、plugins 计划正交。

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
| 中国 IM    | 钉钉/飞书/企微/微信/QQ 优先             | 飞书/QQ 有；微信/企微偏外部插件                     | 首发飞书/钉钉/企微                         |
| 西方 IM    | Discord/Telegram/iMessage 等            | Telegram bundled；WhatsApp/Slack/Discord 等极宽     | Telegram 第二批                            |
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

不要做：

- 在 lucent-runner 内嵌第二套模型循环来接 IM。
- 把 IM bot token 当成 UserConnector / MCP。
- 第一期追求 OpenClaw 全渠道清单。

要做：

- 独立渠道限界 + 入站规范化 + 用户绑定 + 会话映射。
- 出站回复与主动推送。
- Luminous 绑定 UI（pairing 码或 OAuth/扫码，按平台）。
- 与 assistant 现有会话/确认/审计衔接；无人值守 tickets 默认仍不能执行危险本机命令（沿用 runner 档位与 confirmation）。

---

# 执行计划

## 发行物边界

- **Lucent monolith**：新模块（建议名 `channels`）+ Prisma 绑定表 + webhook/长轮询适配器 + 出站客户端；OpenAPI 导出。
- **Luminous**：设置里「消息渠道」绑定/解绑/状态；不在首屏塞渠道运营台。
- **不进本计划**：插件市场（另有插件仓库计划）、runner 能力面扩容、把 Luminous 改成仅 IM 客户端。

## 端到端目标

1. 用户在 Luminous（或管理流程）绑定一条飞书/钉钉/企微机器人到自己的 Lucent 账号。
2. 用户在 IM 里 @ 机器人或私聊（按策略）发消息。
3. Lucent 校验签名/凭证 → 解析用户绑定 → 打开或续上 assistant 会话 → 跑一轮助手（可带 runner 工具，若设备在线且策略允许）。
4. 回复经同一渠道回到原会话；审计落库。
5. （可选同期）tickets / suggestion 主动文案可经渠道出站投递，失败不拖垮站内通知。

## 架构裁决

```text
IM 平台 ──webhook/WS──► Lucent channels 入站
                           │ normalize + authz + bind user
                           ▼
                      assistant runtime（现有）
                           │ tools: connectors + runner MCP bridge
                           ▼
                      channels 出站 ──► IM 平台

lucent-runner 仍只经由 runner 网关被 invoke；不直连 IM。
```

- **会话键**：`(userId, channel, platformConversationId)` → Lucent `conversationId`（或专用 channel-thread）；群会话与私聊策略分开。
- **多租户**：一台 Lucent 上多个用户各自绑定；一条平台机器人应用可映射多用户（靠 platform user id / pairing），禁止「一个群 bot 共用一个 Lucent 用户」作为默认。
- **与 notifications**：站内信 / JPush 保留；渠道出站是并行投递面，类型与文案策略在业务层选择，不在 channels 里硬编码健康话术。

## 落地顺序

1. **限界与 schema**：`ChannelBinding`（userId、channel、platformUserId、credentials 引用、enabled、dmPolicy 覆盖）；密钥走现有 secret box 模式。
2. **入站管线骨架**（OpenClaw 启发、Lucent 自有实现）：verify → normalize → classify（message / reaction / ignore）→ resolve binding → assemble session → dispatch assistant → finalize outbound。第一期可同步；失败入可观测日志，队列可第二期。
3. **首个适配器（建议飞书）**：成熟官方 SDK/事件订阅；文档写清凭证字段与群 @ 策略。
4. **钉钉、企微**：复用同一 normalize/dispatch；各适配器只做平台差异。
5. **出站 + 主动推送 API**：内部 port `sendChannelMessage`；tickets outbox / suggestion 可选接入。
6. **Luminous UI**：设置页绑定状态、pairing、解绑；ARB 跟 HIG（短标签，不讲实现细节）。
7. **Telegram（第二批）**：对照 OpenClaw bundled 路径，验证西方 bot 模型；不阻塞首发。
8. **NOTICE / migration-log / 模块 README**：登记渠道与 connectors/runner 边界；完成后删本计划。

## 明确不做（本期）

- WhatsApp QR 会话、Signal、IRC、语音通道。
- 在渠道适配器内执行 shell / 读写用户磁盘。
- AG-UI 兼容层（除非以后要接 AgentCore；非 Lucent 自托管必选项）。
- 把渠道插件做成可热加载的第三方二进制（可先内置适配器；插件化跟插件仓库计划对齐后再说）。

## 验收清单

- [ ] 飞书（或钉钉）私聊：绑定用户 ↔ 机器人后，问答闭环。
- [ ] 群聊：未 allowlist / 未 @ 不触发；策略可测。
- [ ] 未绑定 platform user 走 pairing，不静默挂到错误 Lucent 用户。
- [ ] 助手 `confirmation_required` 时，IM 侧能看到征求确认的自然语言（可先文本，不做独立卡片协议）。
- [ ] runner 离线时仍可答不依赖本机的问题；依赖本机时降级说明清晰。
- [ ] OpenAPI + Luminous 客户端再生；migration-log 有切片；本计划文件删除。

## 未决（实施中拍板即可）

- 首个适配器最终选飞书还是钉钉（看凭证申请成本与现网账号）。
- 群会话是否默认禁用写工具 / 强制更高确认粒度。
- 渠道消息是否写入与 App 同一 conversation 时间线，或独立 channel-thread 仅摘要进 App。

## 参考链接（调研用，非仓内依赖）

- https://github.com/agentscope-ai/QwenPaw
- https://docs.openclaw.ai/channels
- https://docs.openclaw.ai/concepts/architecture
- https://www.alibabacloud.com/help/en/agentcore/agent-instructions-managed-harness
- https://dpsm.github.io/agent-harness-anatomy/openclaw/
