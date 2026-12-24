//! CLI configuration file (`config.toml`): profiles and server resolution.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

static CONFIG_PATH_OVERRIDE: OnceLock<PathBuf> = OnceLock::new();

/// Override the config file path (from root `--config`).
pub fn set_path_override(path: PathBuf) {
    let _ = CONFIG_PATH_OVERRIDE.set(path);
}

pub const DEFAULT_SERVER: &str = "http://127.0.0.1:3000";

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(default)]
pub struct Config {
    pub current_profile: Option<String>,
    pub profiles: BTreeMap<String, Profile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Profile {
    pub server: String,
}

impl Config {
    pub fn config_path() -> PathBuf {
        if let Some(path) = CONFIG_PATH_OVERRIDE.get() {
            return path.clone();
        }
        if let Some(path) = std::env::var_os("LUCENT_CONFIG_PATH") {
            if !path.is_empty() {
                return PathBuf::from(path);
            }
        }
        if let Some(dir) = std::env::var_os("LUCENT_CONFIG_DIR") {
            return PathBuf::from(dir).join("config.toml");
        }
        dirs::config_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("lucent")
            .join("config.toml")
    }

    pub fn load() -> Self {
        Self::load_from(&Self::config_path()).unwrap_or_default()
    }

    pub fn load_from(path: &Path) -> Result<Self, String> {
        if !path.exists() {
            return Ok(Self::default());
        }
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("failed to read {}: {e}", path.display()))?;
        toml::from_str(&text).map_err(|e| format!("failed to parse {}: {e}", path.display()))
    }

    pub fn save(&self) -> Result<(), String> {
        self.save_to(&Self::config_path())
    }

    pub fn save_to(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("failed to create {}: {e}", parent.display()))?;
        }
        let text =
            toml::to_string_pretty(self).map_err(|e| format!("failed to serialize config: {e}"))?;
        let tmp = path.with_extension("toml.tmp");
        std::fs::write(&tmp, text)
            .map_err(|e| format!("failed to write {}: {e}", tmp.display()))?;
        std::fs::rename(&tmp, path)
            .map_err(|e| format!("failed to replace {}: {e}", path.display()))
    }

    pub fn upsert_profile(&mut self, name: &str, server: &str) {
        self.profiles.insert(
            name.to_string(),
            Profile {
                server: normalize_server(server),
            },
        );
        if self.current_profile.is_none() {
            self.current_profile = Some(name.to_string());
        }
    }

    pub fn resolve_server(
        &self,
        profile: Option<&str>,
        cli_server: Option<&str>,
        env_server: Option<&str>,
    ) -> String {
        for candidate in [cli_server, env_server] {
            if let Some(server) = candidate.map(str::trim).filter(|s| !s.is_empty()) {
                return normalize_server(server);
            }
        }
        let name = profile
            .or(self.current_profile.as_deref())
            .unwrap_or("default");
        self.profiles
            .get(name)
            .map(|p| normalize_server(&p.server))
            .unwrap_or_else(|| DEFAULT_SERVER.to_string())
    }
}

pub fn normalize_server(server: &str) -> String {
    server.trim().trim_end_matches('/').to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_config_file() {
        let dir = std::env::temp_dir().join(format!("lucent-config-test-{}", uuid::Uuid::new_v4()));
        let path = dir.join("config.toml");
        let mut cfg = Config::default();
        cfg.upsert_profile("default", "http://example.com/");
        cfg.save_to(&path).unwrap();
        let loaded = Config::load_from(&path).unwrap();
        assert_eq!(loaded.current_profile.as_deref(), Some("default"));
        assert_eq!(loaded.profiles["default"].server, "http://example.com");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn server_precedence_cli_env_profile_default() {
        let mut cfg = Config::default();
        cfg.upsert_profile("default", "http://profile:3000");
        assert_eq!(
            cfg.resolve_server(None, Some("http://cli:1/"), Some("http://env:2")),
            "http://cli:1"
        );
        assert_eq!(
            cfg.resolve_server(None, None, Some("http://env:2")),
            "http://env:2"
        );
        assert_eq!(cfg.resolve_server(None, None, None), "http://profile:3000");
        assert_eq!(
            Config::default().resolve_server(None, None, None),
            DEFAULT_SERVER
        );
    }

    #[test]
    fn named_profile_resolution() {
        let mut cfg = Config::default();
        cfg.upsert_profile("work", "https://work.example.com");
        assert_eq!(
            cfg.resolve_server(Some("work"), None, None),
            "https://work.example.com"
        );
        assert_eq!(
            cfg.resolve_server(Some("missing"), None, None),
            DEFAULT_SERVER
        );
    }
}
