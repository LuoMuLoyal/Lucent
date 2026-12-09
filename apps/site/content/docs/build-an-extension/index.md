---
title: 'MCP 与 skill'
slug: build-an-extension
description: 'Luminous 的 MCP 连接器和 skill 由 Lucent 提供。字段与行为以文档站和 API 参考为准。'
order: 10
---

Luminous 里的 MCP 连接器和 skill 都走 Lucent。这一页只说明它们各是什么、去文档站的哪一页看契约。

## 两件事分开存

[连接器模块](/docs/lucent/modules/connectors)写的是边界：连接器是用户自己挂上的远端 MCP server，带网络和凭据；skill 是纯文本，不带。别人的 id 查出来是 404。列表的 `limit` 最大 100。

安装可以是目录里的一条、一个 URL，或一份 `mcpServers` 文档。`requireConfirm` 为真时，助手调用该连接器的工具会停在确认，不会打到远端。

## 接口在哪

连接器挂在 `/api/v1/connectors`，skill 挂在 `/api/v1/skills`。每一条的请求和响应在 [接口一览](/docs/extension-reference/)，原文在 [API 参考](/api-reference/)。

## Lucent 自己对外的 MCP

`/api/v1/mcp` 是 Lucent 把知识检索暴露出去的端点，不在 OpenAPI 里。开关、鉴权和暴露范围写在 [环境变量](/docs/lucent/reference/environment-variables) 的 MCP 一节。

客户端的功能说明在 [Luminous 文档](/docs/luminous)。后端与这份网站的仓库是 [Lucent](https://github.com/LuoMuLoyal/Lucent)，客户端仓库是 [Luminous](https://github.com/LuoMuLoyal/Luminous)。
