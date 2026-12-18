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
dependency list is **cleared** (`tool.uv.dependency-metadata` with a matching
`version`); we only install IM/channel packages listed in `pyproject.toml`
(Feishu/DingTalk/… SDKs, httpx, fastapi, …). Console/TUI/browser/agentscope
stacks are not installed.

## Setup

```bash
cd apps/channel
uv sync
./scripts/sync-plugins.sh   # or: python scripts/sync_plugins.py
```

Requires Python `>=3.11,<3.14` (matches QwenPaw).

`[tool.uv.sources]` pins HTTPS git tag `v2.3.1` (`UPSTREAM_TAG`) with
matching `dependency-metadata.version = "2.3.1"`. Offline/local tree
override: point the source at a path and bump metadata version to that
tree’s `__version__`.

## Run

```bash
uv run lucent-channel --echo            # import smoke
uv run lucent-channel --check-plugins   # CI: discover 18 + import drivers
uv run lucent-channel --serve           # health :8787 + sidecar-config poll
uv run python -m unittest discover -s tests
```

`--echo` lists plugins and imports QwenPaw channel APIs. Runtime dirs use
`QWENPAW_WORKING_DIR=apps/channel` (so `plugins/` resolves) and
`QWENPAW_DEPENDENCY_STATE_DIR=apps/channel/.qwenpaw-home/...`. A warning about
missing `agentscope` on env persist is expected.

`--serve` bootstraps an agentscope-free shim, seeds all synced plugins into
QwenPaw’s registry, calls `ChannelManager.start_all`, then `start_one` for
each Lucent-enabled bot (missing secrets soft-fail). Also: `GET /health`,
`POST /internal/reload-config` / `POST /internal/send` (both require
`CHANNEL_SIDECAR_SECRET` via `x-channel-sidecar-secret`).

## Compose

```bash
# from Lucent root; image build fetches QwenPaw @ UPSTREAM_TAG
docker compose --profile channels up -d channel
```

`8787` is `expose`d on the compose network only (`channel:8787`), not published
to the host.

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
- `uv sync` + `--echo` / `--check-plugins`: done
- `--serve` + compose `--profile channels`: done (ChannelManager.start_all pending)
- Matrix live IM loops + Luminous outbound UI: pending
