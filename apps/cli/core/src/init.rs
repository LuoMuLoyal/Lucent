//! Self-host `lucent init`: preset -> `.env` rendering with idempotent secrets.

use crate::capabilities::Capabilities;
use std::collections::BTreeMap;
use std::fmt;
use std::path::Path;
use uuid::Uuid;

const LITE_TEMPLATE: &str = include_str!("../../../../.env.lite.example");

/// Secrets that must be generated when empty/placeholder and preserved once set.
const MANAGED_SECRET_KEYS: &[&str] = &[
    "POSTGRES_PASSWORD",
    "REDIS_PASSWORD",
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
    "CONNECTOR_ENCRYPTION_KEY",
    "ASSISTANT_MODEL_ENCRYPTION_KEY",
];

#[derive(Debug)]
pub enum InitError {
    UnknownPreset(String),
    MissingSlotEnv { slot: String },
    Io(std::io::Error),
}

impl fmt::Display for InitError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            InitError::UnknownPreset(id) => {
                write!(f, "unknown preset `{id}` (available: lite, standard, full)")
            }
            InitError::MissingSlotEnv { slot } => {
                write!(f, "preset references unknown slot `{slot}`")
            }
            InitError::Io(err) => write!(f, "io error: {err}"),
        }
    }
}

impl std::error::Error for InitError {}

impl From<std::io::Error> for InitError {
    fn from(value: std::io::Error) -> Self {
        Self::Io(value)
    }
}

#[derive(Debug, Clone)]
pub struct InitOutput {
    pub preset_id: String,
    pub compose_profiles: Vec<String>,
    pub env_contents: String,
    pub changed: bool,
}

/// Render the `.env` for `preset_id`, preserving existing values where safe.
pub fn prepare_init(
    caps: &Capabilities,
    preset_id: &str,
    existing_env: Option<&str>,
) -> Result<InitOutput, InitError> {
    let preset = caps
        .preset(preset_id)
        .ok_or_else(|| InitError::UnknownPreset(preset_id.to_string()))?;
    prepare_init_values(
        caps,
        &preset.id,
        &preset.values,
        &preset.compose_profiles,
        &[],
        existing_env,
    )
}

/// Render the `.env` for explicit slot values (preset or interactive custom selection).
pub fn prepare_init_values(
    caps: &Capabilities,
    preset_id: &str,
    values: &BTreeMap<String, serde_json::Value>,
    base_profiles: &[String],
    extra_env: &[(String, String)],
    existing_env: Option<&str>,
) -> Result<InitOutput, InitError> {
    let mut entries = parse_env_pairs(LITE_TEMPLATE);
    if let Some(existing) = existing_env {
        for (key, value) in parse_env_pairs(existing) {
            set_entry(&mut entries, &key, &value);
        }
    }

    let mut profiles = base_profiles.to_vec();
    for (slot_id, value) in values {
        let slot = caps
            .slot(slot_id)
            .ok_or_else(|| InitError::MissingSlotEnv {
                slot: slot_id.clone(),
            })?;
        let rendered = render_slot_value(value);
        match rendered {
            Some(text) => set_entry(&mut entries, &slot.env_key, &text),
            None => remove_entry(&mut entries, &slot.env_key),
        }
        collect_profiles(slot, value, &mut profiles);
    }
    profiles.sort();
    profiles.dedup();
    set_entry(&mut entries, "COMPOSE_PROFILES", &profiles.join(","));
    for (key, value) in extra_env {
        if !value.is_empty() {
            set_entry(&mut entries, key, value);
        }
    }

    for key in MANAGED_SECRET_KEYS {
        let needs_secret = get_entry(&entries, key)
            .map(|value| value.is_empty() || value.starts_with("replace_with_"))
            .unwrap_or(true);
        if needs_secret {
            set_entry(&mut entries, key, &generate_secret());
        }
    }

    let env_contents = render_env(preset_id, &entries);
    let changed = existing_env.map(|old| old != env_contents).unwrap_or(true);
    Ok(InitOutput {
        preset_id: preset_id.to_string(),
        compose_profiles: profiles,
        env_contents,
        changed,
    })
}

/// Prepare and write `.env`, preserving existing secrets on re-run.
pub fn write_env(path: &Path, output: &InitOutput) -> Result<(), InitError> {
    if !output.changed && path.exists() {
        return Ok(());
    }
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("env.tmp");
    std::fs::write(&tmp, output.env_contents.as_bytes())?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

fn render_slot_value(value: &serde_json::Value) -> Option<String> {
    match value {
        serde_json::Value::Bool(b) => Some(b.to_string()),
        serde_json::Value::String(s) if s.is_empty() => None,
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn collect_profiles(
    slot: &crate::capabilities::Slot,
    value: &serde_json::Value,
    profiles: &mut Vec<String>,
) {
    if let Some(text) = value.as_str() {
        if let Some(Some(profile)) = slot.profiles_by_choice.get(text) {
            profiles.push(profile.clone());
        }
    }
    if value.as_bool() == Some(true) {
        if let Some(profile) = &slot.compose_profile {
            profiles.push(profile.clone());
        }
    }
}

pub(crate) fn generate_secret() -> String {
    // 256 bits of randomness, rendered as 64 hex chars (matches openssl rand -hex 32);
    // two v4 UUIDs supply the 32 random bytes.
    let a = Uuid::new_v4();
    let b = Uuid::new_v4();
    let mut out = String::with_capacity(64);
    for byte in a.as_bytes().iter().chain(b.as_bytes().iter()) {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn parse_env_pairs(text: &str) -> Vec<(String, String)> {
    let mut entries = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = trimmed.split_once('=') {
            let key = key.trim();
            if key.is_empty() || key.contains(char::is_whitespace) {
                continue;
            }
            entries.push((key.to_string(), value.trim().to_string()));
        }
    }
    entries
}

fn get_entry<'a>(entries: &'a [(String, String)], key: &str) -> Option<&'a str> {
    entries
        .iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_str())
}

fn set_entry(entries: &mut Vec<(String, String)>, key: &str, value: &str) {
    if let Some((_, existing)) = entries.iter_mut().find(|(k, _)| k == key) {
        *existing = value.to_string();
    } else {
        entries.push((key.to_string(), value.to_string()));
    }
}

fn remove_entry(entries: &mut Vec<(String, String)>, key: &str) {
    entries.retain(|(k, _)| k != key);
}

fn render_env(preset_id: &str, entries: &[(String, String)]) -> String {
    let mut out = String::new();
    out.push_str(&format!(
        "# Generated by `lucent init --preset {preset_id}` from capabilities.json.\n"
    ));
    out.push_str("# Existing secrets are preserved on re-run; do not commit this file.\n\n");
    for (key, value) in entries {
        out.push_str(key);
        out.push('=');
        out.push_str(value);
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capabilities::Capabilities;

    fn caps() -> Capabilities {
        Capabilities::load().unwrap()
    }

    #[test]
    fn lite_has_local_storage_and_empty_profiles() {
        let out = prepare_init(&caps(), "lite", None).unwrap();
        assert!(out.compose_profiles.is_empty());
        assert!(out.env_contents.contains("STORAGE_PROVIDER=local\n"));
        assert!(out.env_contents.contains("COMPOSE_PROFILES=\n"));
        assert!(out.env_contents.contains("LIGHTRAG_ENABLED=false\n"));
        assert!(out.changed);
    }

    #[test]
    fn standard_infers_sidecar_profiles() {
        let out = prepare_init(&caps(), "standard", None).unwrap();
        let expected = ["lightrag", "observability", "rustfs"];
        for profile in expected {
            assert!(
                out.compose_profiles.iter().any(|p| p == profile),
                "missing profile {profile}: {:?}",
                out.compose_profiles
            );
        }
        assert!(out.env_contents.contains("STORAGE_PROVIDER=s3\n"));
        assert!(out.env_contents.contains("LIGHTRAG_ENABLED=true\n"));
    }

    #[test]
    fn custom_values_compute_profiles() {
        let caps = caps();
        let mut values = caps.preset("lite").unwrap().values.clone();
        values.insert("storage".into(), serde_json::json!("s3"));
        values.insert("lightrag".into(), serde_json::json!(true));
        values.insert("semantica".into(), serde_json::json!(true));
        values.insert("ai".into(), serde_json::json!("openai-compatible"));
        let out = prepare_init_values(&caps, "custom", &values, &[], &[], None).unwrap();
        assert_eq!(out.preset_id, "custom");
        for profile in ["lightrag", "rustfs", "semantica"] {
            assert!(
                out.compose_profiles.iter().any(|p| p == profile),
                "{:?}",
                out.compose_profiles
            );
        }
        assert!(out.env_contents.contains("STORAGE_PROVIDER=s3\n"));
        assert!(out.env_contents.contains("LIGHTRAG_ENABLED=true\n"));
        assert!(out.env_contents.contains("SEMANTICA_ENABLED=true\n"));
        assert!(
            out.env_contents
                .contains("COMPOSE_PROFILES=lightrag,rustfs,semantica\n")
        );
    }

    #[test]
    fn secrets_are_generated_and_preserved_on_rerun() {
        let first = prepare_init(&caps(), "lite", None).unwrap();
        let secret = first
            .env_contents
            .lines()
            .find_map(|l| l.strip_prefix("JWT_ACCESS_SECRET="))
            .unwrap()
            .to_string();
        assert_eq!(secret.len(), 64);
        assert!(!secret.starts_with("replace_with_"));

        let second = prepare_init(&caps(), "lite", Some(&first.env_contents)).unwrap();
        assert_eq!(second.env_contents, first.env_contents);
        assert!(!second.changed);
    }

    #[test]
    fn existing_secret_is_not_rotated() {
        let existing = "JWT_ACCESS_SECRET=keep-me\nCUSTOM_KEY=value\n";
        let out = prepare_init(&caps(), "lite", Some(existing)).unwrap();
        assert!(out.env_contents.contains("JWT_ACCESS_SECRET=keep-me\n"));
        assert!(out.env_contents.contains("CUSTOM_KEY=value\n"));
    }

    #[test]
    fn unknown_preset_fails() {
        assert!(matches!(
            prepare_init(&caps(), "missing", None),
            Err(InitError::UnknownPreset(_))
        ));
    }
}
