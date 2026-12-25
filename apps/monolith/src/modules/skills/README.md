---
type: module-design
title: 用户 Skills
description: 用户安装的纯文本 Skills。按需加载正文，不带网络凭据。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-skills
x-lucent-parent: /explanation/architecture.md
---

# skills

用户安装的纯文本 Skills。与 `connectors` 分开：skill 不带网络和凭据，安装连接器也不会自动带上 skill。

## 边界

- 管：`UserSkill` 的安装、更新、启停、卸载；助手 `load_skill` 读取已启用正文。
- 不管：远程 MCP 连接器（`connectors`）；插件包里的 skill 贡献由客户端同步进本模块。

Skill 正文不进 system 提示词。模型用 `load_skill` 把它拿回来，结果落在 tool result 里。

## 接口

挂在 `/api/v1/skills`，不在 `/user` 前缀下。别人的 id 查出来是 404。列表的 `limit` 最大 100。
