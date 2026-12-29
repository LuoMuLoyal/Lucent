use crate::lucent::output;
use crate::lucent::session::{env_token, load_tokens, resolve_profile, resolve_server};
use clap::Parser;
use cli_core::capabilities::Capabilities;
use cli_core::config::Config;
use cli_core::doctor::{DoctorReport, Issue, Level, diagnose, repair_env};
use serde::Serialize;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

#[derive(Debug, Parser)]
#[command(
    name = "lucent doctor",
    about = "Check Lucent configuration and connectivity"
)]
struct DoctorArgs {
    /// Path to the .env file to check
    #[arg(long, value_name = "PATH", default_value = ".env")]
    env_file: PathBuf,

    /// Also check server health and runner connectivity (for example http://127.0.0.1:3000)
    #[arg(long, value_name = "URL")]
    server: Option<String>,

    /// Config profile to inspect
    #[arg(long)]
    profile: Option<String>,

    /// Repair missing/placeholder secrets and COMPOSE_PROFILES in the .env file
    #[arg(long)]
    fix: bool,

    /// Output JSON
    #[arg(long)]
    json: bool,
}

#[derive(Serialize)]
struct Report {
    ok: bool,
    version: String,
    issues: Vec<Issue>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    fixed: Vec<String>,
    auth: AuthCheck,
    #[serde(skip_serializing_if = "Option::is_none")]
    server: Option<ServerCheck>,
    #[serde(skip_serializing_if = "Option::is_none")]
    runners: Option<RunnersCheck>,
}

#[derive(Serialize)]
struct AuthCheck {
    profile: String,
    server: String,
    config_path: String,
    config_exists: bool,
    logged_in: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<String>,
    keyring_ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}

#[derive(Serialize)]
struct ServerCheck {
    url: String,
    ok: bool,
    detail: String,
}

#[derive(Serialize)]
struct RunnersCheck {
    url: String,
    ok: bool,
    total: usize,
    online: usize,
    detail: String,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = DoctorArgs::parse_from(
        std::iter::once(OsString::from("lucent doctor")).chain(args.iter().cloned()),
    );
    finish_error(
        "lucent doctor",
        output::has_json_flag(args),
        execute(parsed),
    )
}

fn finish_error(scope: &str, cli_json: bool, result: Result<bool, String>) -> ExitCode {
    match result {
        Ok(ok) => {
            if ok {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Err(message) => output::finish(scope, cli_json, Err(message)),
    }
}

fn execute(args: DoctorArgs) -> Result<bool, String> {
    let caps =
        Capabilities::load().map_err(|e| format!("failed to load capabilities.json: {e}"))?;
    let mut env_text = std::fs::read_to_string(&args.env_file).ok();
    let mut fixed = Vec::new();
    if args.fix {
        let Some(text) = env_text.as_deref() else {
            return Err(format!(
                "{} does not exist; run `lucent init --preset lite` first",
                args.env_file.display()
            ));
        };
        let repaired = repair_env(&caps, text);
        if !repaired.changes.is_empty() {
            std::fs::write(&args.env_file, &repaired.contents)
                .map_err(|e| format!("failed to write {}: {e}", args.env_file.display()))?;
            fixed = repaired.changes;
            env_text = Some(repaired.contents);
        }
    }
    let report = match env_text {
        Some(text) => diagnose(&caps, &text),
        None => DoctorReport {
            ok: false,
            issues: vec![Issue {
                level: Level::Error,
                code: "env_file_missing".into(),
                message: format!("{} does not exist", args.env_file.display()),
            }],
        },
    };

    let mut issues = report.issues;
    let profile = resolve_profile(args.profile.as_deref());
    let resolved_server = resolve_server(&profile, None);
    let config_path = Config::config_path();
    let config_exists = config_path.exists();
    let mut keyring_ok = true;
    let mut detail = None;
    let mut logged_in = false;
    let mut source = None;
    let mut token = env_token();
    if token.is_some() {
        logged_in = true;
        source = Some("env".into());
    } else {
        match load_tokens(&profile) {
            Ok(tokens) => {
                if let Some(tokens) = tokens {
                    logged_in = true;
                    source = Some("keyring".into());
                    token = Some(tokens.access_token);
                }
            }
            Err(error) => {
                keyring_ok = false;
                issues.push(Issue {
                    level: Level::Error,
                    code: "keyring_unavailable".into(),
                    message: error.clone(),
                });
                detail = Some(error);
            }
        }
    }
    if config_exists {
        if let Err(error) = Config::load_from(&config_path) {
            issues.push(Issue {
                level: Level::Error,
                code: "config_invalid".into(),
                message: error.clone(),
            });
            if detail.is_none() {
                detail = Some(error);
            }
        }
    }
    if !logged_in {
        issues.push(Issue {
            level: Level::Warn,
            code: "not_signed_in".into(),
            message: format!("profile `{profile}` is not signed in (`lucent login`)"),
        });
    }
    let auth = AuthCheck {
        profile,
        server: resolved_server.clone(),
        config_path: config_path.display().to_string(),
        config_exists,
        logged_in,
        source,
        keyring_ok,
        detail,
    };

    let server = args.server.map(|server| check_server(&server));
    let runners = match &server {
        Some(server) if server.ok => token.as_deref().map(|token| {
            let base = server
                .url
                .strip_suffix("/api/v1/health/ready")
                .unwrap_or(&server.url);
            check_runners(base, token)
        }),
        _ => None,
    };
    let ok = !issues.iter().any(|issue| issue.level == Level::Error)
        && server.as_ref().map(|s| s.ok).unwrap_or(true)
        && runners.as_ref().map(|r| r.ok).unwrap_or(true);
    let result = Report {
        ok,
        version: env!("CARGO_PKG_VERSION").to_string(),
        issues,
        fixed,
        auth,
        server,
        runners,
    };

    if let Some(format) = output::machine(args.json) {
        output::print_machine(format, &result)?;
    } else {
        print_human(&args.env_file, &result);
    }
    Ok(ok)
}

fn check_server(server: &str) -> ServerCheck {
    let base = server.trim_end_matches('/');
    let url = format!("{base}/api/v1/health/ready");
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
    {
        Ok(client) => client,
        Err(err) => {
            return ServerCheck {
                url,
                ok: false,
                detail: err.to_string(),
            };
        }
    };
    match client.get(&url).send() {
        Ok(response) if response.status().is_success() => ServerCheck {
            url,
            ok: true,
            detail: format!("HTTP {}", response.status()),
        },
        Ok(response) => ServerCheck {
            url,
            ok: false,
            detail: format!("HTTP {}", response.status()),
        },
        Err(err) => ServerCheck {
            url,
            ok: false,
            detail: err.to_string(),
        },
    }
}

fn check_runners(base: &str, token: &str) -> RunnersCheck {
    let url = format!("{base}/api/v1/runners");
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
    {
        Ok(client) => client,
        Err(err) => {
            return RunnersCheck {
                url,
                ok: false,
                total: 0,
                online: 0,
                detail: err.to_string(),
            };
        }
    };
    let response = match client
        .get(&url)
        .header("Authorization", format!("Bearer {token}"))
        .send()
    {
        Ok(response) => response,
        Err(err) => {
            return RunnersCheck {
                url,
                ok: false,
                total: 0,
                online: 0,
                detail: err.to_string(),
            };
        }
    };
    if !response.status().is_success() {
        return RunnersCheck {
            url,
            ok: false,
            total: 0,
            online: 0,
            detail: format!("HTTP {}", response.status()),
        };
    }
    match response.json::<serde_json::Value>() {
        Ok(value) => {
            let items = value["items"].as_array().cloned().unwrap_or_default();
            let total = items.len();
            let online = items
                .iter()
                .filter(|item| item["online"].as_bool() == Some(true))
                .count();
            RunnersCheck {
                url,
                ok: true,
                total,
                online,
                detail: format!("{online}/{total} online"),
            }
        }
        Err(err) => RunnersCheck {
            url,
            ok: false,
            total: 0,
            online: 0,
            detail: format!("invalid response: {err}"),
        },
    }
}

fn print_human(env_file: &std::path::Path, report: &Report) {
    if report.ok {
        println!("ok   lucent {} ({})", report.version, env_file.display());
    }
    for issue in &report.issues {
        let tag = match issue.level {
            Level::Error => "FAIL",
            Level::Warn => "WARN",
        };
        println!(
            "{tag} {} [{}] {}",
            env_file.display(),
            issue.code,
            issue.message
        );
    }
    for change in &report.fixed {
        println!("fixed {change}");
    }
    let auth = &report.auth;
    let auth_tag = if !auth.keyring_ok {
        "FAIL"
    } else if !auth.logged_in {
        "WARN"
    } else {
        "ok  "
    };
    println!(
        "{auth_tag} auth profile={} server={} source={} config={}",
        auth.profile,
        auth.server,
        auth.source.as_deref().unwrap_or("none"),
        auth.config_path
    );
    if let Some(detail) = &auth.detail {
        println!("     {detail}");
    }
    if let Some(server) = &report.server {
        let tag = if server.ok { "ok  " } else { "FAIL" };
        println!("{tag} {} ({})", server.url, server.detail);
    }
    if let Some(runners) = &report.runners {
        let tag = if runners.ok { "ok  " } else { "FAIL" };
        println!("{tag} {} ({})", runners.url, runners.detail);
    }
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <DoctorArgs as CommandFactory>::command().name("doctor")
}
