use crate::api;
use crate::lucent::output;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::{Parser, Subcommand};
use serde_json::{Map, Value, json};
use std::ffi::OsString;
use std::num::NonZeroU64;
use std::process::ExitCode;
use std::str::FromStr;

#[derive(Debug, Parser)]
#[command(name = "lucent record", about = "Manage daily health records")]
struct RecordArgs {
    #[command(subcommand)]
    command: RecordCommand,
    /// Config profile
    #[arg(long, global = true)]
    profile: Option<String>,
    /// Lucent server URL
    #[arg(long, global = true)]
    server: Option<String>,
}

#[derive(Debug, Subcommand)]
enum RecordCommand {
    /// List records for a date
    List {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        kind: Option<String>,
        #[arg(long)]
        page: Option<u64>,
        #[arg(long)]
        page_size: Option<u64>,
        #[arg(long)]
        json: bool,
    },
    /// Show one record
    Get {
        id: String,
        #[arg(long)]
        json: bool,
    },
    /// Show per-kind summary for a date
    Summary {
        #[arg(long)]
        date: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Create a record
    Add {
        #[arg(long)]
        kind: String,
        #[arg(long, default_value_t = default_date())]
        occurred_at: String,
        #[arg(long)]
        time: Option<String>,
        #[arg(long)]
        title: Option<String>,
        #[arg(long)]
        value: Option<String>,
        #[arg(long)]
        unit: Option<String>,
        #[arg(long)]
        note: Option<String>,
        /// JSON object for kind-specific payload
        #[arg(long)]
        payload: Option<String>,
        #[arg(long)]
        source: Option<String>,
        #[arg(long)]
        health_event_id: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Update fields of a record
    Update {
        id: String,
        #[arg(long)]
        kind: Option<String>,
        #[arg(long)]
        occurred_at: Option<String>,
        #[arg(long)]
        time: Option<String>,
        #[arg(long)]
        title: Option<String>,
        #[arg(long)]
        value: Option<String>,
        #[arg(long)]
        unit: Option<String>,
        #[arg(long)]
        note: Option<String>,
        #[arg(long)]
        payload: Option<String>,
        #[arg(long)]
        health_event_id: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Delete a record
    Delete {
        id: String,
        #[arg(long)]
        json: bool,
    },
}

fn default_date() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = RecordArgs::parse_from(
        std::iter::once(OsString::from("lucent record")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent record",
        output::has_json_flag(args),
        execute(parsed),
    )
}

fn execute(args: RecordArgs) -> Result<(), String> {
    let rt = runtime()?;
    let RecordArgs {
        command,
        profile,
        server,
    } = args;
    let profile = resolve_profile(profile.as_deref());
    match command {
        RecordCommand::List {
            date,
            kind,
            page,
            page_size,
            json: as_json,
        } => {
            let date = date.unwrap_or_else(default_date);
            let kind = match kind {
                Some(kind) => Some(
                    api::types::ListDailyRecordsKind::from_str(&kind)
                        .map_err(|e| format!("invalid --kind: {e}"))?,
                ),
                None => None,
            };
            let page = optional_nonzero(page, "--page")?;
            let page_size = optional_nonzero(page_size, "--page-size")?;
            let result = rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                let result = client
                    .list_daily_records(&date, kind, page, page_size)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to list records: {e}"))?;
                Ok::<_, String>(result)
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &result)?;
            } else {
                println!("{} ({} records)", date, result.total);
                for item in &result.items {
                    let title = item.title.as_deref().unwrap_or("");
                    let value = item.value.as_deref().unwrap_or("");
                    let unit = item.unit.as_deref().unwrap_or("");
                    let note = item.note.as_deref().unwrap_or("");
                    let time = item.occurred_time.as_deref().unwrap_or("");
                    println!(
                        "{}  {} {}  {} {}  {}{}",
                        item.id,
                        item.kind,
                        time,
                        title,
                        value,
                        unit,
                        if note.is_empty() {
                            String::new()
                        } else {
                            format!("  # {note}")
                        }
                    );
                }
            }
        }
        RecordCommand::Get { id, json: as_json } => {
            let record = rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                client
                    .get_daily_record(&id)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to get record: {e}"))
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &record)?;
            } else {
                print_record(&record);
            }
        }
        RecordCommand::Summary {
            date,
            json: as_json,
        } => {
            let date = date.unwrap_or_else(default_date);
            let summary = rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                client
                    .summary(&date)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to get summary: {e}"))
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &summary)?;
            } else {
                println!("{date}");
                for item in &summary.summaries {
                    println!("{}  count={}", item.kind, item.count);
                }
                if summary.summaries.is_empty() {
                    println!("No records.");
                }
            }
        }
        RecordCommand::Add {
            kind,
            occurred_at,
            time,
            title,
            value,
            unit,
            note,
            payload,
            source,
            health_event_id,
            json: as_json,
        } => {
            let mut body = Map::new();
            body.insert("kind".into(), json!(kind));
            body.insert("occurredAt".into(), json!(occurred_at));
            insert_opt(&mut body, "occurredTime", time);
            insert_opt(&mut body, "title", title);
            insert_opt(&mut body, "value", value);
            insert_opt(&mut body, "unit", unit);
            insert_opt(&mut body, "note", note);
            insert_opt(&mut body, "source", source);
            insert_opt(&mut body, "healthEventId", health_event_id);
            if let Some(payload) = payload {
                body.insert("payload".into(), parse_payload(&payload)?);
            }
            let body: api::types::CreateDailyRecordRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid record fields: {e}"))?;
            let record = rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                client
                    .create_daily_record(&body)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to create record: {e}"))
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &record)?;
            } else {
                println!("Created record {}", record.id);
                print_record(&record);
            }
        }
        RecordCommand::Update {
            id,
            kind,
            occurred_at,
            time,
            title,
            value,
            unit,
            note,
            payload,
            health_event_id,
            json: as_json,
        } => {
            let mut body = Map::new();
            insert_opt(&mut body, "kind", kind);
            insert_opt(&mut body, "occurredAt", occurred_at);
            insert_opt(&mut body, "occurredTime", time);
            insert_opt(&mut body, "title", title);
            insert_opt(&mut body, "value", value);
            insert_opt(&mut body, "unit", unit);
            insert_opt(&mut body, "note", note);
            insert_opt(&mut body, "healthEventId", health_event_id);
            if let Some(payload) = payload {
                body.insert("payload".into(), parse_payload(&payload)?);
            }
            if body.is_empty() {
                return Err("no fields to update".into());
            }
            let body: api::types::UpdateDailyRecordRequest =
                serde_json::from_value(Value::Object(body))
                    .map_err(|e| format!("invalid record fields: {e}"))?;
            let record = rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                client
                    .update_daily_record(&id, &body)
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("failed to update record: {e}"))
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &record)?;
            } else {
                println!("Updated record {}", record.id);
                print_record(&record);
            }
        }
        RecordCommand::Delete { id, json: as_json } => {
            rt.block_on(async {
                let (_, client) = open_session(&profile, server.as_deref()).await?;
                client
                    .delete_daily_record(&id)
                    .await
                    .map(|_| ())
                    .map_err(|e| format!("failed to delete record: {e}"))
            })?;
            if let Some(format) = output::machine(as_json) {
                output::print_machine(format, &json!({ "deleted": true, "id": id }))?;
            } else {
                println!("Deleted record {id}");
            }
        }
    }
    Ok(())
}

fn optional_nonzero(value: Option<u64>, flag: &str) -> Result<Option<NonZeroU64>, String> {
    match value {
        Some(value) => NonZeroU64::new(value)
            .map(Some)
            .ok_or_else(|| format!("{flag} must be greater than 0")),
        None => Ok(None),
    }
}

fn insert_opt(body: &mut Map<String, Value>, key: &str, value: Option<String>) {
    if let Some(value) = value {
        body.insert(key.into(), json!(value));
    }
}

fn parse_payload(payload: &str) -> Result<Value, String> {
    let value: Value =
        serde_json::from_str(payload).map_err(|e| format!("invalid --payload JSON: {e}"))?;
    if !value.is_object() {
        return Err("--payload must be a JSON object".into());
    }
    Ok(value)
}

fn print_record(record: &api::types::DailyRecordResponse) {
    println!(
        "{}  {}  {}{}",
        record.id,
        record.kind,
        record.occurred_at,
        record
            .occurred_time
            .as_deref()
            .map(|time| format!(" {time}"))
            .unwrap_or_default()
    );
    let title = record.title.as_deref().unwrap_or("");
    let value = record.value.as_deref().unwrap_or("");
    let unit = record.unit.as_deref().unwrap_or("");
    let note = record.note.as_deref().unwrap_or("");
    if !title.is_empty() || !value.is_empty() {
        println!("  {} {} {}", title, value, unit);
    }
    if !note.is_empty() {
        println!("  {note}");
    }
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <RecordArgs as CommandFactory>::command().name("record")
}
