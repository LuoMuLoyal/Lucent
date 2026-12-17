---
title: 插件仓库与目录服务
---

# 插件仓库与目录服务

> 状态：**进行中**。2026-12-17 起草；已落地步骤 1–3、设置页、本地目录回退，以及步骤 4 声明式切片：`contributes.skills`（medication-skill）与 `contributes.connectors`（notes-connector）；Luminous 截图目录已含 `/settings/ai/plugins`。步骤 4 其余（布局模板/规则）与步骤 5（`contributes.tools`）、Marketplace 仍待做；全部验收后再删本文件。
> **其它文档不要链到本路径**；做完即删（AGENTS.md）。本文件自洽，不依赖仓外草稿。
>
> **执行裁决**
>
> 1. **官方插件默认放在 Luminous 仓内目录**（如 `plugins/`：index + 各插件清单与包）。不另开 GitHub 插件外仓；外仓只在以后要收社区第三方时再考虑。
> 2. Lucent 提供目录 / 安装状态 API（按用户、换设备可恢复）；内容源就是 Luminous 仓内目录随发行同步或随客户端打包的官方集，**不是**再镜像一个外仓。
> 3. 验收：清单 schema + 内置/仓内插件经同一注册通路启用禁用 + 声明式贡献 + 服务端 tools 通路；与 runner 正交（本机 stdio/shell 不归插件）。
> 4. 权限安装时逐项展示为通用合规能力；不单为某一垂直领域写死架构。
> 5. **启用/禁用不加服务端强制限制**：不因 `safetyCritical` / `removable` 拒绝关闭或卸载；清单字段可保留作展示，不在 API 拦开关。

---

# 插件仓库调研：其他软件怎么组织，Luminous 怎么做

对比 Obsidian、VS Code、Home Assistant、Figma、Raycast、微信小程序、Joplin、Logseq 等的插件仓库，并给出 Luminous 插件仓库的形态、清单草案、审核签名和分阶段落地建议。调研日期 2026-12-16。

本页内容

[结论](#summary)[对比总表](#compare)[各家细节](#details)[Obsidian](#obsidian)[VS Code 与 Open VSX](#vscode)[Home Assistant 与 HACS](#ha)[Figma](#figma)[Raycast](#raycast)[微信小程序插件](#wechat)[移动端与跨平台例子](#mobile)[补充：Grafana、JetBrains、MCP Registry、Agent Skills](#extra)[对 Luminous 的建议](#advice)

## 结论

对标结论（调研当时）：外置 GitHub 索引适合多第三方作者（Obsidian/HACS 等）。**执行已改判**：官方集放 Luminous 仓内目录即可；Lucent 只做安装状态与目录 API，不强制外仓+镜像。版本字段、签名/哈希、blocked、按用户存安装状态仍然要。

- 仓库形态分三类：GitHub 索引文件（Obsidian、HACS、Logseq、Joplin）、中心化服务（VS Code Marketplace、Open VSX、Figma、JetBrains、Grafana、MCP Registry）、单一 monorepo 加 PR（Raycast）。对一个人维护的项目，GitHub 索引最省事。
- 清单普遍包含 id、版本、宿主最低版本或兼容范围、扩展点贡献；权限字段只有少数几家有（Figma 的 permissions 和 networkAccess），VS Code 和 Obsidian 的插件权限与宿主相同，靠审核和发布者信任兜底。健康数据场景应当从一开始就声明权限。
- 审核正在从“只审首次提交”转向“每个版本都自动扫描”：Obsidian 2026 年 5 月上线自动审核和安全记分卡；VS Code Marketplace 对每个版本做恶意软件扫描、密钥扫描和沙箱动态检测。
- 移动端的先例是收紧而不是放开：Joplin 的 iOS 版只允许安装官方推荐插件；微信小程序插件的代码由微信平台托管和分发，宿主在配置里写死插件版本。
- “一切皆插件”并不等于所有功能都能卸载：Home Assistant 的核心 integrations 仍随核心发布，2026 年 12 月起新 integrations 只进 Marketplace，进核心靠官方挑选；安全相关能力建议标成不可卸载的内置插件。

## 对比总表

| 软件                                        | 仓库形态                                                                                                 | 清单要点                                                                                                                       | 发布与审核                                                               | 分发与完整性                                                                            | 权限与沙箱                                                                        | 官方与社区                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Obsidian                                    | GitHub 仓库 obsidian-releases 的 community-plugins.json；2026 年 5 月起改为在 community.obsidian.md 提交 | manifest.json：id、version、minAppVersion、isDesktopOnly 等                                                                    | 以前首次提交人工审；现在每个版本自动扫描，人工审留给热门插件和举报       | 从插件作者 GitHub Release 下载 main.js、manifest.json、styles.css；计划加入构建来源证明 | 插件与应用同权限；能力披露（网络、文件、剪贴板）尚在计划中                        | 核心功能不走插件；目录里有 Official 标记，官方集成团队可申请                                    |
| VS Code Marketplace                         | 微软运营的中心化服务                                                                                     | package.json：publisher、engines.vscode、activationEvents、contributes                                                         | 发布即上架，自动做恶意软件、密钥扫描和动态检测；有黑名单，命中后自动卸载 | vsix 包；Marketplace 发布时签名，安装时校验                                             | 扩展与 VS Code 同权限；首次安装第三方发布者的扩展要确认信任发布者                 | 内置扩展随产品发布，大量功能本身就是扩展                                                        |
| Open VSX                                    | Eclipse 基金会运营的开源中心化服务，可自行部署                                                           | 与 VS Code 相同的 vsix 和 package.json                                                                                         | 需签署发布者协议；可选扫描：密钥、黑名单哈希、名称相似度                 | ovsx 上传；命名空间可申请认证为 verified owner                                          | 取决于宿主                                                                        | 无官方与社区之分，按命名空间归属                                                                |
| Home Assistant（核心 + HACS / Marketplace） | 核心 integrations 在 core 仓库；社区目录是 GitHub 仓库 hacs/default 里按类别列出的仓库名                 | manifest.json：domain、requirements、dependencies、iot_class 等，自定义集成必须有 version；hacs.json：homeassistant 最低版本等 | hacs/default 提 PR，自动检查加人工，文档称可能要等数月                   | 从各仓库的 GitHub Release 下载；没有签名                                                | 自定义集成是 Python 代码，与核心同进程运行                                        | 核心 integrations 随核心发布；2026 年 12 月起新 integrations 只进 Marketplace，进核心由官方挑选 |
| Figma                                       | 中心化 Community                                                                                         | manifest.json：id（Figma 分配）、api、editorType、permissions、networkAccess                                                   | 上架前人工审核；重大更新要重新审核                                       | 由 Figma 托管分发                                                                       | 插件代码在沙箱里运行，拿不到浏览器 API；网络只允许 allowedDomains，并展示在插件页 | 官方功能不走插件                                                                                |
| Raycast                                     | 单一 monorepo raycast/extensions，发布即提 PR                                                            | package.json：commands、tools、ai、preferences、platforms、access                                                              | PR 经 CI 和人工审核，合并后自动上架                                      | 由 Raycast 从 monorepo 构建并分发                                                       | 扩展用 React / Node 写，权限靠审核约束                                            | 官方与社区扩展在同一仓库                                                                        |
| 微信小程序插件                              | 微信平台的插件管理后台，按 AppID 查找                                                                    | plugin.json：publicComponents、pages、main；使用方在 app.json 写 provider 和 version                                           | 插件开发者需开通插件功能，限定主体类型和服务类目，提交审核后发布         | 由微信平台分发；网络请求带 HostSign 签名头                                              | 插件只能调用部分接口；插件代码对使用方不可见                                      | 平台托管，无官方插件概念                                                                        |
| Joplin                                      | GitHub 仓库 joplin/plugins，插件包 .jpl 直接存在仓库里                                                   | manifest.json：manifest_version、version、app_min_version、app_min_version_mobile、platforms                                   | 没有正式审核；“推荐”插件由官方团队或常贡献者开发                         | 从仓库下载 .jpl；可用 manifestOverrides.json 封禁指定版本                               | 插件是 JS；iOS 版为遵守 App Store 规则只允许安装推荐插件                          | 推荐插件带金色皇冠标记                                                                          |
| Logseq                                      | GitHub 仓库 logseq/marketplace，每个插件一个目录和 manifest.json                                         | title、repo、web、effect、supportsDB 等                                                                                        | 提 PR 审核；effect 为真（与宿主同源）时审核更严                          | 从插件仓库的 GitHub Release 下载 zip                                                    | 插件默认在沙箱 iframe 中运行                                                      | 无                                                                                              |
| Grafana                                     | 中心化插件目录                                                                                           | plugin.json                                                                                                                    | 按签名级别审核                                                           | Grafana 签名，未签名插件默认不加载                                                      | 签名级别：private、community、commercial；另有 core                               | core 插件内置                                                                                   |

依据各家官方文档或源码，截至 2026-12-16。

## 各家细节

### Obsidian

值得借鉴的是 versions.json：当最新版要求的宿主版本高于当前 App 时，回退到兼容的旧版本。Obsidian 也预告了插件能力披露和作者认证，说明权限声明正在成为趋势。来源：https://github.com/obsidianmd/obsidian-releases 和 https://obsidian.md/blog/future-of-plugins/

### VS Code 与 Open VSX

contributes 是“声明扩展点”的范本：宿主先读清单就能知道插件会往哪里加东西，不必先运行代码。来源：https://code.visualstudio.com/api/references/contribution-points 、https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security 、https://github.com/eclipse-openvsx/openvsx/wiki/Publishing-Extensions

### Home Assistant 与 HACS

对 Luminous 的启发：核心能力留在核心，社区能力进目录；目录用简单的仓库名列表加自动检查即可运转。来源：https://hacs.xyz/docs/marketplace/ 、https://hacs.xyz/docs/publish/include 、https://contributors.home-assistant.io/blog/2026/12/01/new-integrations-go-to-the-marketplace/ 、https://developers.home-assistant.io/docs/creating_integration_manifest/

### Figma

Figma 是“下载的是代码，但代码跑在受限环境里”的典型。如果以后 Luminous 要做客户端脚本插件，网络白名单加理由说明这一套最值得照搬。来源：https://www.figma.com/plugin-docs/manifest/ 、https://www.figma.com/plugin-docs/how-plugins-run/ 、https://help.figma.com/hc/en-us/articles/360039958914-Plugin-and-widget-review-guidelines

### Raycast

monorepo 的好处是审核和构建都集中，源码一定可见；代价是所有贡献都要经过你的仓库。Raycast 清单里的 tools 和 ai.skills 说明扩展已经开始承载 AI 工具和技能，和 Luminous 的连接器、技能方向一致。来源：https://developers.raycast.com/basics/publish-an-extension 、https://developers.raycast.com/information/manifest

### 微信小程序插件

这是移动端在平台合规前提下提供动态能力的代表：可下载的是平台审核过、由平台托管的包，而且使用方把插件版本写死在配置里，插件不会在背后悄悄升级。Luminous 可以借鉴“锁定版本、升级需确认”。来源：https://developers.weixin.qq.com/miniprogram/introduction/plugin.html 、https://developers.weixin.qq.com/miniprogram/dev/framework/plugin/using.html 、https://developers.weixin.qq.com/miniprogram/dev/framework/plugin/development.html

### 移动端与跨平台例子

应用商店规则：Apple 审核指南 2.5.2 禁止下载、安装或执行会引入或改变功能的代码；4.7 允许应用提供 HTML5 和 JavaScript 小程序、聊天机器人和插件，但要求开发者为这些软件负责，4.7.3 规定未经用户每次明确同意，不得把数据或隐私权限分享给其中任何一个，4.7.4 要求提供所提供软件的索引。Google Play 禁止下载 dex、JAR、.so 等可执行代码，但在虚拟机或解释器中运行的代码除外。来源：https://joplinapp.org/help/apps/plugins/ 、https://github.com/joplin/plugins 、https://github.com/logseq/marketplace 、https://docs.stac.dev/ 、https://docs.shorebird.dev/faq/ 、https://developer.apple.com/app-store/review/guidelines/ 、https://support.google.com/googleplay/android-developer/answer/9888379

### 补充：Grafana、JetBrains、MCP Registry、Agent Skills

MCP Registry 的模式值得直接借用：仓库只存元数据，实际内容放在别处；命名空间决定谁能发布。Luminous 已有的连接器目录可以直接映射到 server.json。来源：https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-sign/ 、https://plugins.jetbrains.com/docs/marketplace/jetbrains-marketplace-approval-guidelines.html 、https://plugins.jetbrains.com/docs/intellij/plugin-signing.html 、https://modelcontextprotocol.io/registry/about 、https://agentskills.io/specification

## 对 Luminous 的建议

### 仓库形态

**默认：Luminous 仓内目录就够。** 官方 `luminous.*` 插件与 App 同仓、同 PR、同 CI，不必再维护一个「插件外仓」。Obsidian/HACS 那套外置 GitHub 索引是给**大量第三方作者**用的；一个人维护官方集时，外仓只增加同步和镜像成本。

推荐结构（均在 Luminous 仓内，路径可微调）：

```text
plugins/
  index.json              # 总索引 + blocked
  luminous.sleep-review/
    plugin.json           # 清单
    …                     # 声明式资源（A2UI、SKILL、schemas…）
  luminous.…/
```

- **随客户端发行**：内置 / 官方插件打进 App 或随版本资产下发；启用禁用走同一套清单注册。
- **Lucent 目录服务**：存用户安装/启用状态、按客户端版本过滤可见项；需要时从发行物或同内容源提供目录 API。自托管可换自己的目录源，仍不必先有外仓。
- **以后若开放社区**：再单独建外仓或 Marketplace 也不迟；本计划不把它当前置。

索引里仍建议带版本、`minAppVersion`、`pluginApi`、sha256（若有独立包）、blocked；安装时展示 permissions。签名：官方随 App 公钥校验即可，社区外仓阶段再加强。

仓内 `index.json` 形状示例：

```
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-16T00:00:00Z",
  "plugins": [
    {
      "id": "luminous.sleep-review",
      "name": { "zh-CN": "睡眠回顾" },
      "publisher": "luminous",
      "tier": "official",
      "kind": "declarative",
      "latest": "1.2.0",
      "versions": [
        {
          "version": "1.2.0",
          "minAppVersion": "1.8.0",
          "pluginApi": "^1",
          "path": "plugins/luminous.sleep-review/",
          "sha256": "…",
          "signature": "…"
        }
      ]
    }
  ],
  "blocked": [
    { "id": "example.bad", "versions": ">=1.2.3", "reason": "…" }
  ]
}
```

复制

### 插件清单字段草案

结合现有的 ComponentDescriptor（id 为 domain.view，supportedSizes，配置的 decode 和 encode）、SurfaceDefinition 的 owned、连接器字段（slug、url、authMode、toolAllowList、requireConfirm）和技能字段（SKILL.md 的 name、description、allowed-tools）。

```
{
  "schemaVersion": 1,
  "id": "luminous.sleep-review",            // 发布者命名空间.插件名；官方用 luminous.*
  "version": "1.2.0",
  "name": { "zh-CN": "睡眠回顾", "en-US": "Sleep review" },
  "description": { "zh-CN": "……", "en-US": "…" },
  "publisher": { "id": "luminous", "tier": "official" },
                                              // tier: official | community | private
  "kind": "declarative",                      // builtin | declarative | server
  "host": {
    "pluginApi": "^1",                        // 插件 API 版本（VS Code engines 的思路）
    "minAppVersion": "1.8.0",                 // 最低 App 版本（Obsidian minAppVersion）
    "platforms": ["android", "ios", "ohos"]
  },
  "distribution": {
    "removable": true,
    "safetyCritical": false,                  // true 时强制安装、不可禁用
    "defaultEnabled": false
  },
  "permissions": [                            // 安装时逐项展示并请用户确认
    { "scope": "health.read", "resources": ["sleep"], "reason": "绘制睡眠趋势" }
  ],
  "network": { "allowedDomains": [] },        // Figma networkAccess 的思路
  "contributes": {                            // VS Code contributes 的思路
    "components": [
      {
        "id": "sleep.weekly_trend",           // 沿用 domain.view 规则
        "surfaces": ["review"],               // 对应 SurfaceDefinition.owned
        "sizes": ["regular", "wide"],         // 对应 supportedSizes
        "render": { "engine": "a2ui", "entry": "ui/weekly_trend.json" },
        "configSchema": "schemas/weekly_trend.json",
        "data": [{ "source": "health.sleep", "range": "7d" }]
      }
    ],
    "layoutTemplates": [],
    "skills": [],                             // Agent Skills 包：SKILL.md + references/
    "connectors": [],                         // MCP 连接器预设，字段对齐现有连接器
    "tools": [],                              // kind=server 时：Lucent 端 MCP / 工具
    "rules": [],                              // 主动跟进 / 建议规则包
    "settings": []
  },
  "dependencies": { "plugins": [] }
}
```

复制

| 扩展点          | 类型           | 对应现有实现                                                                      | 适合的插件类别 |
| --------------- | -------------- | --------------------------------------------------------------------------------- | -------------: |
| components      | 界面组件       | ComponentRegistry 中按 domain.view 注册的组件；声明式插件用 A2UI / genui 描述渲染 |   内置、声明式 |
| layoutTemplates | 布局模板       | SurfaceLayout，按 surface 保存                                                    |         声明式 |
| skills          | 助手技能       | 设置页中的技能，SKILL.md 加 references/                                           |         声明式 |
| connectors      | MCP 连接器预设 | 连接器目录 ConnectorCatalogItem，安装后仍需用户授权和填写凭据                     |         声明式 |
| tools           | 服务端工具     | Lucent 端 MCP 服务器或工具                                                        |         服务端 |
| rules           | 规则包         | 主动跟进和建议的规则                                                              | 声明式、服务端 |
| settings        | 设置项         | 设置页中的配置                                                                    |           全部 |
| models / assets | 数据和模型     | OCR 模型按固定 Release 下载并校验 SHA-256                                         |           内置 |

### 审核和签名的最小可行方案

1. 1

   只接受官方插件起步

   第一阶段目录里只有 luminous.* 命名空间，不开放第三方提交，省去社区审核。

2. 2

   PR 自动检查

   校验清单 JSON Schema、id 唯一、扩展点引用的组件和数据源存在、声明式界面只用白名单内的组件、网络域名在白名单内、包内没有可执行文件。

3. 3

   合并后自动发布

   CI 打包 .lpk，计算 SHA-256，用离线保存的签名私钥签名，更新索引，再由 Lucent 同步。

4. 4

   客户端校验

   下载后先校验签名和哈希，再校验 host.pluginApi 和 minAppVersion；不兼容时像 Obsidian 一样回退到兼容的旧版本。

5. 5

   下架与封禁

   索引中的 blocked 列表让客户端停用指定版本，并提示用户。

6. 6

   以后开放社区

   要求提 PR、源码可见、逐项声明权限；自动扫描加人工审核，参考 Obsidian 的自动审核加安全记分卡。

### 官方插件和不可卸载的安全插件

- publisher.tier 区分 official、community、private，参考 Grafana 的签名级别和 Obsidian 的 Official 标记。
- distribution.removable / safetyCritical 仅作清单元数据（目录展示用）；**服务端与宿主不得据此拒绝启用或禁用**（2026-12-17 执行改判）。
- 内置插件随 App 发布，在目录中标记为“内置”；启用/禁用走同一安装状态通路。
- “一切皆插件”指官方功能也通过同一套清单和注册接口接入。
- 插件读取健康数据在安装时展示 permissions 并请用户确认；不另造不可撤销授权通道。

### 落地顺序（依赖序）

1. 定清单 Schema / `pluginApi`；在 Luminous 建 `plugins/` 目录与 `index.json`。
2. 把一两个现有功能改成仓内官方插件（如 Review 组件、OCR），同一注册通路验证启用/禁用。
3. Lucent：用户安装/启用状态 API；目录按 App 版本过滤（内容来自仓内官方集，不镜像外仓）。
4. 声明式贡献：布局模板、技能、连接器预设、规则包；安装时展示 permissions。
5. 服务端 `contributes.tools`：逻辑在 Lucent，客户端只渲染声明式面。
6. **以后可选**：社区外仓 / Marketplace、客户端沙箱——不作为本计划前置。

注意

代码改动按约定走云端代理 PR 到 develop；调研已纳入本计划；实施时再改代码。

## 参考来源

Obsidian releases 仓库说明

The future of Obsidian plugins

VS Code contribution points

VS Code extension runtime security

Open VSX publishing

Home Assistant integration manifest

HACS and the Marketplace

New integrations now go to the Home Assistant Marketplace

Figma plugin manifest

Figma plugin review guidelines

Raycast publish an extension

微信小程序：使用插件

Joplin plugins

Logseq marketplace

Shorebird FAQ

Stac

Grafana plugin signatures

JetBrains Marketplace approval guidelines

MCP Registry

Agent Skills specification

Apple App Review Guidelines

Google Play Device and Network Abuse
