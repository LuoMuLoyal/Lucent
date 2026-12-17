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

## Status

- `lucent-runner pair --base-url … --code …` hits `POST /api/v1/runners/pair`
  and stores the device token under the Lucent config dir.
- `run` loads credentials; outbound WSS + OpenClaw-ported invoke still next.
- Path / exec-plan stubs live under `internal/fsops` and `internal/policy`.
