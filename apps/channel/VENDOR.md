# lucent-channel vendor map (QwenPaw)

IM transport is **vendored from QwenPaw** (Apache-2.0), not greenfield Nest
adapters. Lucent only supplies `ProcessHandler` → assistant and product UI.

## Source snapshot

| Field    | Value                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upstream | [agentscope-ai/QwenPaw](https://github.com/agentscope-ai/QwenPaw)                                                                                                                     |
| Pin      | **v2.3.1** (see `UPSTREAM_TAG`)                                                                                                                                                       |
| License  | Apache-2.0 — keep `NOTICE` / this file                                                                                                                                                |
| Install  | Local tree `Lumos/tmp/QwenPaw-main` (`2.3.2b1`) for now; upstream deps stripped via uv `dependency-metadata` **with matching `version`**; only IM/channel packages in our `pyproject` |
| Plugins  | Entire `plugins/channel/*` from `UPSTREAM_TAG` (`v2.3.1`)                                                                                                                             |
| Pin note | Restore SSH `v2.3.1` + `version = "2.3.1"` when network/tag install is preferred again                                                                                                |

## Seam

QwenPaw `ProcessHandler = Callable[[AgentRequest], AsyncIterator[Event]]`
(`qwenpaw.app.channels.base`). Lucent implements that callable; channel
`send_*` paths stay upstream.

## Sync plugins tree

```bash
./scripts/sync-plugins.sh
```

Copies `plugins/channel` from the pinned tag into `./plugins/`.
