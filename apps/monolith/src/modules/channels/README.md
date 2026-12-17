---
type: module-design
title: IM 渠道绑定与侧车接缝
description: Lucent 侧 ChannelBinding / pairing / 内部 resolve·turn；协议栈在 apps/channel。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-17T00:00:00Z'
x-lucent-id: mod-channels
x-lucent-parent: /explanation/architecture.md
---

# channels — IM bindings + sidecar seam

IM 聊天入站/出站的 Lucent 限界。平台协议在 `apps/channel`（QwenPaw）；本模块只做用户绑定、配对与 assistant turn。

## 边界

**做什么**

- 官方渠道目录（与 `apps/channel/plugins` 对齐）
- `(channel, platformUserId)` → Lucent `userId` 绑定；pairing 码绑定
- 每用户×渠道 bot 凭证（AES-GCM secret-box）与侧车明文 config
- 侧车内部 `resolve` / `turn` / `sidecar-config`（`CHANNEL_SIDECAR_SECRET`）
- 主动出站 `POST /channels/messages/send` → 侧车 `POST /internal/send`

**不做什么**

- 不实现飞书/钉钉等协议栈（禁止 Nest 重写 driver）
- 不把 IM bot token 存成 UserConnector / MCP
- 不在本模块跑第二套模型循环

## 契约

```text
GET  /channels/directory              → { items }
GET  /channels/bindings               → { items }
DELETE /channels/bindings/:id         → { deleted: true }
POST /channels/pairing-codes          → { code, expiresAt, channel }
GET  /channels/bots                   → { items }   (hasSecrets，不回显明文)
PUT  /channels/:channel/bot           → bot         (secrets 写入后不回显)
DELETE /channels/:channel/bot         → { deleted: true }
POST /channels/internal/resolve       → bound | reason   (sidecar secret)
POST /channels/internal/turn          → { conversationId, content }
GET  /channels/internal/sidecar-config → { items }  (解密后的 secrets+config)
POST /channels/messages/send          → { ok: true }  (JWT；经侧车出站)
```

## 密钥

| Env                        | 用途                                                     |
| -------------------------- | -------------------------------------------------------- |
| `CHANNEL_SIDECAR_SECRET`   | 侧车↔monolith；请求头 `x-channel-sidecar-secret`         |
| `CHANNEL_SIDECAR_BASE_URL` | monolith→侧车出站基址（如 `http://127.0.0.1:8787`）      |
| `CHANNEL_ENCRYPTION_KEY`   | bot secrets AES-GCM；缺省回退 `CONNECTOR_ENCRYPTION_KEY` |
