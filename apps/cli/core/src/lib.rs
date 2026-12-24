//! Lucent CLI core: capabilities catalog + self-host init planning.
//!
//! The command surface lives in `apps/cli` (`lucent-cli`); this library keeps
//! the pure, testable parts independent from the vendored Codewhale CLI.

pub mod capabilities;
pub mod config;
pub mod doctor;
pub mod init;
pub mod update;
