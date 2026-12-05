---
type: module-design
title: 外部 MCP 连接器与 Skills
description: 用户自己安装的外部 MCP 连接器，以及纯文本 Skills。两者分开存：连接器带网络和凭据，skill 不带。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-04T00:00:00Z'
x-lucent-id: mod-connectors
x-lucent-parent: /explanation/architecture.md
---

# connectors

用户自己安装的外部 MCP 连接器，以及纯文本 Skills。两者分开存：连接器带网络和凭据，skill 不带。

## 边界

连接器是用户挂上的远端 MCP server。静态 token 和 OAuth access/refresh token 用 `CONNECTOR_ENCRYPTION_KEY` 做 AES-256-GCM，按条独立 IV。生产环境没有一把 32 字节的密钥就不起进程。

OAuth 的一次性 state 放在 auth 模块已有的缓存里，回调地址沿用登录那套白名单：带端口的 loopback `http`，或 `CORS_ORIGIN` 里的 `https`。自定义 scheme 不放行。登录用的 provider 联合类型没有加一项，因为那套校验还绑着 `/login/oauth/...` 路径。

`AMAP_MCP_ENABLED` 与 `AMAP_MCP_KEY` 仍会合成一个 slug 为 `amap` 的内置 server，直到这个用户自己安装了 slug `amap` 的连接器。目录里的高德条目在安装时会把运维密钥抄进该用户的密文，只此一次。

Skill 正文不进 system 提示词。模型用 `load_skill` 把它拿回来，结果落在 tool result 里。

## 接口

挂在 `/api/v1/connectors` 与 `/api/v1/skills`，不在 `/user` 前缀下。别人的 id 查出来是 404。列表的 `limit` 最大 100。

安装可以是目录 id、一条 URL，或一份 `{"mcpServers":{...}}`。`staticHeaders` 里不接受 Authorization、token、secret 这类名字，密钥走 token 或 OAuth 字段。

`requireConfirm` 为真时，助手调用该连接器的工具会返回 `confirmation_required`，不会真的打到远端。确认通道还没有，开关默认关。
