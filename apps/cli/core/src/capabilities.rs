//! Typed view over `docs/reference/generated/capabilities.json`.
//!
//! Only the fields the installer consumes are modelled; unknown fields are
//! ignored so the generator can add catalog details without breaking the CLI.

use serde::Deserialize;
use std::collections::BTreeMap;

const CAPABILITIES_JSON: &str =
    include_str!("../../../../docs/reference/generated/capabilities.json");

#[derive(Debug, Clone, Deserialize)]
pub struct Capabilities {
    pub version: u32,
    pub slots: Vec<Slot>,
    pub presets: Vec<Preset>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub id: String,
    pub kind: String,
    pub env_key: String,
    pub label: String,
    #[serde(default)]
    pub default_declared: serde_json::Value,
    #[serde(default)]
    pub profiles_by_choice: BTreeMap<String, Option<String>>,
    #[serde(default)]
    pub compose_profile: Option<String>,
    #[serde(default)]
    pub requires: Option<Vec<String>>,
    #[serde(default)]
    pub choices: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub label: String,
    pub description: String,
    #[serde(default)]
    pub values: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub compose_profiles: Vec<String>,
}

impl Capabilities {
    pub fn load() -> Result<Self, serde_json::Error> {
        serde_json::from_str(CAPABILITIES_JSON)
    }

    pub fn preset(&self, id: &str) -> Option<&Preset> {
        self.presets.iter().find(|p| p.id == id)
    }

    pub fn slot(&self, id: &str) -> Option<&Slot> {
        self.slots.iter().find(|s| s.id == id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embeds_catalog_with_presets_and_slots() {
        let caps = Capabilities::load().expect("capabilities.json parses");
        assert_eq!(caps.version, 1);
        assert!(caps.preset("lite").is_some());
        assert!(caps.preset("standard").is_some());
        assert!(caps.preset("full").is_some());
        assert!(caps.slot("storage").is_some());
        assert_eq!(caps.slot("storage").unwrap().env_key, "STORAGE_PROVIDER");
    }
}
