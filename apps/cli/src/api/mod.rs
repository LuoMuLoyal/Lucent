//! Progenitor-generated Lucent API client.
//!
//! `generated.rs` is produced by `cargo run -p xtask --bin xtask` from
//! `docs/reference/generated/openapi.json`. Streaming (SSE) and PDF operations
//! are excluded by the xtask and wrapped separately over reqwest.

#![allow(dead_code, unused_imports, clippy::all)]

include!("generated.rs");
