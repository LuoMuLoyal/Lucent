# lucent-channel vendor map (QwenPaw)

IM transport is **vendored from QwenPaw** (Apache-2.0), not greenfield Nest
adapters. Lucent only supplies `ProcessHandler` → assistant and product UI.

## Source snapshot

| Field    | Value                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------- |
| Upstream | [agentscope-ai/QwenPaw](https://github.com/agentscope-ai/QwenPaw)                                                         |
| Pin      | **v2.3.1** (see `UPSTREAM_TAG`)                                                                                           |
| License  | Apache-2.0 — keep `NOTICE` / this file                                                                                    |
| Install  | QwenPaw **code** at pin; upstream deps stripped via uv `dependency-metadata`; only IM/channel packages in our `pyproject` |
| Plugins  | Entire `plugins/channel/*` from the same tag                                                                              |

## Seam

QwenPaw `ProcessHandler = Callable[[AgentRequest], AsyncIterator[Event]]`
(`qwenpaw.app.channels.base`). Lucent implements that callable; channel
`send_*` paths stay upstream.

## Sync plugins tree

```bash
./scripts/sync-plugins.sh
```

Copies `plugins/channel` from the pinned tag into `./plugins/`.
