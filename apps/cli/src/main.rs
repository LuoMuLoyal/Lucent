#[allow(dead_code)]
mod api;
mod lucent;

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

struct GlobalOptions {
    profile: Option<String>,
    server: Option<String>,
    config: Option<PathBuf>,
    yes: bool,
    rest: Vec<OsString>,
}

fn parse_globals(raw: &[OsString]) -> Result<GlobalOptions, String> {
    let mut profile = None;
    let mut server = None;
    let mut config = None;
    let mut format = None;
    let mut jq = None;
    let mut template = None;
    let mut verbose = false;
    let mut no_input = false;
    let mut yes = false;
    let mut index = 0usize;
    while index < raw.len() {
        let text = raw[index].to_string_lossy().to_string();
        if text == "--" {
            index += 1;
            break;
        }
        if !text.starts_with('-') || text == "-" {
            break;
        }
        let (name, inline) = match text.split_once('=') {
            Some((name, value)) => (name.to_string(), Some(value.to_string())),
            None => (text.clone(), None),
        };
        let value = |index: &mut usize| -> Result<String, String> {
            if let Some(inline) = inline.clone() {
                return Ok(inline);
            }
            *index += 1;
            raw.get(*index)
                .map(|value| value.to_string_lossy().to_string())
                .ok_or_else(|| format!("option `{name}` requires a value"))
        };
        match name.as_str() {
            "--profile" => profile = Some(value(&mut index)?),
            "--server" => server = Some(value(&mut index)?),
            "--config" => config = Some(PathBuf::from(value(&mut index)?)),
            "--output" | "-o" => {
                let raw = value(&mut index)?;
                let parsed = lucent::output::OutputFormat::parse(&raw).ok_or_else(|| {
                    format!("invalid --output `{raw}` (expected table|json|yaml)")
                })?;
                format = Some(parsed);
            }
            "--json" => format = Some(lucent::output::OutputFormat::Json),
            "--jq" | "-q" => jq = Some(value(&mut index)?),
            "--template" | "-t" => template = Some(value(&mut index)?),
            "--verbose" => verbose = true,
            "--no-input" => no_input = true,
            "--yes" | "-y" => yes = true,
            "--help" | "-h" | "--version" | "-V" => break,
            other => {
                return Err(format!(
                    "unknown global option `{other}`; run `lucent --help` for usage"
                ));
            }
        }
        index += 1;
    }
    if jq.is_some() && template.is_some() {
        return Err("--jq and --template cannot be combined".into());
    }
    if let Some(jq) = jq {
        lucent::output::set_jq(jq);
        if format.is_none() {
            format = Some(lucent::output::OutputFormat::Json);
        }
    }
    if let Some(template) = template {
        lucent::output::set_template(template);
        if format.is_none() {
            format = Some(lucent::output::OutputFormat::Json);
        }
    }
    if let Some(format) = format {
        lucent::output::set_global_format(Some(format));
    }
    lucent::output::set_verbose(verbose);
    lucent::output::set_no_input(no_input);
    Ok(GlobalOptions {
        profile,
        server,
        config,
        yes,
        rest: raw[index..].to_vec(),
    })
}

/// Pull global output/query flags that appear after the subcommand.
fn extract_global_args(args: &[OsString]) -> Result<Vec<OsString>, String> {
    let mut out = Vec::new();
    let mut index = 0usize;
    let mut stop = false;
    while index < args.len() {
        let text = args[index].to_string_lossy().to_string();
        if stop {
            out.push(args[index].clone());
            index += 1;
            continue;
        }
        if text == "--" {
            stop = true;
            out.push(args[index].clone());
            index += 1;
            continue;
        }
        let (name, inline) = match text.split_once('=') {
            Some((name, value)) => (name.to_string(), Some(value.to_string())),
            None => (text.clone(), None),
        };
        let value = |index: &mut usize| -> Result<String, String> {
            if let Some(inline) = inline.clone() {
                return Ok(inline);
            }
            *index += 1;
            args.get(*index)
                .map(|value| value.to_string_lossy().to_string())
                .ok_or_else(|| format!("option `{name}` requires a value"))
        };
        match name.as_str() {
            "--jq" | "-q" => {
                let expression = value(&mut index)?;
                lucent::output::set_jq(expression);
                if lucent::output::global_format().is_none() {
                    lucent::output::set_global_format(Some(lucent::output::OutputFormat::Json));
                }
            }
            "--template" | "-t" => {
                let template = value(&mut index)?;
                lucent::output::set_template(template);
                if lucent::output::global_format().is_none() {
                    lucent::output::set_global_format(Some(lucent::output::OutputFormat::Json));
                }
            }
            "--output" | "-o" => {
                let raw = value(&mut index)?;
                let parsed = lucent::output::OutputFormat::parse(&raw).ok_or_else(|| {
                    format!("invalid --output `{raw}` (expected table|json|yaml)")
                })?;
                lucent::output::set_global_format(Some(parsed));
            }
            "--verbose" => lucent::output::set_verbose(true),
            _ => {
                out.push(args[index].clone());
                index += 1;
                continue;
            }
        }
        index += 1;
    }
    if lucent::output::query_conflict() {
        return Err("--jq and --template cannot be combined".into());
    }
    Ok(out)
}

fn dispatch(first: &str, args: &[OsString], yes: bool) -> Option<ExitCode> {
    use lucent::*;
    match first {
        "--help" | "-h" => {
            help::print_root_help();
            Some(ExitCode::SUCCESS)
        }
        "--version" | "-V" | "version" => {
            help::print_version();
            Some(ExitCode::SUCCESS)
        }
        "init" | "--init" => {
            let mut init_args = args.to_vec();
            if (yes || output::no_input())
                && !init_args.iter().any(|arg| arg.to_str() == Some("--yes"))
            {
                init_args.push(OsString::from("--yes"));
            }
            Some(init::run(&init_args))
        }
        "completion" | "completions" => Some(completion::run(args)),
        "update" => Some(update::run(args)),
        "doctor" => Some(doctor::run(args)),
        "config" => Some(config::run(args)),
        "api" => Some(api_cmd::run(args)),
        "login" => Some(auth::run_login(args)),
        "logout" => Some(auth::run_logout(args)),
        "whoami" => Some(auth::run_whoami(args)),
        "auth" => {
            let sub = args.first().and_then(|arg| arg.to_str());
            let rest = if args.is_empty() { args } else { &args[1..] };
            match sub {
                Some("login") => Some(auth::run_login(rest)),
                Some("logout") => Some(auth::run_logout(rest)),
                Some("whoami") => Some(auth::run_whoami(rest)),
                Some("status") => Some(auth::run_auth_status(rest)),
                Some("token") => Some(auth::run_auth_token(rest)),
                Some("refresh") => Some(auth::run_auth_refresh(rest)),
                Some("--help") | Some("-h") | None => {
                    if help::print_subcommand_help(&["auth"]) {
                        Some(ExitCode::SUCCESS)
                    } else {
                        None
                    }
                }
                _ => None,
            }
        }
        "today" => Some(today::run(args)),
        "record" => Some(record::run(args)),
        "search" => Some(search::run(args)),
        "graph" => Some(graph::run(args)),
        "review" => Some(review::run(args)),
        "setting" => Some(setting::run(args)),
        "runner" => Some(runner::run(args)),
        "agent" => Some(agent::run(args)),
        "tui" => Some(tui::run(args)),
        _ => None,
    }
}

fn main() -> ExitCode {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let raw: Vec<OsString> = std::env::args_os().skip(1).collect();
    let globals = match parse_globals(&raw) {
        Ok(globals) => globals,
        Err(message) => {
            eprintln!("lucent: {message}");
            return ExitCode::FAILURE;
        }
    };
    if let Some(config) = globals.config {
        cli_core::config::set_path_override(config);
    }
    lucent::session::set_cli_overrides(globals.profile, globals.server);
    let rest = globals.rest;
    let Some(first_arg) = rest.first() else {
        return codewhale_cli::run_cli();
    };
    let first = first_arg.to_string_lossy().to_string();
    let args_owned = match extract_global_args(&rest[1..]) {
        Ok(args) => args,
        Err(message) => {
            eprintln!("lucent: {message}");
            return ExitCode::FAILURE;
        }
    };
    let args = args_owned.as_slice();
    if first == "help" {
        let Some(topic_arg) = args.first() else {
            lucent::help::print_root_help();
            return ExitCode::SUCCESS;
        };
        let topic = topic_arg.to_string_lossy().to_string();
        let mut help_args = args[1..].to_vec();
        help_args.push(OsString::from("--help"));
        if let Some(code) = dispatch(&topic, &help_args, false) {
            return code;
        }
        return codewhale_cli::run_cli();
    }
    if let Some(code) = dispatch(&first, args, globals.yes) {
        return code;
    }
    codewhale_cli::run_cli()
}
