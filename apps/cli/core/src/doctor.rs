//! `lucent doctor`: pure checks over a generated `.env` and the capability catalog.

use crate::capabilities::{Capabilities, Slot};
use serde::Serialize;
use std::collections::BTreeMap;

const SECRET_KEYS: &[&str] = &[
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
    "POSTGRES_PASSWORD",
    "REDIS_PASSWORD",
    "CONNECTOR_ENCRYPTION_KEY",
    "ASSISTANT_MODEL_ENCRYPTION_KEY",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warn,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Issue {
    pub level: Level,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DoctorReport {
    pub ok: bool,
    pub issues: Vec<Issue>,
}

impl DoctorReport {
    fn from_issues(issues: Vec<Issue>) -> Self {
        let ok = !issues.iter().any(|issue| issue.level == Level::Error);
        Self { ok, issues }
    }
}

/// Parse `KEY=VALUE` lines from a `.env` file (comments and blanks ignored).
pub fn parse_env(text: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = trimmed.split_once('=') {
            let key = key.trim();
            if !key.is_empty() {
                map.insert(key.to_string(), value.trim().to_string());
            }
        }
    }
    map
}

pub fn diagnose(caps: &Capabilities, env_text: &str) -> DoctorReport {
    let env = parse_env(env_text);
    let mut issues = Vec::new();

    for (key, value) in &env {
        if value.contains("replace_with_strong_") {
            issues.push(Issue {
                level: Level::Error,
                code: "placeholder".into(),
                message: format!("{key} is still a template placeholder"),
            });
        } else if value.contains("your-dockerhub-user") {
            issues.push(Issue {
                level: Level::Warn,
                code: "image_placeholder".into(),
                message: format!("{key} is still a placeholder image reference"),
            });
        }
    }

    for key in SECRET_KEYS {
        match env.get(*key) {
            Some(value) if !value.is_empty() => {}
            _ => issues.push(Issue {
                level: Level::Error,
                code: "missing_secret".into(),
                message: format!("{key} is missing or empty"),
            }),
        }
    }

    for slot in &caps.slots {
        let Some(raw) = env.get(&slot.env_key) else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        match slot.kind.as_str() {
            "toggle" if !matches!(raw.as_str(), "true" | "false") => issues.push(Issue {
                level: Level::Error,
                code: "invalid_toggle".into(),
                message: format!("{}={raw} must be true or false", slot.env_key),
            }),
            "choice" => {
                if let Some(choices) = &slot.choices {
                    if !choices.iter().any(|choice| choice == raw) {
                        issues.push(Issue {
                            level: Level::Error,
                            code: "invalid_choice".into(),
                            message: format!("{}={raw} is not an allowed choice", slot.env_key),
                        });
                    }
                }
            }
            _ => {}
        }
        if let Some(requires) = &slot.requires {
            // `observability_sink` only applies to the bundled observability profile;
            // external exporters (lite preset) do not use a sink.
            let sink_inactive = slot.id == "observability_sink"
                && env.get("OTEL_EXPORTER_MODE").map(String::as_str) != Some("bundled");
            if slot_active(slot, raw) && !sink_inactive {
                for requirement in requires {
                    if !requirement_satisfied(caps, &env, requirement) {
                        issues.push(Issue {
                            level: Level::Error,
                            code: "unsatisfied_requirement".into(),
                            message: format!("{} requires {requirement}", slot.id),
                        });
                    }
                }
            }
        }
    }

    let expected_profiles = expected_profiles(caps, &env);
    let actual_profiles: Vec<String> = env
        .get("COMPOSE_PROFILES")
        .map(|value| {
            value
                .split(',')
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let mut actual_sorted = actual_profiles.clone();
    actual_sorted.sort();
    actual_sorted.dedup();
    if actual_sorted != expected_profiles {
        issues.push(Issue {
            level: Level::Warn,
            code: "profiles_mismatch".into(),
            message: format!(
                "COMPOSE_PROFILES={} differs from the value derived from capabilities ({})",
                if actual_sorted.is_empty() {
                    "<empty>".to_string()
                } else {
                    actual_sorted.join(",")
                },
                if expected_profiles.is_empty() {
                    "<empty>".to_string()
                } else {
                    expected_profiles.join(",")
                }
            ),
        });
    }

    DoctorReport::from_issues(issues)
}

fn slot_active(slot: &Slot, raw: &str) -> bool {
    match slot.kind.as_str() {
        "toggle" => raw == "true",
        _ => !matches!(raw, "" | "false" | "none" | "0"),
    }
}

fn requirement_satisfied(
    caps: &Capabilities,
    env: &BTreeMap<String, String>,
    requirement: &str,
) -> bool {
    let (slot_id, expected) = match requirement.split_once('=') {
        Some((id, value)) => (id, Some(value)),
        None => (requirement, None),
    };
    let Some(slot) = caps.slot(slot_id) else {
        return false;
    };
    let Some(raw) = env.get(&slot.env_key) else {
        return false;
    };
    match expected {
        Some(value) => raw == value,
        None => match slot.kind.as_str() {
            "toggle" => raw == "true",
            _ => !matches!(raw.as_str(), "" | "false" | "none" | "0"),
        },
    }
}

fn expected_profiles(caps: &Capabilities, env: &BTreeMap<String, String>) -> Vec<String> {
    let mut profiles = Vec::new();
    for slot in &caps.slots {
        let Some(raw) = env.get(&slot.env_key) else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        if let Some(Some(profile)) = slot.profiles_by_choice.get(raw) {
            profiles.push(profile.clone());
        }
        if raw == "true" {
            if let Some(profile) = &slot.compose_profile {
                profiles.push(profile.clone());
            }
        }
    }
    profiles.sort();
    profiles.dedup();
    profiles
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capabilities::Capabilities;
    use crate::init::prepare_init;

    fn caps() -> Capabilities {
        Capabilities::load().unwrap()
    }

    #[test]
    fn lite_init_output_is_healthy() {
        let out = prepare_init(&caps(), "lite", None).unwrap();
        let report = diagnose(&caps(), &out.env_contents);
        assert!(report.ok, "unexpected issues: {:?}", report.issues);
        assert!(
            !report.issues.iter().any(|i| i.level == Level::Error),
            "{:?}",
            report.issues
        );
    }

    #[test]
    fn standard_init_output_is_healthy() {
        let out = prepare_init(&caps(), "standard", None).unwrap();
        let report = diagnose(&caps(), &out.env_contents);
        assert!(report.ok, "unexpected issues: {:?}", report.issues);
    }

    #[test]
    fn detects_placeholders_and_missing_secrets() {
        let report = diagnose(
            &caps(),
            "NODE_ENV=production\nPOSTGRES_PASSWORD=replace_with_strong_postgres_password\n",
        );
        assert!(!report.ok);
        assert!(report.issues.iter().any(|i| i.code == "placeholder"));
        assert!(report.issues.iter().any(|i| i.code == "missing_secret"));
    }

    #[test]
    fn detects_unsatisfied_requires() {
        let text = prepare_init(&caps(), "standard", None)
            .unwrap()
            .env_contents
            .replace("AI_PROVIDER=openai-compatible\n", "");
        let report = diagnose(&caps(), &text);
        assert!(
            report
                .issues
                .iter()
                .any(|i| i.code == "unsatisfied_requirement"),
            "{:?}",
            report.issues
        );
    }

    #[test]
    fn detects_profile_mismatch() {
        let text = prepare_init(&caps(), "lite", None)
            .unwrap()
            .env_contents
            .replace("COMPOSE_PROFILES=\n", "COMPOSE_PROFILES=lightrag\n");
        let report = diagnose(&caps(), &text);
        assert!(report.issues.iter().any(|i| i.code == "profiles_mismatch"));
    }
}
