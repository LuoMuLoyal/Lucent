use axum::Router;
use axum::extract::{Form, State};
use axum::response::Html;
use axum::routing::{get, post};
use clap::Parser;
use cli_core::capabilities::Capabilities;
use cli_core::init::{prepare_init, write_env};
use serde::Deserialize;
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
#[command(name = "lucent init", about = "生成 Lucent 自托管 .env 配置")]
struct InitArgs {
    /// 预设：lite / standard / full
    #[arg(long, value_name = "ID")]
    preset: Option<String>,

    /// 非交互：未指定 --preset 时使用 lite，且跳过确认
    #[arg(long)]
    yes: bool,

    /// 输出文件路径
    #[arg(long, value_name = "PATH", default_value = ".env")]
    output: PathBuf,

    /// 启动临时 Web 表单（默认监听 0.0.0.0，可被外部访问）
    #[arg(long)]
    web: bool,

    /// --web 监听地址（默认 0.0.0.0；仅本机可传 127.0.0.1）
    #[arg(long, default_value = "0.0.0.0")]
    host: String,

    /// --web 监听端口（默认 0，由系统选择空闲端口）
    #[arg(long, default_value_t = 0)]
    port: u16,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = InitArgs::parse_from(
        std::iter::once(OsString::from("lucent init")).chain(args.iter().cloned()),
    );
    let result = if parsed.web {
        run_web(parsed)
    } else {
        execute(parsed)
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent init: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: InitArgs) -> Result<(), String> {
    let caps = Capabilities::load().map_err(|e| format!("读取 capabilities.json 失败: {e}"))?;

    let preset_id = match args.preset {
        Some(id) => id,
        None if args.yes => "lite".to_string(),
        None => prompt_preset(&caps)?,
    };

    let existing = std::fs::read_to_string(&args.output).ok();
    let output = prepare_init(&caps, &preset_id, existing.as_deref()).map_err(|e| e.to_string())?;

    if !args.yes {
        let confirmed = inquire::Confirm::new(&format!(
            "将 {} 写入 {}（COMPOSE_PROFILES={}）？",
            output.preset_id,
            args.output.display(),
            profile_summary(&output.compose_profiles)
        ))
        .with_default(true)
        .prompt()
        .map_err(|e| format!("交互确认失败: {e}"))?;
        if !confirmed {
            println!("已取消。");
            return Ok(());
        }
    }

    write_env(&args.output, &output).map_err(|e| e.to_string())?;
    print_result(&args.output, &output);
    Ok(())
}

fn print_result(path: &std::path::Path, output: &cli_core::init::InitOutput) {
    if output.changed {
        println!(
            "已写入 {}（preset={}, COMPOSE_PROFILES={}）",
            path.display(),
            output.preset_id,
            profile_summary(&output.compose_profiles)
        );
    } else {
        println!("{} 已是最新，无需改动。", path.display());
    }
}

fn profile_summary(profiles: &[String]) -> String {
    if profiles.is_empty() {
        "<empty>".to_string()
    } else {
        profiles.join(",")
    }
}

fn prompt_preset(caps: &Capabilities) -> Result<String, String> {
    let labels: Vec<String> = caps
        .presets
        .iter()
        .map(|p| format!("{} — {}", p.id, p.label))
        .collect();
    let choice = inquire::Select::new("选择自托管预设", labels)
        .prompt()
        .map_err(|e| format!("选择预设失败: {e}"))?;
    Ok(choice
        .split_once(" — ")
        .map(|(id, _)| id.to_string())
        .unwrap_or(choice))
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
        .map_err(|e| format!("创建 async runtime 失败: {e}"))?;
    runtime.block_on(async move {
        let listener = tokio::net::TcpListener::bind((args.host.as_str(), args.port))
            .await
            .map_err(|e| format!("绑定 {}:{} 失败: {e}", args.host, args.port))?;
        let addr = listener
            .local_addr()
            .map_err(|e| format!("读取监听地址失败: {e}"))?;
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
            "lucent init --web 已启动: http://{display_host}:{port}/ （监听 {}:{port}，云服务器外部访问请替换为服务器地址并放行该端口；写出后自动退出）",
            args.host
        );
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = rx.await;
            })
            .await
            .map_err(|e| format!("Web 表单服务失败: {e}"))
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
<title>Lucent 初始化</title>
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
                r#"<main class="card result"><h1 class="t-title-2">无法加载预设</h1><p class="t-footnote">{}</p></main>"#,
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
<h1 class="t-title-1">初始化 Lucent</h1>
<div class="card">
<form method="post" action="/generate">
<fieldset class="fieldset">
<legend>预设</legend>
<div class="segmented" role="radiogroup" aria-label="预设">{segments}</div>
</fieldset>
<button class="btn btn--prominent" type="submit">生成 .env</button>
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
                r#"<main class="card result"><h1 class="t-title-2">无法加载预设</h1><p class="t-footnote">{}</p></main>"#,
                html_escape(&err.to_string())
            ));
        }
    };
    let existing = std::fs::read_to_string(&state.output).ok();
    let output = match prepare_init(&caps, &form.preset, existing.as_deref()) {
        Ok(output) => output,
        Err(err) => {
            return page(&format!(
                r#"<main class="card result"><h1 class="t-title-2">无法生成</h1><p class="t-footnote">{}</p><p class="actions"><a class="btn btn--tinted" href="/">返回</a></p></main>"#,
                html_escape(&err.to_string())
            ));
        }
    };
    if let Err(err) = write_env(&state.output, &output) {
        return page(&format!(
            r#"<main class="card result"><h1 class="t-title-2">写入失败</h1><p class="t-footnote">{}</p><p class="actions"><a class="btn btn--tinted" href="/">返回</a></p></main>"#,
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
<h1 class="t-title-2">已生成 .env</h1>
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
