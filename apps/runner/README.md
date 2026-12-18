# lucent-runner

User-machine execution host for Lucent (CI self-hosted runner metaphor).

- Pairs with Lucent via one-time code → device token
- Outbound WSS to the Lucent runner gateway (no inbound ports)
- Executes fs / shell / local MCP under local policy; inference stays on Lucent

## Vendor rule

Do not greenfield the tool surface. Port from OpenClaw node-host — see
[VENDOR.md](./VENDOR.md). Local checkout: `Lumos/tmp/openclaw-main` (not in git).

## Build

```bash
cd apps/runner
go build -o bin/lucent-runner ./cmd/lucent-runner
./bin/lucent-runner version
```

## Workspace

Default directory: `~/Luminous`. Bootstrap pack defaults to **OpenClaw-compatible**
(`AGENTS.md`, `SOUL.md`, `IDENTITY.md`, `USER.md`, `BOOTSTRAP.md`, `MEMORY.md`, …).
See [VENDOR.md](./VENDOR.md) / `internal/workspace/templates/NOTICE.md`.

```bash
./bin/lucent-runner init --pack openclaw --memory both
./bin/lucent-runner init --pack minimal --memory local
./bin/lucent-runner init --pack none --memory mem0
```

`pair` seeds the same pack unless `--skip-seed`. Existing files are never overwritten.

Memory modes: `none` | `local` | `mem0` | `both` (default `both`). Local files are
the editable cabinet; Mem0 is semantic retrieval — Lucent wires both when selected.

## Status

- `pair` / `init` / workspace seed: done
- `run` outbound WSS (`hello` + reconnect): done; `invoke` handlers next
- Path / exec-plan / policy: `internal/fsops`, `internal/policy`（见 VENDOR.md）
