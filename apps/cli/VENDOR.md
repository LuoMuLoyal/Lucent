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
- `crates/cli/src/lib.rs`: clap root command `name` / `bin_name` / top-level
  `override_usage` renamed `codewhale` -> `lucent`. Reason: the shipped binary is
  `lucent`; the rest of the user-facing strings are still upstream and will be
  adapted in follow-up commits. Upstream patch status: local fork only.
- `crates/cli/src/main.rs` stays upstream; `apps/cli/src/main.rs` (our crate
  `lucent-cli`) delegates to `codewhale_cli::run_cli()`.

Future edits to vendored sources must be recorded here with file, reason, and
upstream patch status.
