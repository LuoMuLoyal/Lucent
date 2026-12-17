---
title: Lucent Runner（本机执行宿主）
---

# Lucent Runner（本机执行宿主）

> 状态：**待实施**。2026-12-17 起草（含对标调研全文与执行裁决）。
> **其它文档不要链到本路径**；做完即删（AGENTS.md）。本文件自洽，不依赖仓外草稿。
>
> **执行裁决**
>
> 1. 执行端统一叫 **runner** / `lucent-runner`（CI self-hosted runner），不再叫 lucent agent。
> 2. 连上即完整能力：fs + shell + 本机 MCP + 确认 + tickets/对话共用；不交付「只有心跳/只能聊天」半成品。
> 3. 按普通 agent 应用配置权限档位；**不因健康/医疗写死架构默认收紧**。
> 4. **工具面禁止从零自研**：优先 vendor/照抄 OpenClaw node host、Orca/openbot 配对与中继、DSH/Kimi/MCP SDK；Lucent 只做网关与接线胶水。
> 5. 与同目录 `2026-12-17-plugin-registry.md` 正交（插件管扩展分发；runner 管本机执行）。
> 6. **工作区 bootstrap 默认照抄 OpenClaw 全家桶**（`AGENTS.md` / `SOUL.md` / `IDENTITY.md` / `USER.md` / `BOOTSTRAP.md` / `MEMORY.md` / `memory/` 等，MIT 归因）；用户可选 `openclaw` | `minimal` | `none`。不因「Lucent 已有 Mem0」废弃本机人设/资料文件。
> 7. **记忆可插拔**（与昨天能力槽同口径）：`none` | `local`（本机 Markdown）| `mem0` | `both`。本机工作区是可编辑资料柜（图片、报告、原件）；Mem0 是语义检索，二者职责不同，默认 `both`。
> 8. **「查看 bot 电脑」**：Luminous 经 runner fs 能力浏览/预览/下载工作区；与记忆后端选择正交。

---

# Orca、OpenBot 等开源 bot 如何在用户机器上运行：对照 Luminous 的 lucent-runner 设想

调研 7 个可自托管、在用户电脑或服务器上运行的个人 AI bot 项目，比较它们的连接、配对、执行隔离和记忆方式，并给出 lucent-runner 的架构建议和落地顺序。

本页内容

[结论](#s1)[orca 和 openbot 指哪些项目](#s2)[对比总表](#s3)[各项目细节](#s4)[Lucent 现状（只读核对）](#s5)[给 Lucent / Luminous 的建议](#s6)[推理循环放在哪里](#s7)[未核实与来源](#s8)

## 结论

这些项目的共同做法和 lucent-runner 的设想一致：用户机器上的程序主动向外连，不要求用户开端口；配对用一次性码或链接，之后换成每台设备独立、可吊销的令牌。差别在于默认权限：多数项目默认完全放开执行；本计划按普通 agent 应用对待，提供可配置档位，不因健康产品写死架构默认收紧。

- 值得直接借鉴的是 OpenClaw 的 node：Gateway 跑模型和路由，node host 在另一台机器上执行命令，连接由 node 主动发起。这正是“Lucent 推理 + 用户机器执行”的结构。
- Orca 和 OpenBot（openbot-hub）都提供了云端中继：电脑主动出站连中继，手机经中继找到电脑，电脑离线时中继暂存请求。Lucent 本身就可以充当这个中继。
- 权限上要反着学：Orca 新 bot 默认 Full access，OpenBot（openbot-hub）明确写着 danger-full-access 且不逐次确认，goose 默认完全自主。权限档位由用户或部署选定（可含 full / ask / restricted），不因健康场景写死默认只读。
- 安全事件集中在三类：审批被绕过或沿用过期上下文（OpenClaw、goose），第三方技能/插件供应链（ClawHub 恶意技能），以及从工作目录加载配置导致执行代码（goose）。
- 推理循环建议放在 Lucent：模型密钥、健康数据、确认卡片和 tickets 都在服务端；本机 runner 只做执行和策略兜底。等以后有“完全离线本地模型”需求再考虑本机循环。

## orca 和 openbot 指哪些项目

你没有点名具体仓库，我按“自称 Grok Bot 的开源替代、可自托管、在用户机器上运行”来判断。两个名字都有多个同名项目。

| 仓库                                                 | star       | 描述                                                                                                   | 判断                                                            |
| ---------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| stablyai/orca                                        | 约 18.8 万 | “Bots inside your agent IDE”：用自己的 Claude Code、Codex 订阅跑一队 bot，有桌面端、手机端和远程运行时 | 选中。star 最多，描述直接提到 Grok，且有“远程运行时 + 手机配对” |
| 其他 Orca                                            | —          | OrcaSlicer（3D 打印切片）、Orca 编程语言等                                                             | 与 bot 无关，排除                                               |
| openbot-hub/openbot                                  | 约 1.7 万  | “Run a team of AI agents on your computer”，本地优先桌面工作区，另有自托管无界面服务器                 | 选中。描述是本机运行的 bot 团队，有自托管服务器安装脚本         |
| CopilotKit/OpenBot                                   | 约 1.6 万  | “The open, self-hostable alternative to closed AI bots”，企业向，Docker/Kubernetes，有电脑容器         | 选中。star 与前者接近，定位是自托管 bot 平台                    |
| jccrump/openbot                                      | 6          | “Open-source Grok Bot-style agents that each own a computer — microVM or your Mac”                     | 概念最贴合，但太小，只在候选中列出                              |
| Leka74/openbot、aaravarr/openbot、ashhart/OpenBot 等 | 1 到 12    | 自称 Grok Bot 替代或复刻                                                                               | 规模小，未深入                                                  |
| ob-f/OpenBot                                         | 约 3900    | 用手机做低成本机器人的大脑                                                                             | 是机器人项目，无关                                              |

star 数为 2026-12-16 通过 GitHub 搜索接口读取的约数。

另外 GitHub 上还有 OpenMausBot、Rakazo、suparagent、AnyModelBot 等自称 Grok Bot 替代的项目，star 从几千到三万多。本次没有逐个阅读，只作为同类参考列出。

## 对比总表

### 安装、进程与连接

| 项目                      | 安装形态                                                               | 进程结构                                                                 | 连接方式                                                                                                         | 配对与认证                                                              |
| ------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Orca（stablyai/orca）     | 桌面应用；Linux 无界面服务器单独打包（orcad + Node，约 60 MB）         | 桌面运行时；无界面用 orca serve / orcad                                  | 远程：Tailscale/局域网入站（默认端口 6768）；手机可走 Orca Relay 出站 WSS；Slack/GitHub 经 Orca Cloud 出站取请求 | 每个配对客户端一个可吊销令牌；手机配对码界面生成后 10 分钟过期          |
| OpenBot（openbot-hub）    | 桌面应用（dmg/exe/AppImage）；Linux 服务器用安装脚本 + systemd；Docker | Electron 主进程 + 各 provider CLI 子进程；云端 Signal 中继 + 账号 Worker | 主机主动外连 Signal（WSS），客户端经 WebRTC 直连或端到端加密中继；Slack/Discord/Telegram 经 Signal               | 账号邮箱一次性验证码；一次性 claim（15 分钟，只用一次）把服务器绑到账号 |
| OpenBot（CopilotKit）     | 桌面应用（内含 Docker 后端）；Helm/Kubernetes；Docker Compose          | server（Hono API）、agent-computer、supervisor、PostgreSQL、对象存储     | 前端（Web/桌面/手机/Slack/Teams）连后端 API；远程访问方式未核实                                                  | 团队版企业登录；个人版本机无登录                                        |
| OpenClaw                  | npm 全局包或安装脚本；Docker；桌面/手机 App                            | 一个 Gateway 守护进程；其他机器上的 node host（openclaw node run）       | 节点和客户端主动连 Gateway 的 WebSocket（局域网/Tailscale/SSH 隧道）；20+ 聊天渠道                               | 设备配对 + 节点能力审批两层；一次性配对链接（10 分钟）                  |
| Hermes Agent              | 安装脚本（Python）；Docker；桌面端                                     | CLI/TUI + 一个消息网关后台进程；hermes serve 远程后端                    | 网关主动连各聊天平台；桌面端可连自建 hermes serve                                                                | 聊天用户白名单 + DM 配对码                                              |
| OpenHands（Agent Canvas） | npm（@openhands/agent-canvas）；Docker 沙箱；桌面端                    | 前端 + 入口代理 + Agent Server + 自动化后端                              | 浏览器访问入站 HTTP，公网模式要求 API key；可挂多个远程后端                                                      | LOCAL_BACKEND_API_KEY                                                   |
| goose                     | Rust 单个二进制 CLI；桌面应用                                          | 桌面端后台启动 goose serve（ACP）                                        | 远程 goose serve 是入站（TLS + 共享密钥）；Telegram 网关；手机隧道已移除                                         | 共享密钥 GOOSE_SERVER__SECRET_KEY                                       |

### 执行、文件与多设备

| 项目                      | 执行与沙箱                                                                             | 文件与记忆                                                                | 连接器                                                     | 多设备与离线                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| Orca                      | 默认 Full access，可选 Ask for approval 等模式；worker 在独立 git worktree             | 每个 bot 一个文件夹，SOUL.md / MEMORY.md 纯 Markdown                      | 连接器（Slack/GitHub/Linear/Google）、MCP、技能、插件      | 客户端笔记本休眠不影响服务器上的会话；Orca Cloud 替离线电脑保留请求最多一天 |
| OpenBot（openbot-hub）    | 默认 danger-full-access、不逐次确认（首次启动征得同意）；例程脚本在 macOS 沙箱中运行   | 每个 agent 独立工作区，数据在 ~/OpenBot                                   | MCP 服务端（带作用域 API key）、技能、插件市场             | 托管服务器空闲 15 分钟休眠，按需唤醒；休眠主机的消息加密暂存最多 10 分钟    |
| OpenBot（CopilotKit）     | 每人一个电脑容器，隔离 Bot 单独容器；服务端 Cedar 策略网关 + 出网过滤代理              | 电脑内 /workspace；产物存对象存储（带版本）；记忆在 Intelligence 或自有表 | MCP（按 URL 添加）、Composio、Arcade、Google Drive、Notion | Windows 电脑休眠与唤醒有文档；多实例靠 PostgreSQL LISTEN/NOTIFY             |
| OpenClaw                  | 节点本地 exec 审批 + 允许清单；沙箱（Docker/Podman/SSH 等）默认关闭；工作区不是硬沙箱  | ~/.openclaw/workspace，USER.md / MEMORY.md 等 Markdown，带来源标记        | 插件、技能（ClawHub）、节点托管的 MCP 服务器和技能         | 节点命令面需审批；节点离线时不回退到本地文件                                |
| Hermes Agent              | 危险命令审批（smart/manual/off）；无人值守默认拒绝；终端后端 local/docker/ssh/modal 等 | ~/.hermes/memories/ 下 MEMORY.md、USER.md，有字符上限                     | MCP、技能、插件目录                                        | 网关常驻；多设备细节未核实                                                  |
| OpenHands（Agent Canvas） | 无沙箱模式直接在宿主机执行（官方警告）；可选 Docker 沙箱                               | 项目挂载到 /projects；Docker 卷存设置和会话                               | ACP 接入多种编码 agent；自动化接 Slack/GitHub              | 面向编码 agent，多设备细节未核实                                            |
| goose                     | 权限模式：完全自主（默认）/ 手动审批 / 智能审批                                        | 会话存储在本机（细节未核实）                                              | MCP 扩展（extensions）、recipes                            | —                                                                           |

模型配置：七个项目都支持用户自带模型或订阅。Orca、OpenBot（openbot-hub）、OpenHands 直接驱动用户自己的 Claude Code、Codex 等 CLI；Hermes、goose、CopilotKit OpenBot 支持 OpenAI 兼容端点和多家供应商。

## 各项目细节

### Orca（stablyai/orca）

- 远程服务器：一台机器跑 Orca 运行时，另一台只做界面。推荐两台都装 Tailscale，在服务端生成“访问链接”给客户端粘贴；文档明确说链接等同密码。无界面主机用 orca serve，默认拒绝公网地址，需 --allow-public 才放开。来源：docs/site/content/docs/remote-servers.mdx。
- 配对：每个客户端一个独立令牌，可在服务端吊销，吊销后立即断开。手机配对优先走 Orca Relay，Relay 只需要出站 443 的 WSS，不需要入站端口。来源：同上及 docs/site/content/docs/mobile.mdx。
- 手机协议有版本号，任一侧太旧会提示更新；手机可以读工作区文件、向终端输入，文档提醒“配对不是只读沙箱”。
- bot 的请求经 Orca Cloud 转发，电脑主动出站取请求，电脑休眠时请求最多保留一天。来源：docs/site/content/docs/bots/security.mdx。
- 权限：默认 Full access；文档区分“Orca 强制执行的限制”和“只是告诉 bot 的规则”，例如把外部邮件、文件当作信息而非指令属于后者。
- 安全公告：GitHub 安全公告页当前没有已发布条目。

### OpenBot（openbot-hub/openbot）

- 本地优先桌面应用，每个 agent 有自己的会话、对话和本地工作区，数据在 ~/OpenBot。来源：README.md、docs/glossary.md。
- 自托管服务器：Linux 无界面版本，用 curl 安装脚本加 systemd；也可以从桌面应用生成一条带一次性 claim 的安装命令。claim 经标准输入传递，避免进入 sudo 日志和 ps 参数。来源：docs/self-hosted-server.md。
- 远程连接：主机和客户端都连 Signal 的 WSS 信令，再用 WebRTC 直连；失败时走端到端加密的 team relay。账号服务不在数据路径上。来源：remote/README.md。
- 离线：休眠的托管服务器收到 Slack/Discord/Telegram 事件时，Signal 把事件用主机公钥封装后在内存里保留最多 10 分钟。
- 权限：README 警告 agent 以 danger-full-access、approvalPolicy: never 运行，首次启动征得同意后不再逐次确认；SECURITY.md 称这是有意的产品决定，不是安全边界。
- 安全公告：GHSA-g57q-7392-9r58（打开来自已加入服务器的文件时，把主机指定的文件交给 shell.openPath，未检查类型，High）；GHSA-x95w-7q8q-gwx5（被拒绝访问某 agent 的成员仍能读其已登录的浏览器标签，High）；GHSA-c847-58g6-52cm（MCP 代理的 bearer 凭据出现在进程命令行参数中，Low）。

### OpenBot（CopilotKit/OpenBot）

- 面向企业的自托管工作区：前端有桌面、Web、iOS、Android、Slack、Teams；后端包括 API server、agent-computer（Chromium + /workspace + 文件工具）、supervisor（创建和停止每个 Bot 的电脑容器）、PostgreSQL。来源：docs/architecture.md。
- 隔离：电脑容器拿不到部署级令牌，只拿按归属派生的令牌；数据库放在单独的 data 网络，因为“Bot 有 shell，shell 能访问容器能访问的一切”。supervisor 持有 Docker socket，只绑定 127.0.0.1。
- 策略：电脑本身不决定策略，服务端网关是动作边界，用 Cedar 规则按工具、命令、文件路径、MCP 工具、发起者类型判断；无人值守的例程可以单独禁止执行命令。策略引擎默认拒绝（fail closed）。
- 审批卡片有四种回答：允许一次、本会话允许、对该 Bot 始终允许、拒绝；删除、对外发送、分享等动作在所有版本中都要先问。来源：docs/approvals.md。
- 出网：每台电脑经过滤代理执行网络策略，可选 allowlist_only 或 deny_all。

### OpenClaw

- Gateway 是唯一的主进程，拥有会话、凭据和渠道；node 是外设，以 role: node 连接 Gateway 的 WebSocket，通过 node.invoke 暴露命令。来源：docs/nodes/index.md、docs/gateway/remote.md。
- 远程 node host：Gateway 跑模型，把 exec 转给另一台机器上的 node host 执行；审批在 node 本机保存。来源：docs/nodes/node-host.md。
- 配对分两层：设备配对决定能否连接，节点能力审批决定能暴露哪些命令。节点扩大声明的命令面后要重新审批。一次性配对链接 10 分钟过期。来源：docs/gateway/pairing.md、docs/nodes/node-host.md。
- 节点可用 --commands 限定自己声明的命令；审批绑定到准备好的执行计划，批准后转发的是存下的计划，而不是之后被改过的命令。
- 节点托管 MCP：node host 在本机启动或连接 MCP 服务器，把工具描述发布给 Gateway，调用经 mcp.tools.call.v1 转发。来源：docs/nodes/mcp-and-skills.md。
- 文件传输插件分别控制列目录、读取、写入，并有路径允许清单，默认不跟随符号链接。来源：docs/nodes/file-transfers.md。
- 工作区默认 ~/.openclaw/workspace，文档说明它“是默认工作目录，不是硬沙箱”，绝对路径仍能访问别处，除非启用沙箱。记忆是 Markdown 文件，并记录来源，不可信来源的记忆不会自动进入上下文。来源：docs/concepts/agent-workspace.md、docs/concepts/memory.md。
- 安全事件：GitHub 公告包括“Exec approvals could outlive their reviewed working directory”（High）、“File-transfer approvals could widen durable authority”、“OpenClaw delegation could skip approval for restricted agents”（High）。供应链方面，Koi Security 2026 年 2 月审计 ClawHub 时发现 341 个恶意技能，其中 335 个属于 ClawHavoc 活动（第三方报道，未读原始报告）。

### Hermes Agent（NousResearch）

- 一个网关进程连接 Telegram、Discord、Slack、飞书、企业微信等二十多个平台，并运行 cron。来源：官方文档 Messaging Gateway。
- 终端后端可选 local、docker、ssh、modal、daytona 等，即执行位置可切换。来源：官方文档 Tools & Toolsets。
- 记忆是 MEMORY.md（上限 2200 字符）和 USER.md（上限 1375 字符），会话开始时作为固定快照注入。来源：官方文档 Persistent Memory。
- 安全：危险命令审批有 smart/manual/off 三种模式；cron、单次查询、无人值守会话遇到危险命令默认拒绝；文件写入有拒绝清单和可选写入沙箱。来源：官方文档 Security。
- 安全公告：GHSA-8hwc-9vw4-p6q9（消息网关中任何被允许的聊天用户都能通过 /goal gate add 执行主机 shell 命令，High）；GHSA-rfch-f32v-386j（插件启用开关被绕过，Moderate）。

### OpenHands（现为 Agent Canvas）

- 当前仓库 README 自称 Agent Canvas：自托管的编码 agent 控制台，可连接本地、远程和云端多个后端。
- 无沙箱模式直接在宿主机运行 agent-server，官方警告 agent 拥有完整文件系统权限；Docker 沙箱模式把项目挂载到 /projects。
- 公网部署用 --public，所有 /api 请求必须带 LOCAL_BACKEND_API_KEY。来源：docs/SELF_HOSTING.md。
- 安全公告：GHSA-7h8w-hj9j-8rjw（Git diff 处理中的命令注入，High，2026-03-23）。

### goose（aaif-goose/goose）

- Rust 编写，提供 CLI 和桌面应用，也可用 goose acp 作为子进程嵌入其他应用。
- 远程 goose serve 需要绑定地址、TLS 和共享密钥，属于入站模式；之前的手机安全隧道已移除。来源：documentation/docs/guides/remote-goose-server.md。
- 权限模式默认“完全自主”。
- 安全公告：GHSA-48cx-gcc2-3hmh（桌面端从当前目录加载 .env，克隆的仓库可在启动时执行代码，High）；GHSA-5pvv-4hwj-j3mj（导入会话中伪造的工具审批在打开时执行命令，High）；GHSA-422j-768j-jmgx（recipe 参数模板注入）。

### Open Interpreter

当前 OpenInterpreter/open-interpreter 已是 OpenAI Codex 的 Rust 分支，定位是面向低成本模型的编码 agent，带 Codex 的沙箱目录。它不是常驻、多端的个人 bot，所以只列为参考，没有放进对比表。

## Lucent 现状（只读核对）

核对对象：Lucent origin/develop a42c840d。

- WORKER_MODE 只有 full / api / worker，区分的是进程是否消费队列（apps/monolith/src/common/queue/worker-role.ts）。
- apps/cli 在 develop、main 及各远端分支中都不存在，Go CLI 仍停留在 plans/2026-12-13-self-hosting.md 的规划（建议放 apps/cli，用 cobra）。
- monolith 依赖里没有 ws 或 socket.io，目前只有 SSE（common/api/sse）。runner 网关需要新增 WebSocket 支持。
- connectors 模块已支持用户安装的远端 MCP 服务器，带 toolAllowList、toolDenyList、requireConfirm；明确不做 stdio，理由是“云端多租户进程不能替用户起本地 MCP 子进程”。README 还写着 requireConfirm 的“确认通道还没有”。
- assistant 已有写入提案和 POST conversations/:id/confirm，可作为确认卡片的基础。
- models 模块支持用户自配模型，凭据加密存储；是否探测工具调用能力未核实。
- Redis 已用于日志级别等广播订阅，可作为多实例间转发 runner 调用的基础，但尚未针对 runner 网关验证。

## 给 Lucent / Luminous 的建议

### 值得借鉴

- OpenClaw node 的分层：连接认证和能力授权分开。lucent-runner 配对成功后，还要由用户确认它声明的能力（文件读写、执行命令、转发哪些本机 MCP）。能力扩大时重新确认。
- OpenClaw 的节点本地审批：即使 Lucent 已批准，本机 runner 仍按本地策略再检查一次，防止服务端被攻破或策略不同步。
- 审批绑定执行计划：批准的是规范化后的命令、参数、工作目录和目标设备，执行前再次校验，避免批准后被替换（OpenClaw 的审批超出原工作目录、goose 的伪造审批都是此类问题）。
- 一次性配对材料：短有效期、只用一次，通过标准输入或二维码传递，不放命令行参数（参考 OpenBot 的 claim 和 OpenClaw 的配对链接）。
- 协议版本协商：握手时交换协议版本和能力列表，版本过旧时明确提示升级（参考 Orca 手机协议）。
- CopilotKit OpenBot 的发起者标记：审计记录区分“用户在场”和“例程触发”，无人值守的 tickets 任务默认不能执行命令和对外发送。
- 确认卡片的粒度：允许一次 / 本会话允许 / 始终允许 / 拒绝，始终允许限定到具体工具和路径范围。
- 离线暂存：设备离线时把需要它的任务排队并设过期时间，上线后由用户决定是否继续（参考 Orca Cloud 保留一天、OpenBot 保留十分钟）。

### 要避开的坑

- 默认权限档位可配置；不要把「永不确认的 full access」误当成安全边界，也不要因健康产品写死默认只读。
- 把工作目录当成沙箱。OpenClaw 明确说明工作区只是默认目录；路径检查要解析符号链接和 ..，并拒绝工作目录外的绝对路径。
- 从当前工作目录加载配置或 .env（goose 的问题）。lucent-runner 只从固定的配置目录读取。
- 凭据出现在进程参数或日志中（OpenBot 的 MCP 代理公告）。
- 第三方技能或插件直接获得执行权限（ClawHub 恶意技能）。本机 MCP 转发要逐个服务器、逐个工具放行。
- 把 runner 做成 monolith 的第四种 WORKER_MODE：那会要求用户机器持有数据库和 Redis 凭据。

### 推荐架构

```
Luminous（手机：聊天 + 确认卡片 + 设备状态）
        │ HTTPS / SSE
        ▼
Lucent api / full ── runner 网关模块
  · 配对、设备令牌、在线状态
  · 任务下发、结果回收、审计
  · 策略：权限级别、路径范围、确认要求
  · 多实例：Redis 记录设备连在哪个实例，并用发布订阅转发调用
        ▲
        │ 出站 WSS（设备令牌，心跳，断线重连）
        │  （连接由 runner 发起）
lucent-runner（宿主进程，用户电脑或服务器；工具面优先照抄成熟 harness，禁止从零自研）
  · 本地策略兜底：工作目录 ~/Luminous，路径校验
  · 文件工具：list / read / write
  · 命令执行：默认关闭，可选本机容器
  · 本机 stdio MCP 转发（逐个放行）
  · 本地审计日志
```

复制

- runner 以 MCP 工具形式暴露能力，Lucent 侧把它当作一种“经设备转发的连接器”，复用 connectors 的允许清单、拒绝清单和 requireConfirm，但传输改为经 runner 网关的长连接。这样也补上了 connectors 目前不做 stdio 的空缺。
- 设备令牌只代表设备身份，不能调用用户 API；用户令牌也不下发到设备。
- 结构化健康数据仍以 Lucent 数据库为准；本机工作目录保存原始文件、附件和工作副本，Lucent 保存索引和摘要，设备离线时健康档案仍可读。
- 界面上叫“设备”或“本机连接”，CLI 和代码里叫 lucent-runner / runner。

### 落地顺序（依赖序；验收须完整，不作半成品交付）

1. 选定主抄本并 vendor/裁剪（优先 OpenClaw node host 的 fs/shell/MCP；许可不清则对照移植，禁止空白纸自研）。
2. Lucent runner 网关：WebSocket、配对码、设备令牌、在线状态、多实例转发。
3. **工作区 seed**：默认 OpenClaw 兼容包写入可配置工作目录（默认 `~/Luminous`）；`lucent-runner init` / 首次 pair 调用；已有文件不覆盖。记忆模式写入 runner 配置。
4. 把抄来的文件系统、shell、本机 MCP 接到 runner；与确认通道同一协议面一次做齐；暴露浏览/下载给 Luminous「bot 电脑」。
5. assistant 按 `memoryMode` 装配：注入本机 bootstrap（local/both）与/或 Mem0（mem0/both）；tickets 共用 runner 工具源；补齐 connectors requireConfirm。
6. Luminous：配对 UI、在线状态、确认卡片、本机文件浏览器、记忆/工作区包偏好。
7. NOTICE / 迁移日志：登记第三方来源与裁剪说明。

## 推理循环放在哪里

调研的项目大多把循环放在“拥有电脑”的那一侧：OpenClaw 的 Gateway、Orca 的服务器、OpenBot 主机都在本机跑模型循环。Luminous 的情况不同：入口是手机，健康数据和记忆索引在 Lucent，模型由用户在 Lucent 配置。

#### 循环放在 Lucent

- 沿用现有 assistant、tickets、记忆、确认卡片和审计，不用在 Go 里重写一套 agent 循环。
- 模型密钥留在 Lucent 的加密存储中，不下发到用户机器。
- 设备离线时，助手仍能回答不依赖本机文件的问题。
- 策略和确认在服务端统一执行，多设备时容易管理。

#### 循环放在本机 runner

- 每次工具调用都要往返 Lucent，延迟更高；大文件需要经 Lucent 中转。
- 本机文件内容会经过 Lucent，隐私上不如完全本地处理。
- Lucent 不可用时，本机能力也无法使用。

建议：第一版把循环放在 Lucent，本机 runner 只执行并做本地策略兜底。若以后要支持完全本地的模型和“数据不出本机”，可以在 runner 内嵌一个可选的本地循环，但要复用同一套本地策略。

## 未核实与来源

- orca 和 openbot 的对应关系是按 star 和描述推断的，用户没有确认。
- CopilotKit OpenBot 的远程访问方式、goose 的会话存储位置、Hermes 和 OpenHands 的多设备处理未核实。
- ClawHavoc 的数字来自第三方报道，没有读 Koi Security 原始报告。
- Lucent models 模块是否探测工具调用能力、Redis 发布订阅能否直接用于 runner 网关转发，未核实。
- 本次只读，没有修改代码、开 PR 或 push。

stablyai/orca

GitHub

openbot-hub/openbot

GitHub

CopilotKit/OpenBot

GitHub

openclaw/openclaw

GitHub

NousResearch/hermes-agent

GitHub

Hermes Agent 文档

Nous Research

OpenHands/OpenHands（Agent Canvas）

GitHub

aaif-goose/goose

GitHub

Grok Bot computers 文档

xAI

源码版本：orca 73e05659，openbot-hub 55e99f8，CopilotKit OpenBot 83b68a6，OpenClaw c0d2a40df，Hermes 4ff69a6e，OpenHands a8e24d4，goose aef2817（均为 2026-12-16 的默认分支浅克隆）。
