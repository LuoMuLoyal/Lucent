---
type: module-design
title: 插件目录与安装状态
description: 官方插件目录（bundled Luminous index）与按用户的安装/启用状态同步。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-id: mod-plugins
x-lucent-parent: /explanation/architecture.md
---

# plugins — directory + install state

官方插件目录与用户安装/启用状态。与 runner 正交：本机 stdio/shell 不归本模块。

## 边界

**做什么**

- 按 `appVersion` 过滤官方目录（`semver` + Ajv 校验 bundled `index.json`）
- 目录项返回类型化 `dependencies.plugins`（清单依赖的插件 id 列表），供客户端启用时解析依赖闭包；`luminous.ocr` 依赖 `luminous.medicine-core`，`luminous.auth-core` 依赖 `luminous.storage-core`，`luminous.network-core` 依赖 `luminous.auth-core`，`luminous.sync-core` 依赖 `luminous.storage-core`
- 从每个 bundled 清单返回完整 `contributions`（components/layoutTemplates/skills/connectors/tools/rules/settings/models/assets/tabs/routes/actions/services）与 `network.allowedDomains`；清单 schema 提供空数组默认值，Ajv `useDefaults` 在加载时补齐，不手写归一化；`settings`（设置项定义与选项）与 `assets`（id/path/kind/sha256）均为类型化契约; `tabs`（id/path/title/group/icon/order/defaultVisible/special/public）、`services`（id/title/description，要求 `service.provide` 权限覆盖）、`routes`（id/path/title/component/public）与 `actions`（id/title/description）同为类型化契约
- 按用户存取安装/启用状态（乐观并发 `revision`）

**不做什么**

- 不因 `safetyCritical` / `removable` 拒绝启用或禁用
- 不镜像 GitHub 外仓；目录源是 Luminous 仓内官方集的 bundled 副本
- 不执行第三方可执行代码；server `contributes.tools` 由 assistant 按已启用插件
  暴露，并把 `plugin_*` 派发到宿主处理器；本模块只管目录与安装状态
- bundled 目录随 Luminous `plugins/` 同步；含 builtin（五个表面核心组件插件
  `luminous.{today,record,medicine,review,mine}-core` 与
  `luminous.health-kit` / `luminous.meal-kit` / `luminous.workout-kit` /
  `luminous.labs-kit` / `luminous.meds-kit` / `luminous.cycle-kit` 导入组件包闸）、
  declarative 与 server 官方包

## 官方插件边界

- **builtin**：宿主编译代码；清单声明 `components`/`tabs`/`routes`/`actions` 等贡献，
  Luminous 侧 builtin host 模块（tab 页面、路由表、动作处理器、服务提供者）在清单
  启用时通过插件内核激活、禁用时撤销；客户端不能靠清单 JSON 注入任意 Dart/原生代码。
- **declarative**：skills / layoutTemplates / rules / connectors 在客户端按开关同步；
  rules 只闸宿主已编译的 `ruleIds`。
- **server**：`contributes.tools` 由 assistant 按用户启用状态暴露，`plugin_*` 在宿主
  处理器派发；未知工具回错误信封。
- 不下载或执行第三方 Dart / 原生二进制；外部 Flutter 应用只作领域模型与交互参考，
  不 vendor 源码，新 UI 先进入宿主组件目录再挂 builtin 闸。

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
