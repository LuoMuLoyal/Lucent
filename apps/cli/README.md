---
type: module-design
title: Lucent CLI
description: 终端用户自托管安装器与终端客户端（Rust / ratatui）的源码与工具链入口。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-id: app-cli
x-lucent-parent: /explanation/architecture.md
---

# apps/cli

单个静态 Rust 二进制 `lucent`。既承担自托管安装器（`init` / `init --web` / `doctor`），
也承担终端客户端（`login` / `agent` / `record` / `search` / `graph` / `today` / `review` /
`setting` / `runner`）。完整设计见 `plans/2026-12-13-self-hosting.md` 第五节。

- 包名 `lucent-cli`，二进制名 `lucent`。
- 纳入仓库根 Cargo 工作区（`lucent-rust`），由 Turborepo 的
  `futureFlags.experimentalCargoWorkspaces` 发现与调度；不单独建 Cargo 工作区。
- `core/`（`cli-core`）放不依赖 Codewhale 的纯逻辑（capabilities 目录解析、`init` 的
  `.env` 规划/密钥生成）；命令入口在 `src/lucent/`。`lucent --help` / `-h` / `help` 与
  `--version` / `-V` / `version` 输出 Lucent 命令面（`src/lucent/help.rs`）；
  `init` / `--init` 等已实现子命令由 `lucent` 拦截，其余子命令继续转发给 vendored Codewhale：
  `lucent init [--preset lite|standard|full] [--yes] [--output .env] [--dry-run] [--up] [--json]`：
  交互模式可选预设或 `Customize...` 逐项选择存储（local/s3）、AI provider、LightRAG /
  Semantica / Hypergraph / Mem0、反代与水目标外的 optional AI key（LightRAG 要求非空 AI
  provider）；写出后检查 3000/5432/6379 端口占用与可用内存并汇总 warning，`--dry-run`
  不写文件、`--up` 写后执行 `docker compose --env-file <path> up -d`（交互模式会询问，
  `--yes`/`--no-input`/`--json` 不询问）。
  `--web [--host 0.0.0.0] [--port N]` 起临时 axum 表单（默认所有接口，便于云服务器外部访问；可传
  `--host 127.0.0.1` 仅本机）；页面为 Apple HIG 风格的预设分段选择，提交后写同一份文件并退出。
- `lucent doctor [--env-file .env] [--server URL] [--profile NAME] [--fix] [--json]`：
  校验 `.env` 占位值、密钥完整性、槽位取值与 `requires`/`COMPOSE_PROFILES` 一致性，并报告
  version、config 路径、profile/server 解析、登录来源（keyring 或 `LUCENT_TOKEN`）与 keyring
  错误；`--server` 探测 `/api/v1/health/ready`，已登录且 ready 时继续请求 `/api/v1/runners`
  汇总在线 runner；`--fix` 仅重生成缺失/占位密钥并重算 `COMPOSE_PROFILES`，随后按修复后
  内容重新诊断。
- `lucent login` / `logout` / `whoami` / `auth login|logout|whoami|status|token|refresh`：
  `config.toml` profile 解析 server（`--server` > `LUCENT_SERVER` > profile），Bearer 邮箱密码
  登录（或 `login --with-token` 从 stdin 读取 token 并调用 `/account` 校验），tokens 存系统
  keyring，过期自动 refresh；`whoami` 调用 `/api/v1/account`；`auth token` 输出当前 access
  token（过期自动刷新）；`auth refresh` 强制刷新；`auth status --show-token` 打印完整 token；
  `logout --all` 清理 config 中所有 profile 的凭据。profile 解析顺序为 `--profile` >
  根级 `--profile` > `LUCENT_PROFILE` > `config.current_profile` > `default`；设置
  `LUCENT_TOKEN` 时直接作为 Bearer token 使用，绕过 keyring 与 refresh。
- `lucent config list|get|set|path`：`list` 查看 config.toml 路径、当前 profile 与全部 profile
  server（`--json`）；`get profile|server|profiles.<name>.server` 读取；`set profile <name>` /
  `set server <url>` / `set profiles.<name>.server <url>` 写入（校验 http/https 并规范化尾部斜杠）。
- `lucent api <endpoint> [-X|--method METHOD] [-f|--field KEY=VALUE ...] [--input FILE|-]
[--include] [--json]`：带认证调用任意 Lucent REST 路径（默认 GET，带 body 时默认 POST；
  `--field` 构造 JSON 字符串字段，`--input` 读文件/stdin JSON 并与字段合并；绝对 URL 必须
  指向当前配置的 server）；成功响应自动解析 JSON 美化输出（可用全局 `-o yaml`），非 2xx
  以 `HTTP <status>: <body>` 失败；`--include` 先打印状态行与响应头。
- 根级（子命令之前）支持 `--profile <NAME>`、`--server <URL>`、`--config <PATH>`、
  `-o/--output table|json|yaml`、`--json`、`--verbose`、`--yes/-y`、`--no-input`；
  `lucent help` 打印命令面，`lucent help <command> [subcommand]` 或 `<command> --help` 查看
  子命令帮助（`auth` 另有自身帮助）。`LUCENT_CONFIG_PATH` 可直接指定 config.toml。
  `--output json|yaml` 对所有读命令生效（`--json` 等价于 `--output json`），机器模式下错误
  以 `{"error":{"scope","message"}}`（YAML 同构）写到 stderr 并返回非零；`--verbose` 在
  stderr 打印实际 profile/server/auth 来源；`--yes`/`--no-input` 对 `init` 自动非交互，
  `--no-input` 要求 `login` 显式提供 `--email`+`--password-stdin` 或 `--with-token`。
  `record delete --json`、`setting --json`（含无子命令的默认 get）与 `init --json` 均输出结构化结果。
  `-q/--jq <EXPR>` 与 `-t/--template <TPL>` 还可在子命令之后给出：jq 支持 `.`、`.key`、
  `.[]`、`.[N]`、`.["key"]`、链式与 `|` 管道（字符串原样输出，其余值单行 JSON）；模板支持
  `{{ .path }}` 与单层 `{{range .items}}...{{end}}`；两者互斥且自动启用 JSON 输出。
  `config get server` 返回生效 server（含 `--server`/`LUCENT_SERVER` 覆盖）。
- `lucent today [--date YYYY-MM-DD] [--lang zh-CN] [--json]`：读取今日分析与建议，
  复用共享认证会话（自动 refresh），文本/JSON 输出。
- `lucent record list|get|summary|add|update|delete`：健康记录 CRUD；`list` 支持日期/类型/分页，
  `add`/`update` 支持标题、值/单位、备注、来源、healthEventId 与 JSON `payload`，均支持 `--json`。
- `lucent search <query> [--source drugbank|cn] [-L|--limit N] [--page] [--page-size] [--json]`：
  搜索药品/知识，输出结果总数与分页信息；`--limit` 按需翻页累计并截断到上限。
- `lucent graph <query> [--source drugbank|cn] [--depth 1] [--limit] [--tui] [--json]`：
  按 id 或搜索首项解析中心药品，读取药物网络；`--tui` 进入 ratatui 交互视图
  （↑/↓ j/k 选择，q 退出；无颜色依赖）。
- `lucent review [--list | --event ID | --week | --month] [--status active|ended] [--cursor]
[-L|--limit] [--json]`：读取当前/指定事件回顾，文本渲染事件、四个 section 的 state/facts、
  覆盖度与可用动作；`--list` 浏览回顾列表；`--week`/`--month` 调用 reports dashboard
  （last_7_days/last_30_days）并渲染 metrics/trends/findings/patterns。
- `lucent setting [get|list|set k=v ...] [--tui] [--json]`：读取或更新用户设置（digestEnabled、
  dataSharingConsent、assistantEnabled、assistantMemoryEnabled、assistantAgentMode、
  waterTargetCount）；键名兼容 kebab/snake 输入。
- `lucent tui`：设置页 TUI（与 `setting --tui` 等价）；↑/↓ 选择、空格/回车切换或循环、←/→
  调整水目标、s 保存、q 退出；选中行反色+粗体+`›` 标记，不依赖颜色。
- `lucent runner list|pair|patch|revoke|invoke`：runner 设备列表（alias status）、创建配对码
  （`--capability`）、修改策略/名称、吊销（alias logout）、向在线 runner 发送 `--command` /
  `--params` / `--timeout-ms` 调用；均支持 `--json`。
- `lucent agent [-p PROMPT] [--conversation ID | --resume] [--json]`：`-p` 通过 assistant SSE
  流式输出；终端下进入 ratatui 对话 TUI（Enter 发送，PgUp/PgDn 滚动，Ctrl+C 退出，状态行显示工具/提案数量）；
  历史消息随每轮请求发送，可附加持久化 conversationId；`--resume` 通过
  `/api/v1/user/assistant/latest` 载入最近会话的历史消息与 id 继续对话（无历史时 TUI 开新会话，
  `-p --resume` 报错）。
- `lucent completion <bash|zsh|fish|powershell|elvish>`（alias `completions`）：用 clap_complete
  基于各命令的 clap `CommandFactory` 生成 `lucent` 自有命令面的补全脚本（转发的 Codewhale
  harness 命令不在其中）。
- `lucent update [--check] [--force] [--json]`：从 GitHub Releases（`LuoMuLoyal/Lucent`，可用
  `LUCENT_UPDATE_API` 覆盖接口地址）读取最新 tag，按宿主 target triple 选择 `.tar.gz` / `.zip`
  / 裸可执行文件，强制校验发布附带的 SHA-256 清单后原子替换当前二进制（保留 `.old-*` 备份并在
  下次运行时清理）；`--check` 只报告是否有更新，`--force` 重装同版本。
- 主底座：Codewhale（MIT）快照已 vendor 到 `third_party/codewhale`，详见 `VENDOR.md`；
  `codewhale` 重命名为 `lucent` 并接 Lucent 后端在后续提交完成。
- 渲染与 harness 参考仍可取自 `xai-org/grok-build`（Apache-2.0）的成熟 crate（按需定向
  vendor，保留原始许可证与 NOTICE）。
- API 客户端由 `cargo run -p xtask --bin xtask` 从
  `docs/reference/generated/openapi.json` 生成到 `src/api/generated.rs`（progenitor；SSE / PDF
  operation 由 xtask 跳过、单独用 reqwest 包装；非 2xx 响应统一归一到 ProblemDetailsDto）。

## 常用命令

```bash
cargo check --workspace --locked          # 或 pnpm exec turbo run check --filter=lucent-rust
cargo build --package lucent-cli --locked
cargo test --workspace --locked
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo fmt --all --check
cargo run -p xtask --bin xtask            # 重新生成 src/api/generated.rs
```
