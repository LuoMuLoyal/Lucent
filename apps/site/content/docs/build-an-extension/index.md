---
title: '插件、MCP 与 skill'
slug: build-an-extension
description: 'Luminous 的官方插件、MCP 连接器和 skill 都由 Lucent 提供，字段与行为以文档站和 API 参考为准'
order: 10
---

Luminous 的扩展能力由 Lucent 提供，分三条路：官方插件、MCP 连接器和 skill。这一页说明它们各自是什么，以及去文档站的哪一页看契约

## 插件

官方插件目录按客户端 `appVersion` 过滤出兼容版本，插件分三类：`builtin` 在客户端里增加组件或模型，`declarative` 提供规则包、布局模板、skill 或连接器预设，`server` 向助手注册服务端 tools。每个用户的安装与启用状态由 Lucent 保存

带权限的插件在启用前会展示它要用的权限，关闭后对应界面与功能隐藏，可以随时重新启用。目录源是仓库内的官方集，客户端离线时回落到打包的同一份目录，没有公开注册表。包格式、兼容性规则与边界见 [插件模块](/docs/lucent/modules/plugins)

## 连接器与 skill

[连接器模块](/docs/lucent/modules/connectors)写的是边界：连接器是用户自己挂上的远端 MCP server，带网络和凭据，skill 是纯文本，不带凭据，别人的 id 查出来是 404，列表的 `limit` 最大 100

安装可以是目录里的一条、一个 URL，或一份 `mcpServers` 文档，`requireConfirm` 为真时，助手调用该连接器的工具会停在确认，不会打到远端

## 接口在哪

插件挂在 `/api/v1/plugins`，连接器挂在 `/api/v1/connectors`，skill 挂在 `/api/v1/skills`，每一条的请求和响应在 [接口一览](/docs/extension-reference/)，原文在 [API 参考](/api-reference/)

## Lucent 自己对外的 MCP

`/api/v1/mcp` 是 Lucent 把知识检索暴露出去的端点，不在 OpenAPI 里，开关、鉴权和暴露范围写在 [环境变量](/docs/lucent/reference/environment-variables) 的 MCP 一节

客户端的功能说明在 [Luminous 文档](/docs/luminous)，后端与这份网站的仓库是 [Lucent](https://github.com/LuoMuLoyal/Lucent)，客户端仓库是 [Luminous](https://github.com/LuoMuLoyal/Luminous)
