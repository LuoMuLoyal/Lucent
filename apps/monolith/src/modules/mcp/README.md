---
type: module-design
title: MCP 出口
description: 对外 MCP 协议出口。工具执行走 assistant，本模块只负责传输、鉴权与暴露名单。
status: stable
generated:
  by: 'team:backend'
  at: '2026-12-25T00:00:00Z'
x-lucent-id: mod-mcp
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# mcp

对外 MCP 协议出口，挂在 `/api/v1/mcp`。`MCP_ENABLED=true` 才装载。

## 边界

- 管：Streamable HTTP 传输、bearer 鉴权、把暴露工具转到 assistant 执行器。
- 不管：工具实现、暴露名单、会话流程（`assistant`）。

跨模块只经 `assistant` barrel 取执行器、端口与工具定义。
