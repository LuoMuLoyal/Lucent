//! `lucent doctor`: pure checks over a generated `.env` and the capability catalog.

use crate::capabilities::{Capabilities, Slot};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RepairResult {
    pub contents: String,
    pub changes: Vec<String>,
}

/// Repair what can be fixed safely: missing/placeholder secrets are regenerated
/// (existing values are preserved) and `COMPOSE_PROFILES` is recomputed from the
/// capability catalog. Other issues need user input and are left untouched.
pub fn repair_env(caps: &Capabilities, env_text: &str) -> RepairResult {
    let mut lines: Vec<String> = env_text.lines().map(str::to_string).collect();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut changes = Vec::new();
    for line in &mut lines {
        let replacement = {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                None
            } else if let Some((key, value)) = trimmed.split_once('=') {
                let key = key.trim();
                let value = value.trim();
                if SECRET_KEYS.contains(&key) {
                    Some((
                        key.to_string(),
                        value.is_empty() || value.contains("replace_with_strong_"),
                    ))
                } else {
                    None
                }
            } else {
                None
            }
        };
        if let Some((key, needs_secret)) = replacement {
            seen.insert(key.clone());
            if needs_secret {
                let secret = crate::init::generate_secret();
                *line = format!("{key}={secret}");
                changes.push(format!("{key} regenerated"));
            }
        }
    }
    for key in SECRET_KEYS {
        if !seen.contains(*key) {
            let secret = crate::init::generate_secret();
            lines.push(format!("{key}={secret}"));
            changes.push(format!("{key} added"));
        }
    }

    let joined = format!("{}\n", lines.join("\n"));
    let env = parse_env(&joined);
    let expected = expected_profiles(caps, &env);
    let mut actual: Vec<String> = env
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
    actual.sort();
    actual.dedup();
    if actual != expected {
        let value = expected.join(",");
        let mut replaced = false;
        for line in &mut lines {
            let is_profile = line
                .trim()
                .split_once('=')
                .map(|(key, _)| key.trim() == "COMPOSE_PROFILES")
                .unwrap_or(false);
            if is_profile {
                *line = format!("COMPOSE_PROFILES={value}");
                replaced = true;
                break;
            }
        }
        if !replaced {
            lines.push(format!("COMPOSE_PROFILES={value}"));
        }
        changes.push("COMPOSE_PROFILES updated".into());
    }
    let contents = format!("{}\n", lines.join("\n"));
    RepairResult { contents, changes }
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
    fn repair_env_fixes_secrets_and_profiles() {
        let caps = caps();
        let out = crate::init::prepare_init(&caps, "lite", None).unwrap();
        let broken = out
            .env_contents
            .replace(
                "JWT_ACCESS_SECRET=",
                "JWT_ACCESS_SECRET=replace_with_strong_jwt\n#JWT_ACCESS_SECRET=",
            )
            .replace("REDIS_PASSWORD=", "REDIS_PASSWORD=\n#REDIS_PASSWORD=")
            .replace("COMPOSE_PROFILES=\n", "COMPOSE_PROFILES=lightrag\n");
        // Keep only the first occurrence of each corrupted key clean by rebuilding lines.
        let mut lines: Vec<String> = Vec::new();
        for line in broken.lines() {
            if line.starts_with('#')
                && (line.contains("JWT_ACCESS_SECRET") || line.contains("REDIS_PASSWORD"))
            {
                continue;
            }
            if line.starts_with("JWT_ACCESS_SECRET=") && !line.contains("replace_with_strong_jwt") {
                continue;
            }
            if line.starts_with("REDIS_PASSWORD=") && line != "REDIS_PASSWORD=" {
                continue;
            }
            lines.push(line.to_string());
        }
        let broken = format!("{}\n", lines.join("\n"));
        let repaired = repair_env(&caps, &broken);
        assert!(
            repaired
                .changes
                .iter()
                .any(|c| c.contains("JWT_ACCESS_SECRET"))
        );
        assert!(
            repaired
                .changes
                .iter()
                .any(|c| c.contains("REDIS_PASSWORD"))
        );
        assert!(
            repaired
                .changes
                .iter()
                .any(|c| c.contains("COMPOSE_PROFILES"))
        );
        let report = diagnose(&caps, &repaired.contents);
        assert!(report.ok, "unexpected issues: {:?}", report.issues);
        assert!(repaired.contents.contains("COMPOSE_PROFILES=\n"));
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
