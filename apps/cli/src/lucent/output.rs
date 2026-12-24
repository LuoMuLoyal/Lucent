use serde::Serialize;
use serde_json::Value;
use std::ffi::OsString;
use std::process::ExitCode;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputFormat {
    Table,
    Json,
    Yaml,
}

impl OutputFormat {
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "table" => Some(Self::Table),
            "json" => Some(Self::Json),
            "yaml" | "yml" => Some(Self::Yaml),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MachineFormat {
    Json,
    Yaml,
}

static GLOBAL_FORMAT: OnceLock<Option<OutputFormat>> = OnceLock::new();
static VERBOSE: AtomicBool = AtomicBool::new(false);
static NO_INPUT: AtomicBool = AtomicBool::new(false);

pub fn set_global_format(format: Option<OutputFormat>) {
    let _ = GLOBAL_FORMAT.set(format);
}

pub fn global_format() -> Option<OutputFormat> {
    GLOBAL_FORMAT.get().copied().flatten()
}

pub fn set_verbose(value: bool) {
    VERBOSE.store(value, Ordering::Relaxed);
}

pub fn verbose() -> bool {
    VERBOSE.load(Ordering::Relaxed)
}

pub fn set_no_input(value: bool) {
    NO_INPUT.store(value, Ordering::Relaxed);
}

pub fn no_input() -> bool {
    NO_INPUT.load(Ordering::Relaxed)
}

pub fn has_json_flag(args: &[OsString]) -> bool {
    args.iter().any(|arg| arg.to_string_lossy() == "--json")
}

/// Effective machine-readable format for a command with its own `--json` flag.
pub fn machine(cli_json: bool) -> Option<MachineFormat> {
    if cli_json {
        return Some(MachineFormat::Json);
    }
    match global_format() {
        Some(OutputFormat::Json) => Some(MachineFormat::Json),
        Some(OutputFormat::Yaml) => Some(MachineFormat::Yaml),
        _ => None,
    }
}

pub fn print_machine<T: Serialize>(format: MachineFormat, value: &T) -> Result<(), String> {
    match format {
        MachineFormat::Json => println!(
            "{}",
            serde_json::to_string_pretty(value)
                .map_err(|e| format!("failed to serialize output: {e}"))?
        ),
        MachineFormat::Yaml => {
            let value = serde_json::to_value(value)
                .map_err(|e| format!("failed to serialize output: {e}"))?;
            print!("{}", to_yaml(&value));
        }
    }
    Ok(())
}

/// Print JSON/YAML when requested, otherwise call the table/text renderer.
pub fn print_or<T: Serialize>(
    cli_json: bool,
    value: &T,
    table: impl FnOnce(),
) -> Result<(), String> {
    if let Some(format) = machine(cli_json) {
        print_machine(format, value)
    } else {
        table();
        Ok(())
    }
}

/// Convert a command result into an exit code, emitting structured errors in machine mode.
pub fn finish(scope: &str, cli_json: bool, result: Result<(), String>) -> ExitCode {
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            if let Some(format) = machine(cli_json) {
                let payload = serde_json::json!({
                    "error": {
                        "scope": scope,
                        "message": message,
                    }
                });
                match format {
                    MachineFormat::Json => {
                        if let Ok(text) = serde_json::to_string_pretty(&payload) {
                            eprintln!("{text}");
                        }
                    }
                    MachineFormat::Yaml => {
                        eprintln!("{}", to_yaml(&payload).trim_end());
                    }
                }
            } else {
                eprintln!("{scope}: {message}");
            }
            ExitCode::FAILURE
        }
    }
}

fn yaml_key(key: &str) -> String {
    let safe = !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
        && !matches!(key.to_ascii_lowercase().as_str(), "true" | "false" | "null");
    if safe {
        key.to_string()
    } else {
        serde_json::to_string(key).unwrap_or_else(|_| format!("{key:?}"))
    }
}

fn yaml_inline(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(value) => value.to_string(),
        Value::Number(value) => value.to_string(),
        Value::String(value) => {
            serde_json::to_string(value).unwrap_or_else(|_| format!("{value:?}"))
        }
        Value::Array(items) if items.is_empty() => "[]".into(),
        Value::Object(map) if map.is_empty() => "{}".into(),
        other => serde_json::to_string(other).unwrap_or_else(|_| "null".into()),
    }
}

fn write_yaml(value: &Value, indent: usize, out: &mut String) {
    let pad = " ".repeat(indent);
    match value {
        Value::Object(map) if !map.is_empty() => {
            for (key, item) in map {
                out.push_str(&pad);
                out.push_str(&yaml_key(key));
                out.push(':');
                match item {
                    Value::Object(child) if !child.is_empty() => {
                        out.push('\n');
                        write_yaml(item, indent + 2, out);
                    }
                    Value::Array(child) if !child.is_empty() => {
                        out.push('\n');
                        write_yaml(item, indent + 2, out);
                    }
                    _ => {
                        out.push(' ');
                        out.push_str(&yaml_inline(item));
                        out.push('\n');
                    }
                }
            }
        }
        Value::Array(items) if !items.is_empty() => {
            for item in items {
                out.push_str(&pad);
                match item {
                    Value::Object(child) if !child.is_empty() => {
                        out.push_str("-\n");
                        write_yaml(item, indent + 2, out);
                    }
                    Value::Array(child) if !child.is_empty() => {
                        out.push_str("-\n");
                        write_yaml(item, indent + 2, out);
                    }
                    _ => {
                        out.push_str("- ");
                        out.push_str(&yaml_inline(item));
                        out.push('\n');
                    }
                }
            }
        }
        _ => {
            out.push_str(&pad);
            out.push_str(&yaml_inline(value));
            out.push('\n');
        }
    }
}

pub fn to_yaml(value: &Value) -> String {
    let mut out = String::new();
    write_yaml(value, 0, &mut out);
    out
}
