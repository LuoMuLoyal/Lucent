use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::{Parser, Subcommand};
use serde_json::{Map, Value, json};
use std::ffi::OsString;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(name = "lucent setting", about = "Show or update user settings")]
struct SettingArgs {
    #[command(subcommand)]
    command: Option<SettingCommand>,
    /// Open the interactive settings TUI
    #[arg(long)]
    tui: bool,
    #[arg(long, global = true)]
    profile: Option<String>,
    #[arg(long, global = true)]
    server: Option<String>,
}

#[derive(Debug, Subcommand)]
enum SettingCommand {
    /// Show current settings
    Get {
        #[arg(long)]
        json: bool,
    },
    /// Alias of get
    List {
        #[arg(long)]
        json: bool,
    },
    /// Update settings with key=value assignments
    Set {
        /// Assignments such as digestEnabled=false or waterTargetCount=8
        assignments: Vec<String>,
        #[arg(long)]
        json: bool,
    },
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = SettingArgs::parse_from(
        std::iter::once(OsString::from("lucent setting")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent setting: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: SettingArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    if args.tui {
        return crate::lucent::tui::run_settings(&profile, args.server.as_deref());
    }
    let command = args.command.unwrap_or(SettingCommand::Get { json: false });
    let rt = runtime()?;
    match command {
        SettingCommand::Get { json: as_json } | SettingCommand::List { json: as_json } => {
            let settings = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .get_settings()
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to load settings: {e}"))
            })?;
            output_settings(&settings, as_json)
        }
        SettingCommand::Set {
            assignments,
            json: as_json,
        } => {
            if assignments.is_empty() {
                return Err("provide at least one key=value assignment".into());
            }
            let mut body = Map::new();
            for assignment in assignments {
                let (key, value) = assignment.split_once('=').ok_or_else(|| {
                    format!("invalid assignment `{assignment}` (expected key=value)")
                })?;
                let field = match normalize_key(key) {
                    Some(field) => field,
                    None => {
                        return Err(format!(
                            "unknown setting `{key}`; supported: digestEnabled, dataSharingConsent, assistantEnabled, assistantMemoryEnabled, assistantAgentMode, waterTargetCount"
                        ));
                    }
                };
                let parsed = parse_value(&field, value)?;
                body.insert(field, parsed);
            }
            let request: api::types::UpdateSettingsRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid settings values: {e}"))?;
            let settings = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .update_settings(&request)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to update settings: {e}"))
            })?;
            output_settings(&settings, as_json)
        }
    }
}

fn normalize_key(key: &str) -> Option<String> {
    let key = key.replace('_', "").replace('-', "");
    let canonical = match key.to_ascii_lowercase().as_str() {
        "digestenabled" | "digest" => "digestEnabled",
        "datasharingconsent" => "dataSharingConsent",
        "assistantenabled" | "assistant" => "assistantEnabled",
        "assistantmemoryenabled" | "assistantmemory" => "assistantMemoryEnabled",
        "assistantagentmode" | "agentmode" => "assistantAgentMode",
        "watertargetcount" | "watertarget" => "waterTargetCount",
        _ => return None,
    };
    Some(canonical.to_string())
}

fn parse_value(field: &str, value: &str) -> Result<Value, String> {
    match field {
        "waterTargetCount" => value
            .parse::<u32>()
            .map(|n| json!(n))
            .map_err(|_| format!("{field} expects an integer, got `{value}`")),
        "assistantAgentMode" => {
            if matches!(value, "default" | "graph" | "deepagents") {
                Ok(json!(value))
            } else {
                Err(format!(
                    "{field} expects default|graph|deepagents, got `{value}`"
                ))
            }
        }
        _ => match value {
            "true" => Ok(json!(true)),
            "false" => Ok(json!(false)),
            _ => Err(format!("{field} expects true|false, got `{value}`")),
        },
    }
}

fn output_settings(
    settings: &api::types::UserSettingsResponse,
    as_json: bool,
) -> Result<(), String> {
    if as_json {
        println!(
            "{}",
            serde_json::to_string_pretty(settings)
                .map_err(|e| format!("failed to serialize output: {e}"))?
        );
    } else {
        println!("digestEnabled={}", settings.digest_enabled);
        println!("dataSharingConsent={}", settings.data_sharing_consent);
        println!("assistantEnabled={}", settings.assistant_enabled);
        println!(
            "assistantMemoryEnabled={}",
            settings.assistant_memory_enabled
        );
        println!("assistantAgentMode={}", settings.assistant_agent_mode);
        println!("waterTargetCount={}", settings.water_target_count);
        println!(
            "passwordReauthenticationRequired={}",
            settings.password_reauthentication_required
        );
        if let Some(updated_at) = &settings.updated_at {
            println!("updatedAt={updated_at}");
        }
    }
    Ok(())
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <SettingArgs as CommandFactory>::command().name("setting")
}
