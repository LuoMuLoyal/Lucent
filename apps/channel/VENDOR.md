# lucent-channel vendor map (QwenPaw)

IM transport is **vendored from QwenPaw** (Apache-2.0), not greenfield Nest
adapters. Lucent only supplies `ProcessHandler` → assistant and product UI.

## Source snapshot

| Field    | Value                                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upstream | [agentscope-ai/QwenPaw](https://github.com/agentscope-ai/QwenPaw)                                                                                          |
| Pin      | **v2.3.1** (see `UPSTREAM_TAG`)                                                                                                                            |
| License  | Apache-2.0 — keep `NOTICE` / this file                                                                                                                     |
| Install  | HTTPS git `v2.3.1`; upstream deps stripped via uv `dependency-metadata` **with matching `version = "2.3.1"`**; only IM/channel packages in our `pyproject` |
| Plugins  | Entire `plugins/channel/*` from `UPSTREAM_TAG` (`v2.3.1`)                                                                                                  |
| Pin note | Offline override: path source + matching `dependency-metadata.version` to that tree’s `__version__`                                                        |

## Seam

QwenPaw `ProcessHandler = Callable[[AgentRequest], AsyncIterator[Event]]`
(`qwenpaw.app.channels.base`). Lucent implements that callable; channel
`send_*` paths stay upstream.

## Sync plugins tree

```bash
./scripts/sync-plugins.sh
```

Copies `plugins/channel` from the pinned tag into `./plugins/`.
