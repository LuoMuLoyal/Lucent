# lucent-runner vendor map (OpenClaw)

Lucent owns gateway glue only. The on-device tool surface is **ported from
OpenClaw** (MIT), not greenfield.

## Source snapshot

| Field                        | Value                                                       |
| ---------------------------- | ----------------------------------------------------------- |
| Upstream (tools / node host) | OpenClaw (`openclaw`)                                       |
| OpenClaw checkout            | `Lumos/tmp/openclaw-main` (MIT, 2026.12.13)                 |
| Upstream (relay close codes) | Orca (`stablyai/orca`)                                      |
| Orca checkout                | `Lumos/tmp/orca-main` (MIT, app 1.4.214)                    |
| Product binary               | Go (`lucent-runner`); port mature slices, do not greenfield |

When copying or porting, keep the MIT notice in `NOTICE` / this file.

## Curated slices (copy / port these first)

Do **not** vendor the whole entangled `src/node-host` tree. Start with the
command surface Lucent needs:

### Shell / exec (system.run)

| Role                    | OpenClaw path under `tmp/openclaw-main/`                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoke entry            | `src/node-host/invoke.ts`                                                                                                                                       |
| system.run handler      | `src/node-host/invoke-system-run.ts`                                                                                                                            |
| Approval-bound plan     | `src/node-host/invoke-system-run-plan.ts`                                                                                                                       |
| Allowlist               | `src/node-host/invoke-system-run-allowlist.ts`                                                                                                                  |
| Denied paths            | `src/node-host/invoke-system-run-denied.ts`                                                                                                                     |
| Node exec policy shim   | `src/node-host/exec-policy.ts`                                                                                                                                  |
| Shared approvals (deps) | `src/infra/exec-approvals.ts`, `exec-approvals-config.ts`, `exec-authorization-plan.ts`, `exec-policy.ts`, `exec-wrapper-resolution.ts`, `host-env-security.ts` |

### Filesystem

| Role          | OpenClaw path                                                                |
| ------------- | ---------------------------------------------------------------------------- |
| list          | `extensions/file-transfer/src/node-host/dir-list.ts` (+ worker helpers)      |
| read / fetch  | `extensions/file-transfer/src/node-host/file-fetch.ts`                       |
| write         | `extensions/file-transfer/src/node-host/file-write.ts`, `file-write-path.ts` |
| stat / create | `file-stat.ts`, `file-create.ts`                                             |
| path errors   | `path-errors.ts`                                                             |

### Local MCP

Protocol: official Go SDK `github.com/modelcontextprotocol/go-sdk` (not a
hand-rolled JSON-RPC client). OpenClaw supplies invoke/manager posture only:

| Role                 | OpenClaw path                                                                      |
| -------------------- | ---------------------------------------------------------------------------------- |
| Host MCP manager     | `src/node-host/mcp.ts`                                                             |
| Elicitation          | `src/node-host/mcp-elicitation.ts`                                                 |
| Server config        | `src/node-host/mcp-server-config.ts`                                               |
| Call result bounding | `src/node-host/invoke-mcp-result.ts`                                               |
| Command id           | `src/infra/node-commands.ts` (`NODE_MCP_TOOLS_CALL_COMMAND` / `mcp.tools.call.v1`) |

### Connection / pairing posture (semantics only)

| Role                       | OpenClaw path                                 |
| -------------------------- | --------------------------------------------- |
| Outbound gateway client    | `src/node-host/connection.ts`, `client.ts`    |
| Auth helpers               | `src/node-host/gateway-auth.ts`               |
| Config / command allowlist | `src/node-host/config.ts`, `config-shared.ts` |

Lucent HTTP pairing (`POST /api/v1/runners/pair`) replaces OpenClaw’s gateway
pairing UI; keep the **two-layer** rule: device token ≠ approved capability
surface.

## Capability ids (aligned)

Declared / approved on Lucent `RunnerDevice`:

- `system.run`, `system.which`
- `file.fetch`, `file.write`, `dir.list`, `file.stat`
- `mcp.tools.call`

OpenClaw may use versioned names (e.g. `mcp.tools.call.v1`); Lucent normalizes
at the gateway.

## Explicitly out of first port

- Browser / desktop computer-use plugins
- Claude/Codex CLI node plugins
- Auto-update / Mac worker bundle installer
- OpenClaw Gateway process itself (Lucent is the gateway)

## Workspace bootstrap templates

| Role                                               | OpenClaw source                 | Lucent copy                                 |
| -------------------------------------------------- | ------------------------------- | ------------------------------------------- |
| AGENTS / SOUL / IDENTITY / USER / BOOT / BOOTSTRAP | `docs/reference/templates/*.md` | `apps/runner/internal/workspace/templates/` |
| MEMORY.md                                          | concepts (optional seed)        | same dir                                    |
| Attribution                                        | MIT LICENSE                     | `templates/NOTICE.md`                       |

Default pack `openclaw`; alternates `minimal` \| `none`. Seed never overwrites.

## Port status

| Slice                                                 | Status                                                |
| ----------------------------------------------------- | ----------------------------------------------------- |
| VENDOR map                                            | done                                                  |
| Go CLI (`init` / `pair` / `run` / `version`)          | done (pair HTTP + workspace seed; run awaits WSS)     |
| Config dir (`~/.lucent` / `%APPDATA%\Lucent`)         | done — never cwd/.env; `LUCENT_CONFIG_DIR` override   |
| OpenClaw workspace pack + memoryMode prefs            | done (`internal/workspace`)                           |
| Exec plan / tier policy stub                          | done (`internal/policy`, OpenClaw system.run posture) |
| Path validation (`readAbsolutePath` + workspace root) | done (`internal/fsops`)                               |
| dir.list / file.fetch / file.stat / file.write        | done (`internal/fsops` + `invoke.Dispatcher`)         |
| system.run / system.which                             | started (`internal/sysrun`; argv+tier+env sanitize)   |
| Local MCP forward                                     | started (`mcpfwd` + official go-sdk; stdio only)      |
| Outbound WSS client                                   | done (`internal/session`; Nest `/api/v1/runners/ws`)  |
| Luminous bot-computer file UI                         | pending                                               |
| Lucent assistant memoryMode wiring                    | pending                                               |
