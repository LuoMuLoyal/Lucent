use serde::Serialize;
use serde_json::Value;
use std::ffi::OsString;
use std::process::ExitCode;
use std::sync::Mutex;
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

static GLOBAL_FORMAT: Mutex<Option<OutputFormat>> = Mutex::new(None);
static JQ_EXPR: Mutex<Option<String>> = Mutex::new(None);
static TEMPLATE_EXPR: Mutex<Option<String>> = Mutex::new(None);
static VERBOSE: AtomicBool = AtomicBool::new(false);
static NO_INPUT: AtomicBool = AtomicBool::new(false);

pub fn set_global_format(format: Option<OutputFormat>) {
    if let Ok(mut guard) = GLOBAL_FORMAT.lock() {
        *guard = format;
    }
}

pub fn global_format() -> Option<OutputFormat> {
    GLOBAL_FORMAT.lock().ok().and_then(|guard| *guard)
}

pub fn set_jq(expression: String) {
    if let Ok(mut guard) = JQ_EXPR.lock() {
        *guard = Some(expression);
    }
}

pub fn set_template(template: String) {
    if let Ok(mut guard) = TEMPLATE_EXPR.lock() {
        *guard = Some(template);
    }
}

fn current_query() -> (Option<String>, Option<String>) {
    let jq = JQ_EXPR.lock().ok().and_then(|guard| guard.clone());
    let template = TEMPLATE_EXPR.lock().ok().and_then(|guard| guard.clone());
    (jq, template)
}

pub fn query_conflict() -> bool {
    let (jq, template) = current_query();
    jq.is_some() && template.is_some()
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
    let value =
        serde_json::to_value(value).map_err(|e| format!("failed to serialize output: {e}"))?;
    let (jq, template) = current_query();
    if jq.is_some() && template.is_some() {
        return Err("--jq and --template cannot be combined".into());
    }
    if let Some(template) = template {
        let rendered = crate::lucent::query::apply_template(&value, &template)?;
        print!("{rendered}");
        if !rendered.ends_with('\n') && !rendered.is_empty() {
            println!();
        }
        return Ok(());
    }
    if let Some(expression) = jq {
        let values = crate::lucent::query::apply_jq(&value, &expression)?;
        print!("{}", crate::lucent::query::format_jq_values(&values));
        return Ok(());
    }
    match format {
        MachineFormat::Json => println!(
            "{}",
            serde_json::to_string_pretty(&value)
                .map_err(|e| format!("failed to serialize output: {e}"))?
        ),
        MachineFormat::Yaml => print!("{}", to_yaml(&value)),
    }
    Ok(())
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
