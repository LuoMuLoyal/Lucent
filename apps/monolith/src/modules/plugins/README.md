---
type: module-design
title: 插件目录与安装状态
description: 官方插件目录（bundled Luminous index）与按用户的安装/启用状态同步。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-17T00:00:00Z'
x-lucent-id: mod-plugins
x-lucent-parent: /explanation/architecture.md
---

# plugins — directory + install state

官方插件目录与用户安装/启用状态。与 runner 正交：本机 stdio/shell 不归本模块。

## 边界

**做什么**

- 按 `appVersion` 过滤官方目录（`semver` + Ajv 校验 bundled `index.json`）
- 按用户存取安装/启用状态（乐观并发 `revision`）

**不做什么**

- 不因 `safetyCritical` / `removable` 拒绝启用或禁用
- 不镜像 GitHub 外仓；目录源是 Luminous 仓内官方集的 bundled 副本
- 不执行插件代码；声明式/服务端 tools 在后续切片
- bundled 目录随 Luminous `plugins/` 同步；含 builtin（`luminous.health-kit` /
  `luminous.meal-kit` / `luminous.workout-kit` / `luminous.labs-kit` /
  `luminous.meds-kit` / `luminous.cycle-kit` 六个导入组件包闸）、declarative 与
  server 官方包

## 契约

```text
GET  /plugins/directory?appVersion= → { items, blocked }
GET  /plugins/installs              → { items: PluginInstall[] }
PUT  /plugins/installs/:pluginId    → PluginInstall | 409
```

| operationId           | 端点                               |
| --------------------- | ---------------------------------- |
| `listPluginDirectory` | `GET /plugins/directory`           |
| `listPluginInstalls`  | `GET /plugins/installs`            |
| `savePluginInstall`   | `PUT /plugins/installs/{pluginId}` |
