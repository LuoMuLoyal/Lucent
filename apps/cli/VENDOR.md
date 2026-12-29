# Vendored upstream: Codewhale

- Upstream: <https://github.com/codewhale-hq/Codewhale>
- Commit: `4f134c53cc0b5feb6ed6c0f2586fe136c7fa4022` (main, 2026-12-23)
- License: MIT (`third_party/codewhale/LICENSE` and
  `third_party/codewhale/THIRD_PARTY_NOTICES.md` retained verbatim)
- Local path: `apps/cli/third_party/codewhale/`

## What is vendored

Copied from the upstream archive: `crates/`, `vendor/`, `patches/`, `tests/`,
`LICENSE`, `THIRD_PARTY_NOTICES.md`, `README.md`, `config.example.toml`.
The upstream root manifest is kept as `Cargo.toml.upstream` for diffing; its
workspace members, workspace dependencies, lints, profiles and `[patch]`
entries were merged into the repository-root `Cargo.toml` so Turborepo
(`experimentalCargoWorkspaces`) and Cargo use one workspace (`lucent-rust`).
`Cargo.lock` at the repository root is seeded from Codewhale's lockfile.

Not copied: `web/` (the upstream Next.js marketing/desktop site, not part of
the Rust build), CI metadata, packaging/deploy scripts and design assets that
no crate compiles.

## Local changes to upstream code

- `patches/*` are Cargo workspace members: Turborepo `experimentalCargoWorkspaces`
  refuses path-patched packages that are not members ("cannot be hashed or pruned
  safely"). `patches/crossterm-0.29.0/Cargo.toml` drops unused dev-dependencies
  (`async-std`, `futures`, `futures-timer`, `tokio`) while keeping `serde_json`,
  `serial_test` and `temp-env` used by its unit tests, and both patch crates set
  `[lib] test = false` / `doctest = false` to keep workspace test scope bounded.
  Upstream patch status: local manifest trim only (sources unchanged).
- Restored compile-time fixtures from the upstream commit so the vendored snapshot
  builds and tests offline: `docs/KEYBINDINGS.md`,
  `docs/skills/contributor-onboarding/SKILL.md`, `docs/skills/feedback/SKILL.md`
  and `.codewhale/workflows/{stopship,operate_best_of_n,operate_evolution_search}.workflow.py`
  (referenced via `include_str!` by `crates/engine` and `crates/skills`).
- `crates/workflow-py/Cargo.toml`: `autotests = false`; its integration tests
  reference additional `.codewhale/workflows/*.workflow.py` files not needed by
  the CLI build. Upstream patch status: local manifest guard.
- Clippy 1.100 compatibility for vendored sources:
  - `crates/runtime/src/child_env.rs`: `chunks_exact(2)` -> `as_chunks::<2>()`
    (`clippy::chunks_exact_to_as_chunks`).
  - `crates/sandbox/src/lib.rs`: crate-level `allow(clippy::result_large_err)`.
  - `crates/plugins/src/lib.rs`: crate-level
    `allow(clippy::permissions_set_readonly_false)`.
  - `crates/engine/src/extension_host/windows.rs`: `pointer % align == 0` ->
    `pointer.is_multiple_of(align)` (`clippy::manual_is_multiple_of`).
  - `crates/engine/src/mcp.rs`: remove a `needless_return` in the Windows path.
  - `crates/engine/src/tools/image_ocr.rs`: `allow(clippy::large_enum_variant)`
    on `CaptureSource`.
  - `crates/app-server/src/lib.rs`: crate-level `allow(clippy::needless_bool)`
    for Windows-only cfg branches.
  - Root `[workspace.lints.clippy]` allows `uninlined_format_args`,
    `too_many_arguments` and `unnecessary_map_or` to match Codewhale upstream CI.
    Upstream patch status: local lint/build-fix only.
- `crates/cli/src/lib.rs`: clap root command `name` / `bin_name` / top-level
  `override_usage` renamed `codewhale` -> `lucent`. Reason: the shipped binary is
  `lucent`; the rest of the user-facing strings are still upstream and will be
  adapted in follow-up commits. Upstream patch status: local fork only.
- `crates/cli/src/main.rs` stays upstream; `apps/cli/src/main.rs` (our crate
  `lucent-cli`) delegates to `codewhale_cli::run_cli()`.

Future edits to vendored sources must be recorded here with file, reason, and
upstream patch status.
