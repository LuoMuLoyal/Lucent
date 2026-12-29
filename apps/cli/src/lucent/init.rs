use crate::lucent::output;
use axum::Router;
use axum::extract::{Form, State};
use axum::response::Html;
use axum::routing::{get, post};
use clap::Parser;
use cli_core::capabilities::Capabilities;
use cli_core::init::{prepare_init, prepare_init_values, write_env};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;
use tokio::sync::oneshot;

const STYLE: &str = r#"
/*
 * Apple-style tokens and components for web output.
 * Values marked as suggestions are the skill's own; references/tokens.md lists every value and its source.
 * scripts/contrast.mjs checks the text pairs and the token table against this file.
 * In a single-file artifact, paste this whole stylesheet inside one <style> tag.
 */

/* ---------- Tokens: modo claro (padrão) ---------- */
:root {
  color-scheme: light dark;

  /* Fundos semânticos */
  --bg: #ffffff;                    /* systemBackground */
  --bg-2: #f2f2f7;                  /* secondarySystemBackground */
  --bg-grouped: #f2f2f7;            /* systemGroupedBackground */
  --bg-cell: #ffffff;               /* secondarySystemGroupedBackground */
  --bg-elevated: #f2f2f7;           /* usado quando materiais são desligados */

  /* Textos */
  --label: #000000;
  --label-2: rgba(60, 60, 67, 0.73);
  --label-3: rgba(60, 60, 67, 0.3);
  --label-4: rgba(60, 60, 67, 0.18);
  --placeholder: rgba(60, 60, 67, 0.76);
  --separator: rgba(60, 60, 67, 0.29);

  /* Preenchimentos */
  --fill: rgba(120, 120, 128, 0.2);
  --fill-2: rgba(120, 120, 128, 0.12);
  --switch-off: #e9e9eb;
  --segment-selected: #ffffff;
  --segment-track: rgba(118, 118, 128, 0.12);

  /* Cores de sistema */
  --accent: #007aff;
  --accent-fill: #0071ec;   /* fundo de botão prominente com texto branco (>= 4,5:1) */
  --accent-text: #0062ce;   /* texto azul sobre claro e tinted (>= 4,5:1) */
  --red: #ff3b30;
  --green: #34c759;
  --orange: #ff9500;
  --gray: #8e8e93;

  /* Materiais Liquid Glass (aproximação) */
  --glass-bg: rgba(255, 255, 255, 0.55);
  --glass-border: rgba(255, 255, 255, 0.6);
  --glass-highlight: rgba(255, 255, 255, 0.7);

  /* Raios e espaçamento */
  --radius-sm: 10px;
  --radius-md: 14px;
  --radius-lg: 22px;
  --radius-pill: 999px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;

  /* Tipografia (tamanho padrão do iOS, em rem) */
  --font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-serif: ui-serif, "New York", Georgia, serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --text-large-title: 2.125rem;     /* 34 pt */
  --text-title-1: 1.75rem;          /* 28 pt */
  --text-title-2: 1.375rem;         /* 22 pt */
  --text-title-3: 1.25rem;          /* 20 pt */
  --text-headline: 1.0625rem;       /* 17 pt, semibold */
  --text-body: 1.0625rem;           /* 17 pt */
  --text-callout: 1rem;             /* 16 pt */
  --text-subhead: 0.9375rem;        /* 15 pt */
  --text-footnote: 0.8125rem;       /* 13 pt */
  --text-caption-1: 0.75rem;        /* 12 pt */
  --text-caption-2: 0.6875rem;      /* 11 pt */

  /* Movimento */
  --ease-sheet: cubic-bezier(0.32, 0.72, 0, 1);
  --dur-base: 0.35s;
  --dur-fast: 0.15s;
}

/* ---------- Tokens: modo escuro (automático) ---------- */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #000000;
    --bg-2: #1c1c1e;
    --bg-grouped: #000000;
    --bg-cell: #1c1c1e;
    --bg-elevated: #1c1c1e;
    --label: #ffffff;
    --label-2: rgba(235, 235, 245, 0.6);
    --label-3: rgba(235, 235, 245, 0.3);
    --label-4: rgba(235, 235, 245, 0.16);
    --placeholder: rgba(235, 235, 245, 0.6);
    --separator: rgba(84, 84, 88, 0.6);
    --fill: rgba(120, 120, 128, 0.36);
    --fill-2: rgba(120, 120, 128, 0.24);
    --switch-off: #39393d;
    --segment-selected: #636366;
    --segment-track: rgba(118, 118, 128, 0.24);
    --accent: #0a84ff;
    --accent-fill: #0974df;
    --accent-text: #3f9eff;
    --red: #ff453a;
    --green: #30d158;
    --orange: #ff9f0a;
    --gray: #8e8e93;
    --glass-bg: rgba(30, 30, 32, 0.55);
    --glass-border: rgba(255, 255, 255, 0.12);
    --glass-highlight: rgba(255, 255, 255, 0.12);
  }
}

*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; font-size: 100%; }
body {
  margin: 0;
  min-height: 100vh;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: max(env(safe-area-inset-top), var(--space-6)) var(--space-4) max(env(safe-area-inset-bottom), var(--space-6));
  font-family: var(--font);
  font-size: var(--text-body);
  line-height: 22px;
  color: var(--label);
  background: var(--bg-grouped);
  -webkit-font-smoothing: antialiased;
}
main { width: min(100%, 420px); }
.t-title-1 { margin: 0 0 var(--space-5); font-size: var(--text-title-1); line-height: 34px; font-weight: 600; letter-spacing: -0.02em; }
.t-title-2 { margin: 0; font-size: var(--text-title-2); line-height: 28px; font-weight: 600; letter-spacing: -0.015em; }
.t-footnote { margin: var(--space-2) 0 0; font-size: var(--text-footnote); line-height: 18px; color: var(--label-2); }
.card { background: var(--bg-cell); border-radius: var(--radius-lg); padding: var(--space-5); }
.card form { display: grid; gap: var(--space-5); }
.fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
.fieldset legend { padding: 0 0 var(--space-2); font-size: var(--text-footnote); line-height: 18px; color: var(--label-2); }
.segmented {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: 9px;
  background: var(--segment-track);
}
.segmented input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.segmented label {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 0 var(--space-3);
  border-radius: 7px;
  font-size: var(--text-subhead);
  line-height: 20px;
  font-weight: 500;
  color: var(--label);
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast) ease-out, box-shadow var(--dur-fast) ease-out;
}
.segmented label::before { content: ""; position: absolute; inset: -2px 0; }
.segmented input:checked + label {
  background: var(--segment-selected);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12), 0 3px 8px rgba(0, 0, 0, 0.06);
}
.segmented input:focus-visible + label { outline: 3px solid var(--accent); outline-offset: 2px; }
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 44px;
  padding: 0 var(--space-5);
  border: 0;
  border-radius: var(--radius-md);
  font: 600 var(--text-headline) / 1 var(--font);
  text-decoration: none;
  cursor: pointer;
  transition: transform var(--dur-fast) ease-out, opacity var(--dur-fast) ease-out;
}
.btn:active { transform: scale(0.98); opacity: 0.85; }
.btn--prominent { background: var(--accent-fill); color: #ffffff; }
.btn--tinted { background: var(--fill-2); color: var(--accent-text); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
.result { text-align: center; }
.result .badge {
  width: 56px;
  height: 56px;
  margin: 0 auto var(--space-4);
  display: grid;
  place-items: center;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--green) 18%, transparent);
  color: var(--green);
}
.result svg { width: 28px; height: 28px; stroke: currentColor; stroke-width: 2.5; fill: none; stroke-linecap: round; stroke-linejoin: round; }
.result .path { margin-top: var(--space-3); font-family: var(--font-mono); font-size: var(--text-footnote); line-height: 18px; color: var(--label-2); word-break: break-all; }
.result .actions { margin-top: var(--space-5); }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0.01ms !important; }
}
@media (prefers-contrast: more) {
  :root:not([data-theme="dark"]) { --label-2: rgba(60, 60, 67, 0.8); --separator: rgba(60, 60, 67, 0.7); }
}
@media (prefers-contrast: more) and (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { --label-2: rgba(235, 235, 245, 0.8); --separator: rgba(84, 84, 88, 0.5); }
}
"#;

#[derive(Debug, Parser)]
#[command(
    name = "lucent init",
    about = "Generate a Lucent self-hosting .env configuration"
)]
struct InitArgs {
    /// Preset: lite / standard / full
    #[arg(long, value_name = "ID")]
    preset: Option<String>,

    /// Non-interactive: use lite when --preset is omitted and skip confirmation
    #[arg(long)]
    yes: bool,

    /// Output file path
    #[arg(long, value_name = "PATH", default_value = ".env")]
    output: PathBuf,

    /// Serve a temporary web form (defaults to 0.0.0.0 for external access)
    #[arg(long)]
    web: bool,

    /// --web bind address (default 0.0.0.0; pass 127.0.0.1 for loopback only)
    #[arg(long, default_value = "0.0.0.0")]
    host: String,

    /// --web bind port (default 0 lets the OS pick a free port)
    #[arg(long, default_value_t = 0)]
    port: u16,

    /// Show what would be written and run checks without writing .env or starting containers
    #[arg(long)]
    dry_run: bool,

    /// Run `docker compose up -d` after writing .env
    #[arg(long)]
    up: bool,

    /// Print the result as JSON
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = InitArgs::parse_from(
        std::iter::once(OsString::from("lucent init")).chain(args.iter().cloned()),
    );
    let cli_json = output::has_json_flag(args);
    let web = parsed.web;
    let json_flag = parsed.json;
    let result = if web {
        if json_flag {
            Err("--web cannot be combined with --json".to_string())
        } else {
            run_web(parsed)
        }
    } else {
        execute(parsed)
    };
    output::finish("lucent init", cli_json, result)
}

fn execute(args: InitArgs) -> Result<(), String> {
    let caps =
        Capabilities::load().map_err(|e| format!("failed to load capabilities.json: {e}"))?;
    let existing = std::fs::read_to_string(&args.output).ok();

    let init_output = match args.preset.clone() {
        Some(id) => prepare_init(&caps, &id, existing.as_deref()).map_err(|e| e.to_string())?,
        None if args.yes => {
            prepare_init(&caps, "lite", existing.as_deref()).map_err(|e| e.to_string())?
        }
        None => {
            if args.json {
                return Err("--json requires --preset or --yes".into());
            }
            match prompt_selection(&caps)? {
                PresetChoice::Preset(id) => {
                    prepare_init(&caps, &id, existing.as_deref()).map_err(|e| e.to_string())?
                }
                PresetChoice::Custom => {
                    let (values, extra_env) = prompt_custom(&caps)?;
                    prepare_init_values(
                        &caps,
                        "custom",
                        &values,
                        &[],
                        &extra_env,
                        existing.as_deref(),
                    )
                    .map_err(|e| e.to_string())?
                }
            }
        }
    };

    if !args.yes && !args.dry_run {
        let confirmed = inquire::Confirm::new(&format!(
            "Write {} to {} (COMPOSE_PROFILES={})?",
            init_output.preset_id,
            args.output.display(),
            profile_summary(&init_output.compose_profiles)
        ))
        .with_default(true)
        .prompt()
        .map_err(|e| format!("confirmation failed: {e}"))?;
        if !confirmed {
            println!("Cancelled.");
            return Ok(());
        }
    }

    if !args.dry_run {
        write_env(&args.output, &init_output).map_err(|e| e.to_string())?;
    }
    let checks = environment_checks();
    print_result(&args.output, &init_output, args.json, args.dry_run, &checks)?;
    if !args.dry_run {
        let should_prompt = !args.yes && !args.json && !output::no_input();
        let start = if args.up {
            true
        } else if should_prompt {
            inquire::Confirm::new("Run `docker compose up -d` now?")
                .with_default(false)
                .prompt()
                .map_err(|e| format!("confirmation failed: {e}"))?
        } else {
            false
        };
        if start {
            run_docker_compose(&args.output)?;
        }
    }
    Ok(())
}

#[derive(Serialize)]
struct Checks {
    busy_ports: Vec<u16>,
    available_memory_gib: Option<f64>,
    warnings: Vec<String>,
}

fn environment_checks() -> Checks {
    let busy_ports: Vec<u16> = [3000u16, 5432, 6379]
        .into_iter()
        .filter(|port| std::net::TcpListener::bind(("127.0.0.1", *port)).is_err())
        .collect();
    let available_memory_gib =
        available_memory_bytes().map(|bytes| bytes as f64 / (1024.0 * 1024.0 * 1024.0));
    let mut warnings = Vec::new();
    for port in &busy_ports {
        warnings.push(format!("port {port} is already in use"));
    }
    if let Some(gib) = available_memory_gib
        && gib < 2.0
    {
        warnings.push(format!(
            "only {gib:.1} GiB memory available (2.0 GiB recommended)"
        ));
    }
    Checks {
        busy_ports,
        available_memory_gib,
        warnings,
    }
}

#[cfg(target_os = "linux")]
fn available_memory_bytes() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/meminfo").ok()?;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("MemAvailable:") {
            let kb: u64 = rest.trim().trim_end_matches(" kB").trim().parse().ok()?;
            return Some(kb * 1024);
        }
    }
    None
}

#[cfg(windows)]
fn available_memory_bytes() -> Option<u64> {
    #[repr(C)]
    struct MemoryStatusEx {
        length: u32,
        memory_load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page_file: u64,
        avail_page_file: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended_virtual: u64,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }
    let mut status = MemoryStatusEx {
        length: std::mem::size_of::<MemoryStatusEx>() as u32,
        memory_load: 0,
        total_phys: 0,
        avail_phys: 0,
        total_page_file: 0,
        avail_page_file: 0,
        total_virtual: 0,
        avail_virtual: 0,
        avail_extended_virtual: 0,
    };
    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok != 0 {
        Some(status.avail_phys)
    } else {
        None
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
fn available_memory_bytes() -> Option<u64> {
    None
}

fn run_docker_compose(env_file: &std::path::Path) -> Result<(), String> {
    let status = std::process::Command::new("docker")
        .arg("compose")
        .arg("--env-file")
        .arg(env_file)
        .args(["up", "-d"])
        .status()
        .map_err(|e| format!("failed to run `docker compose up -d`: {e}"))?;
    if !status.success() {
        return Err(format!("`docker compose up -d` exited with {status}"));
    }
    println!("Started containers with `docker compose up -d`.");
    Ok(())
}

fn print_result(
    path: &std::path::Path,
    init_output: &cli_core::init::InitOutput,
    as_json: bool,
    dry_run: bool,
    checks: &Checks,
) -> Result<(), String> {
    if let Some(format) = output::machine(as_json) {
        output::print_machine(
            format,
            &serde_json::json!({
                "path": path.display().to_string(),
                "preset": init_output.preset_id,
                "composeProfiles": init_output.compose_profiles,
                "changed": init_output.changed,
                "dryRun": dry_run,
                "checks": checks,
            }),
        )?;
        return Ok(());
    }
    if dry_run {
        println!(
            "Would write {} (preset={}, COMPOSE_PROFILES={})",
            path.display(),
            init_output.preset_id,
            profile_summary(&init_output.compose_profiles)
        );
    } else if init_output.changed {
        println!(
            "Wrote {} (preset={}, COMPOSE_PROFILES={})",
            path.display(),
            init_output.preset_id,
            profile_summary(&init_output.compose_profiles)
        );
    } else {
        println!("{} is already up to date.", path.display());
    }
    if let Some(gib) = checks.available_memory_gib {
        println!("Memory available: {gib:.1} GiB");
    }
    for warning in &checks.warnings {
        println!("WARN {warning}");
    }
    Ok(())
}

fn profile_summary(profiles: &[String]) -> String {
    if profiles.is_empty() {
        "<empty>".to_string()
    } else {
        profiles.join(",")
    }
}

enum PresetChoice {
    Preset(String),
    Custom,
}

fn prompt_selection(caps: &Capabilities) -> Result<PresetChoice, String> {
    let mut labels: Vec<String> = caps
        .presets
        .iter()
        .map(|p| format!("{} — {}", p.id, p.label))
        .collect();
    labels.push("Customize...".to_string());
    let choice = inquire::Select::new("Select a self-hosting preset or customize", labels)
        .prompt()
        .map_err(|e| format!("preset selection failed: {e}"))?;
    if choice == "Customize..." {
        return Ok(PresetChoice::Custom);
    }
    Ok(PresetChoice::Preset(
        choice
            .split_once(" — ")
            .map(|(id, _)| id.to_string())
            .unwrap_or(choice),
    ))
}

fn prompt_custom(
    caps: &Capabilities,
) -> Result<(BTreeMap<String, serde_json::Value>, Vec<(String, String)>), String> {
    let lite = caps
        .preset("lite")
        .ok_or_else(|| "capabilities.json has no lite preset".to_string())?;
    let mut values = lite.values.clone();

    let storage_choices = vec!["local", "s3"];
    let current_storage = values
        .get("storage")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("local");
    let storage_cursor = if current_storage == "s3" { 1 } else { 0 };
    let storage = inquire::Select::new(
        "Object storage (s3 adds the rustfs profile)",
        storage_choices,
    )
    .with_starting_cursor(storage_cursor)
    .prompt()
    .map_err(|e| format!("storage selection failed: {e}"))?;
    values.insert("storage".into(), serde_json::json!(storage));

    let ai_slot = caps
        .slot("ai")
        .ok_or_else(|| "capabilities.json has no ai slot".to_string())?;
    let ai_choices = ai_slot.choices.clone().unwrap_or_default();
    let ai_labels: Vec<String> = ai_choices
        .iter()
        .map(|choice| {
            if choice.is_empty() {
                "(disabled)".to_string()
            } else {
                choice.clone()
            }
        })
        .collect();
    let current_ai = values
        .get("ai")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("");
    let ai_cursor = ai_choices
        .iter()
        .position(|choice| choice == current_ai)
        .unwrap_or(0);
    let ai_label = inquire::Select::new("AI provider (operator roles)", ai_labels.clone())
        .with_starting_cursor(ai_cursor)
        .prompt()
        .map_err(|e| format!("AI provider selection failed: {e}"))?;
    let ai_index = ai_labels
        .iter()
        .position(|label| *label == ai_label)
        .unwrap_or(0);
    let ai = ai_choices.get(ai_index).cloned().unwrap_or_default();
    let ai_enabled = !ai.is_empty();
    values.insert("ai".into(), serde_json::json!(ai));

    for (slot_id, question) in [
        ("lightrag", "Enable LightRAG retrieval?"),
        ("semantica", "Enable Semantica ontology graph?"),
        ("hypergraph", "Enable Hypergraph Bolt?"),
        ("mem0", "Enable Mem0 memory?"),
    ] {
        let default = values
            .get(slot_id)
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false);
        let answer = inquire::Confirm::new(question)
            .with_default(default)
            .prompt()
            .map_err(|e| format!("{slot_id} selection failed: {e}"))?;
        values.insert(slot_id.into(), serde_json::json!(answer));
    }
    if values.get("lightrag").and_then(serde_json::Value::as_bool) == Some(true) && !ai_enabled {
        return Err("LightRAG requires an AI provider; re-run and select one".into());
    }

    let proxy_choices = caps
        .slot("reverse_proxy")
        .and_then(|slot| slot.choices.clone())
        .unwrap_or_else(|| {
            vec![
                "none".to_string(),
                "caddy".to_string(),
                "traefik".to_string(),
                "nginx".to_string(),
            ]
        });
    let current_proxy = values
        .get("reverse_proxy")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("none");
    let proxy_cursor = proxy_choices
        .iter()
        .position(|choice| choice == current_proxy)
        .unwrap_or(0);
    let proxy = inquire::Select::new("Reverse proxy (adds its compose profile)", proxy_choices)
        .with_starting_cursor(proxy_cursor)
        .prompt()
        .map_err(|e| format!("reverse proxy selection failed: {e}"))?;
    values.insert("reverse_proxy".into(), serde_json::json!(proxy));

    let mut extra_env = Vec::new();
    if ai_enabled {
        let key = inquire::Text::new(
            "AI API key (optional, sets AI_CHAT_API_KEY; leave blank to configure later)",
        )
        .prompt()
        .map_err(|e| format!("AI key prompt failed: {e}"))?;
        let key = key.trim().to_string();
        if !key.is_empty() {
            extra_env.push(("AI_CHAT_API_KEY".to_string(), key));
        }
    }
    Ok((values, extra_env))
}

#[derive(Clone)]
struct WebState {
    output: PathBuf,
    shutdown: Arc<tokio::sync::Mutex<Option<oneshot::Sender<()>>>>,
}

#[derive(Debug, Deserialize)]
struct WebForm {
    preset: String,
}

fn run_web(args: InitArgs) -> Result<(), String> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("failed to create async runtime: {e}"))?;
    runtime.block_on(async move {
        let listener = tokio::net::TcpListener::bind((args.host.as_str(), args.port))
            .await
            .map_err(|e| format!("failed to bind {}:{}: {e}", args.host, args.port))?;
        let addr = listener
            .local_addr()
            .map_err(|e| format!("failed to read listener address: {e}"))?;
        let port = addr.port();
        let (tx, rx) = oneshot::channel::<()>();
        let state = WebState {
            output: args.output.clone(),
            shutdown: Arc::new(tokio::sync::Mutex::new(Some(tx))),
        };
        let app = Router::new()
            .route("/", get(render_form))
            .route("/generate", post(handle_generate))
            .with_state(state);
        let display_host = if matches!(args.host.as_str(), "0.0.0.0" | "::") {
            "127.0.0.1"
        } else {
            args.host.as_str()
        };
        println!(
            "lucent init --web listening on http://{display_host}:{port}/ (bound {}:{port}; for a cloud server use the server address and allow the port; exits after writing)",
            args.host
        );
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            })
            .await
            .map_err(|e| format!("web form server failed: {e}"))
    })
}

fn page(body: &str) -> Html<String> {
    Html(format!(
        r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Lucent Setup</title>
<style>{STYLE}</style>
</head>
<body>{body}</body>
</html>"#
    ))
}

async fn render_form() -> Html<String> {
    let caps = match Capabilities::load() {
        Ok(caps) => caps,
        Err(err) => {
            return page(&format!(
                r#"<main class="card result"><h1 class="t-title-2">Failed to load presets</h1><p class="t-footnote">{}</p></main>"#,
                html_escape(&err.to_string())
            ));
        }
    };
    let mut segments = String::new();
    for (index, preset) in caps.presets.iter().enumerate() {
        let id = html_escape(&preset.id);
        let label = html_escape(&preset.label);
        let checked = if index == 0 { " checked" } else { "" };
        segments.push_str(&format!(
            r#"<input type="radio" id="preset-{id}" name="preset" value="{id}"{checked}><label for="preset-{id}">{label}</label>"#
        ));
    }
    let body = format!(
        r#"<main>
<h1 class="t-title-1">Set up Lucent</h1>
<div class="card">
<form method="post" action="/generate">
<fieldset class="fieldset">
<legend>Preset</legend>
<div class="segmented" role="radiogroup" aria-label="Preset">{segments}</div>
</fieldset>
<button class="btn btn--prominent" type="submit">Generate .env</button>
</form>
</div>
</main>"#
    );
    page(&body)
}

async fn handle_generate(State(state): State<WebState>, Form(form): Form<WebForm>) -> Html<String> {
    let caps = match Capabilities::load() {
        Ok(caps) => caps,
        Err(err) => {
            return page(&format!(
                r#"<main class="card result"><h1 class="t-title-2">Failed to load presets</h1><p class="t-footnote">{}</p></main>"#,
                html_escape(&err.to_string())
            ));
        }
    };
    let existing = std::fs::read_to_string(&state.output).ok();
    let output = match prepare_init(&caps, &form.preset, existing.as_deref()) {
        Ok(output) => output,
        Err(err) => {
            return page(&format!(
                r#"<main class="card result"><h1 class="t-title-2">Couldn't generate</h1><p class="t-footnote">{}</p><p class="actions"><a class="btn btn--tinted" href="/">Back</a></p></main>"#,
                html_escape(&err.to_string())
            ));
        }
    };
    if let Err(err) = write_env(&state.output, &output) {
        return page(&format!(
            r#"<main class="card result"><h1 class="t-title-2">Write failed</h1><p class="t-footnote">{}</p><p class="actions"><a class="btn btn--tinted" href="/">Back</a></p></main>"#,
            html_escape(&err.to_string())
        ));
    }
    let path = html_escape(&state.output.display().to_string());
    let profiles = html_escape(&profile_summary(&output.compose_profiles));
    if let Some(tx) = state.shutdown.lock().await.take() {
        let _ = tx.send(());
    }
    page(&format!(
        r#"<main class="card result">
<div class="badge" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
<h1 class="t-title-2">Generated .env</h1>
<p class="path">{path}</p>
<p class="t-footnote">{profiles}</p>
</main>"#
    ))
}

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <InitArgs as CommandFactory>::command().name("init")
}
