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

## Run (echo handler)

Smoke path before Lucent assistant wiring:

```bash
uv run lucent-channel --echo
```

Lists discoverable channel plugin ids and starts the manager with an echo
`ProcessHandler` (no real IM credentials required for import/discovery).

## Status

- Skeleton + upstream pin: in progress
- Lucent assistant `ProcessHandler`: next
- Monolith binding / pairing APIs: later
