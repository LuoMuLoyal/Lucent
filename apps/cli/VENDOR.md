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

None yet, except renaming the manifest copy above. Future edits to vendored
sources must be recorded here with file, reason, and upstream patch status.
`codewhale-cli` / binary `codewhale` stays intact during the initial build
verification; the rename to `lucent` and Lucent-specific adaptation land in
following commits.
