---
title: '插件、MCP 与 skill 的接口'
slug: extension-reference
description: '官方插件、连接器与 skill 的端点，请求和响应以 API 参考为准'
order: 20
---

下面每条都链到 [API 参考](/api-reference/) 里的对应页，行为上的边界在 [插件模块](/docs/lucent/modules/plugins)与[连接器模块](/docs/lucent/modules/connectors)，怎么用这些能力在 [插件、MCP 与 skill](/docs/build-an-extension/)

## 插件

路径前缀 `/api/v1/plugins`

| 操作                               | API 参考                                                          |
| ---------------------------------- | ----------------------------------------------------------------- |
| 按 `appVersion` 列出兼容的官方插件 | [listPluginDirectory](/api-reference/plugins/listPluginDirectory) |
| 列出当前用户的安装与启用状态       | [listPluginInstalls](/api-reference/plugins/listPluginInstalls)   |
| 保存某个插件的安装与启用状态       | [savePluginInstall](/api-reference/plugins/savePluginInstall)     |

## 连接器

路径前缀 `/api/v1/connectors`

| 操作                   | API 参考                                                                   |
| ---------------------- | -------------------------------------------------------------------------- |
| 列出已安装的连接器     | [listConnectors](/api-reference/connectors/listConnectors)                 |
| 可安装的目录           | [listConnectorCatalog](/api-reference/connectors/listConnectorCatalog)     |
| 从目录或 URL 安装      | [createConnector](/api-reference/connectors/createConnector)               |
| 导入 `mcpServers` 文档 | [importConnectors](/api-reference/connectors/importConnectors)             |
| 更新                   | [updateConnector](/api-reference/connectors/updateConnector)               |
| 删除                   | [deleteConnector](/api-reference/connectors/deleteConnector)               |
| 列出该连接器的工具     | [listConnectorTools](/api-reference/connectors/listConnectorTools)         |
| 刷新工具               | [refreshConnector](/api-reference/connectors/refreshConnector)             |
| 开始 OAuth             | [startConnectorOAuth](/api-reference/connectors/startConnectorOAuth)       |
| 完成 OAuth             | [completeConnectorOAuth](/api-reference/connectors/completeConnectorOAuth) |
| OAuth 回调             | [connectorOAuthCallback](/api-reference/connectors/connectorOAuthCallback) |

## Skill

路径前缀 `/api/v1/skills`

| 操作               | API 参考                                         |
| ------------------ | ------------------------------------------------ |
| 列出已安装的 skill | [listSkills](/api-reference/skills/listSkills)   |
| 安装               | [createSkill](/api-reference/skills/createSkill) |
| 更新               | [updateSkill](/api-reference/skills/updateSkill) |
| 删除               | [deleteSkill](/api-reference/skills/deleteSkill) |

## Lucent 对外的 MCP

`/api/v1/mcp` 不在这份 API 参考里，环境变量和暴露范围见 [环境变量](/docs/lucent/reference/environment-variables)
