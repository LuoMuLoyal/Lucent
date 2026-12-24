use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::{Parser, Subcommand};
use serde_json::{Map, Value, json};
use std::ffi::OsString;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(name = "lucent runner", about = "Manage Lucent runner devices")]
struct RunnerArgs {
    #[command(subcommand)]
    command: RunnerCommand,
    #[arg(long, global = true)]
    profile: Option<String>,
    #[arg(long, global = true)]
    server: Option<String>,
}

#[derive(Debug, Subcommand)]
enum RunnerCommand {
    /// List paired runner devices
    #[command(alias = "status")]
    List {
        #[arg(long)]
        json: bool,
    },
    /// Create a one-time pairing code
    Pair {
        /// Capabilities approved for the new runner (repeatable)
        #[arg(long = "capability")]
        capabilities: Vec<String>,
        #[arg(long)]
        json: bool,
    },
    /// Update a runner device policy or display name
    Patch {
        id: String,
        #[arg(long)]
        display_name: Option<String>,
        #[arg(long)]
        permission_tier: Option<String>,
        #[arg(long)]
        memory_mode: Option<String>,
        #[arg(long)]
        workspace_pack: Option<String>,
        #[arg(long = "capability")]
        capabilities: Option<Vec<String>>,
        #[arg(long)]
        json: bool,
    },
    /// Revoke a runner device
    #[command(alias = "logout")]
    Revoke {
        id: String,
        #[arg(long)]
        json: bool,
    },
    /// Invoke a command on an online runner
    Invoke {
        id: String,
        #[arg(long)]
        command: String,
        /// JSON object of command parameters
        #[arg(long)]
        params: Option<String>,
        #[arg(long)]
        timeout_ms: Option<u64>,
        #[arg(long)]
        json: bool,
    },
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = RunnerArgs::parse_from(
        std::iter::once(OsString::from("lucent runner")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent runner: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: RunnerArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    match args.command {
        RunnerCommand::List { json: as_json } => {
            let response = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .list_runners()
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to list runners: {e}"))
            })?;
            if as_json {
                print_json(&response)?;
            } else {
                if response.items.is_empty() {
                    println!("No paired runners.");
                }
                for item in &response.items {
                    println!(
                        "{}  {}  {}  tier={} memory={} pack={} platform={}",
                        item.id,
                        if item.online { "online" } else { "offline" },
                        item.display_name,
                        item.permission_tier,
                        item.memory_mode,
                        item.workspace_pack,
                        item.platform
                    );
                }
            }
        }
        RunnerCommand::Pair {
            capabilities,
            json: as_json,
        } => {
            let mut body = Map::new();
            if !capabilities.is_empty() {
                body.insert("approvedCapabilities".into(), json!(capabilities));
            }
            let request: api::types::CreateRunnerPairingCodeRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid pairing options: {e}"))?;
            let response = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .create_runner_pairing_code(&request)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to create pairing code: {e}"))
            })?;
            if as_json {
                print_json(&response)?;
            } else {
                println!("Pairing code: {}", response.code);
                println!("Expires at: {}", response.expires_at);
                println!(
                    "Run `lucent-runner pair --code {}` on the runner machine.",
                    response.code
                );
            }
        }
        RunnerCommand::Patch {
            id,
            display_name,
            permission_tier,
            memory_mode,
            workspace_pack,
            capabilities,
            json: as_json,
        } => {
            let mut body = Map::new();
            insert_opt(&mut body, "displayName", display_name);
            insert_opt(&mut body, "permissionTier", permission_tier);
            insert_opt(&mut body, "memoryMode", memory_mode);
            insert_opt(&mut body, "workspacePack", workspace_pack);
            if let Some(capabilities) = capabilities {
                body.insert("approvedCapabilities".into(), json!(capabilities));
            }
            if body.is_empty() {
                return Err("no fields to update".into());
            }
            let request: api::types::PatchRunnerRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid runner fields: {e}"))?;
            let response = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .patch_runner(&id, &request)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to update runner: {e}"))
            })?;
            if as_json {
                print_json(&response)?;
            } else {
                println!(
                    "Updated runner {} ({}, {}): tier={} memory={} pack={}",
                    response.id,
                    response.display_name,
                    if response.online { "online" } else { "offline" },
                    response.permission_tier,
                    response.memory_mode,
                    response.workspace_pack
                );
            }
        }
        RunnerCommand::Revoke { id, json: as_json } => {
            let response = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .revoke_runner(&id)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to revoke runner: {e}"))
            })?;
            if as_json {
                print_json(&response)?;
            } else {
                println!("Revoked runner {id}");
            }
        }
        RunnerCommand::Invoke {
            id,
            command,
            params,
            timeout_ms,
            json: as_json,
        } => {
            let mut body = Map::new();
            body.insert("command".into(), json!(command));
            if let Some(params) = params {
                let value: Value = serde_json::from_str(&params)
                    .map_err(|e| format!("invalid --params JSON: {e}"))?;
                if !value.is_object() {
                    return Err("--params must be a JSON object".into());
                }
                body.insert("params".into(), value);
            }
            if let Some(timeout_ms) = timeout_ms {
                body.insert("timeoutMs".into(), json!(timeout_ms));
            }
            let request: api::types::InvokeRunnerRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid invoke options: {e}"))?;
            let response = rt.block_on(async {
                let (_, client) = open_session(&profile, args.server.as_deref()).await?;
                client
                    .invoke_runner(&id, &request)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to invoke runner: {e}"))
            })?;
            if as_json {
                print_json(&response)?;
            } else if response.ok {
                println!(
                    "ok {}",
                    response
                        .result
                        .map(|result| serde_json::to_string_pretty(&result).unwrap_or_default())
                        .unwrap_or_default()
                );
            } else if let Some(error) = response.error {
                return Err(format!("runner error {}: {}", error.code, error.message));
            } else {
                return Err("runner invocation failed without detail".into());
            }
        }
    }
    Ok(())
}

fn insert_opt(body: &mut Map<String, Value>, key: &str, value: Option<String>) {
    if let Some(value) = value {
        body.insert(key.into(), json!(value));
    }
}

fn print_json<T: serde::Serialize>(value: &T) -> Result<(), String> {
    println!(
        "{}",
        serde_json::to_string_pretty(value)
            .map_err(|e| format!("failed to serialize output: {e}"))?
    );
    Ok(())
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <RunnerArgs as CommandFactory>::command().name("runner")
}
