# lucent-channel

Python sidecar that runs **QwenPaw** IM channels (`ChannelManager` + full
`plugins/channel/*`) and forwards turns to Lucent via a Lucent-owned
`ProcessHandler`.

Product UI stays Luminous. Inference stays on Lucent. Do not rewrite Feishu /
DingTalk / WeCom (or any other) drivers in Nest.

## Vendor

See [VENDOR.md](./VENDOR.md). Upstream pin: [UPSTREAM_TAG](./UPSTREAM_TAG).
Attribution: [NOTICE](./NOTICE).

Upstream **code** comes from the pinned QwenPaw tag. Upstream’s own
dependency list is **cleared** (`tool.uv.dependency-metadata`); we only
install IM/channel packages listed in `pyproject.toml` (Feishu/DingTalk/… SDKs,
httpx, fastapi, …). Console/TUI/browser/agentscope stacks are not installed.

## Setup

```bash
cd apps/channel
uv sync
./scripts/sync-plugins.sh   # or: python scripts/sync_plugins.py
```

Requires Python `>=3.11,<3.14` (matches QwenPaw).

## Run (echo / import smoke)

```bash
uv run lucent-channel --echo
```

Lists plugin ids and imports QwenPaw + `echo_process` / `lucent_process`.

## Lucent ProcessHandler

Set env and point `ChannelManager` at `lucent_process`:

| Env                      | Purpose                                       |
| ------------------------ | --------------------------------------------- |
| `LUCENT_BASE_URL`        | Monolith origin, e.g. `http://127.0.0.1:3000` |
| `CHANNEL_SIDECAR_SECRET` | Same value as Lucent `CHANNEL_SIDECAR_SECRET` |

Flow: resolve `(channel, platformUserId)` → optional pairing code in text →
`POST /api/v1/channels/internal/turn` → completed `Event`.

Without those env vars, `lucent_process` falls back to an echo-style reply so
local import smoke still works.

## Bot credentials

Monolith stores per-user channel bot secrets in a secret-box
(`CHANNEL_ENCRYPTION_KEY`, falls back to `CONNECTOR_ENCRYPTION_KEY`). The
sidecar loads decrypted config via
`GET /api/v1/channels/internal/sidecar-config` (same
`CHANNEL_SIDECAR_SECRET` as resolve/turn).

## Status

- Skeleton + upstream pin + stripped IM deps: done
- Lucent `ProcessHandler` + HTTP client: done
- Monolith binding / pairing / bot credentials / sidecar-config: done
- Luminous Settings bot enable + credentials sheet: done
- Compose / `uv sync` echo smoke: network-dependent
