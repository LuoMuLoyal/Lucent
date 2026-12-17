# lucent-channel

Python sidecar that runs **QwenPaw** IM channels (`ChannelManager` + full
`plugins/channel/*`) and forwards turns to Lucent via a Lucent-owned
`ProcessHandler`.

Product UI stays Luminous. Inference stays on Lucent. Do not rewrite Feishu /
DingTalk / WeCom (or any other) drivers in Nest.

## Vendor

See [VENDOR.md](./VENDOR.md). Upstream pin: [UPSTREAM_TAG](./UPSTREAM_TAG).
Attribution: [NOTICE](./NOTICE).

Install **full** upstream dependencies — no light-weight excise.

## Setup

```bash
cd apps/channel
uv sync
./scripts/sync-plugins.sh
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
