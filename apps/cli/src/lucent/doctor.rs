use crate::lucent::output;
use clap::Parser;
use cli_core::capabilities::Capabilities;
use cli_core::doctor::{DoctorReport, Level, diagnose};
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

    /// Also check server health (for example http://127.0.0.1:3000)
    #[arg(long, value_name = "URL")]
    server: Option<String>,

    /// Output JSON
    #[arg(long)]
    json: bool,
}

#[derive(Serialize)]
struct Report {
    ok: bool,
    issues: Vec<cli_core::doctor::Issue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    server: Option<ServerCheck>,
}

#[derive(Serialize)]
struct ServerCheck {
    url: String,
    ok: bool,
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
    let env_text = std::fs::read_to_string(&args.env_file).ok();
    let report = match env_text {
        Some(text) => diagnose(&caps, &text),
        None => DoctorReport {
            ok: false,
            issues: vec![cli_core::doctor::Issue {
                level: Level::Error,
                code: "env_file_missing".into(),
                message: format!("{} does not exist", args.env_file.display()),
            }],
        },
    };

    let server = args.server.map(|server| check_server(&server));
    let ok = report.ok && server.as_ref().map(|s| s.ok).unwrap_or(true);
    let result = Report {
        ok,
        issues: report.issues,
        server,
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

fn print_human(env_file: &std::path::Path, report: &Report) {
    if report.ok {
        println!("ok   {}", env_file.display());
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
    if let Some(server) = &report.server {
        let tag = if server.ok { "ok  " } else { "FAIL" };
        println!("{tag} {} ({})", server.url, server.detail);
    }
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <DoctorArgs as CommandFactory>::command().name("doctor")
}
