use crate::lucent::session::resolve_profile;
use clap::{Parser, Subcommand};
use cli_core::config::{Config, DEFAULT_SERVER, normalize_server};
use serde_json::{Value, json};
use std::ffi::OsString;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(
    name = "lucent config",
    about = "Inspect and update Lucent CLI profiles"
)]
struct ConfigArgs {
    #[command(subcommand)]
    command: Option<ConfigCommand>,
    /// Config profile
    #[arg(long, global = true)]
    profile: Option<String>,
    #[arg(long, global = true)]
    json: bool,
}

#[derive(Debug, Subcommand)]
enum ConfigCommand {
    /// List configured profiles and the active profile
    List,
    /// Print a config value (profile, server, profiles.<name>.server)
    Get { key: String },
    /// Set a config value (profile, server, profiles.<name>.server)
    Set { key: String, value: String },
    /// Print the config.toml path
    Path,
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <ConfigArgs as CommandFactory>::command().name("config")
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = ConfigArgs::parse_from(
        std::iter::once(OsString::from("lucent config")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent config: {message}");
            ExitCode::FAILURE
        }
    }
}

fn validate_server(value: &str) -> Result<String, String> {
    let normalized = normalize_server(value);
    if !(normalized.starts_with("http://") || normalized.starts_with("https://")) {
        return Err(format!(
            "server must start with http:// or https://, got `{value}`"
        ));
    }
    Ok(normalized)
}

fn execute(args: ConfigArgs) -> Result<(), String> {
    let config = Config::load();
    match args.command.unwrap_or(ConfigCommand::List) {
        ConfigCommand::List => print_list(&config, args.json),
        ConfigCommand::Path => {
            let path = Config::config_path();
            if args.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&json!({ "path": path }))
                        .map_err(|e| e.to_string())?
                );
            } else {
                println!("{}", path.display());
            }
            Ok(())
        }
        ConfigCommand::Get { key } => {
            print_value(&config, args.profile.as_deref(), &key, args.json)
        }
        ConfigCommand::Set { key, value } => {
            let mut config = config;
            let message = set_value(&mut config, args.profile.as_deref(), &key, &value)?;
            config.save()?;
            if args.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(
                        &json!({ "key": key, "value": value, "message": message })
                    )
                    .map_err(|e| e.to_string())?
                );
            } else {
                println!("{message}");
            }
            Ok(())
        }
    }
}

fn print_list(config: &Config, as_json: bool) -> Result<(), String> {
    let path = Config::config_path();
    let current = config.current_profile.clone();
    if as_json {
        let profiles: Vec<Value> = config
            .profiles
            .iter()
            .map(|(name, profile)| {
                json!({
                    "name": name,
                    "server": profile.server,
                    "active": current.as_deref() == Some(name.as_str()),
                })
            })
            .collect();
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({
                "path": path,
                "currentProfile": current,
                "profiles": profiles,
            }))
            .map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    println!("config: {}", path.display());
    match &current {
        Some(name) => println!("current_profile: {name}"),
        None => println!("current_profile: (none)"),
    }
    if config.profiles.is_empty() {
        println!("No profiles configured (default server {DEFAULT_SERVER}).");
        return Ok(());
    }
    for (name, profile) in &config.profiles {
        let marker = if current.as_deref() == Some(name.as_str()) {
            "*"
        } else {
            " "
        };
        println!("{marker} {name}  {}", profile.server);
    }
    Ok(())
}

fn split_profile_key(key: &str) -> Result<Option<&str>, String> {
    if let Some(rest) = key.strip_prefix("profiles.") {
        if let Some(name) = rest.strip_suffix(".server") {
            if name.is_empty() {
                return Err("invalid key `profiles..server`".into());
            }
            return Ok(Some(name));
        }
        return Err(format!(
            "unknown config key `{key}`; supported: profile, server, profiles.<name>.server"
        ));
    }
    Ok(None)
}

fn print_value(
    config: &Config,
    profile_arg: Option<&str>,
    key: &str,
    as_json: bool,
) -> Result<(), String> {
    let normalized_key = key.replace('-', "_");
    let value = if normalized_key == "profile" || normalized_key == "current_profile" {
        resolve_profile(profile_arg)
    } else if normalized_key == "server" {
        let profile = resolve_profile(profile_arg);
        config.resolve_server(Some(&profile), None, None)
    } else if let Some(name) = split_profile_key(key)? {
        config
            .profiles
            .get(name)
            .map(|profile| profile.server.clone())
            .ok_or_else(|| format!("profile `{name}` is not configured"))?
    } else {
        return Err(format!(
            "unknown config key `{key}`; supported: profile, server, profiles.<name>.server"
        ));
    };
    if as_json {
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({ "key": key, "value": value }))
                .map_err(|e| e.to_string())?
        );
    } else {
        println!("{value}");
    }
    Ok(())
}

fn set_value(
    config: &mut Config,
    profile_arg: Option<&str>,
    key: &str,
    value: &str,
) -> Result<String, String> {
    let normalized_key = key.replace('-', "_");
    if normalized_key == "profile" || normalized_key == "current_profile" {
        let name = value.trim();
        if name.is_empty() {
            return Err("profile name must not be empty".into());
        }
        if !config.profiles.contains_key(name) {
            return Err(format!(
                "profile `{name}` is not configured; set it with `lucent config set profiles.{name}.server <url>`"
            ));
        }
        config.current_profile = Some(name.to_string());
        return Ok(format!("Current profile: {name}"));
    }
    if normalized_key == "server" {
        let profile = resolve_profile(profile_arg);
        let server = validate_server(value)?;
        config.upsert_profile(&profile, &server);
        return Ok(format!("Set server for profile {profile}: {server}"));
    }
    if let Some(name) = split_profile_key(key)? {
        let server = validate_server(value)?;
        config.upsert_profile(name, &server);
        return Ok(format!("Set server for profile {name}: {server}"));
    }
    Err(format!(
        "unknown config key `{key}`; supported: profile, server, profiles.<name>.server"
    ))
}
