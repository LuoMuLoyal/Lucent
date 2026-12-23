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
- TUI 选用 ratatui + crossterm；渲染与 harness 复用 `xai-org/grok-build`（Apache-2.0）
  的成熟 crate，vendor 到本目录 `third_party/` 时保留原始许可证与 NOTICE，并在
  `VENDOR.md` 记录上游版本与本地补丁。

## 常用命令

```bash
cargo check --workspace --locked          # 或 pnpm exec turbo run check --filter=lucent-rust
cargo build --package lucent-cli --locked
cargo test --workspace --locked
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo fmt --all --check
```
