---
type: module-design
title: Lucent Runner 网关
description: 用户本机 lucent-runner 的配对、设备令牌、能力面与调用转发；推理仍在 Lucent。
status: draft
generated:
  by: 'team:backend'
  at: '2026-12-17T00:00:00Z'
x-lucent-id: mod-runner
x-lucent-parent: /explanation/architecture.md
x-lucent-owner: backend
---

# runner

用户机器上的 **lucent-runner**（CI self-hosted runner 隐喻）出站连上 Lucent。
本模块是控制面胶水：配对、设备令牌、能力面批准、在线状态，以及把
assistant / tickets 的工具调用转到已连接的 runner。

## 边界

- **不做** monolith 第四种 `WORKER_MODE`；runner 不持有 DB/Redis 凭据。
- 设备令牌只代表 runner 身份，不能调用户 API；用户 JWT 不下发到 runner。
- 本机 fs / shell / MCP **实现**在 `apps/runner`，对照 OpenClaw `src/node-host`
  （MIT）移植，禁止空白纸自研。见 `apps/runner/VENDOR.md`。
- connectors 仍不做云端 stdio；本机 stdio MCP 经本模块网关转发。

## 接口（首批）

挂在 `/api/v1/runners`（与 connectors 一样不在 `/user` 前缀下）：

| 方法   | 路径             | 鉴权     | 说明                                 |
| ------ | ---------------- | -------- | ------------------------------------ |
| POST   | `/pairing-codes` | 用户 JWT | 签发短时一次性配对码                 |
| POST   | `/pair`          | Public   | runner 凭码换设备令牌                |
| GET    | `/`              | 用户 JWT | 列出未吊销设备（含 `online`）        |
| DELETE | `/:id`           | 用户 JWT | 吊销设备                             |
| PATCH  | `/:id`           | 用户 JWT | 改显示名 / 权限档位 / 批准能力面     |
| POST   | `/:id/invoke`    | 用户 JWT | 向在线 runner 转发 invoke 并等待结果 |

WebSocket：`/api/v1/runners/ws`（`lucent.runner.v1`）。设备先发 `hello`（deviceToken），
网关回 `hello.ok`；`ping`/`pong`；`InvokeForwarder` 相关 `invoke` / `invoke.result`。
关闭码数字对齐 Orca relay（4401 等）。多实例经 Redis sticky + pub/sub。

## 对标

OpenClaw：设备配对 ≠ 能力面批准；`system.run` 审批绑执行计划；node 托管 MCP。
本地底本：`Lumos/tmp/openclaw-main`（不进 Lucent git）。
