use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::Parser;
use serde_json::Value;
use std::ffi::OsString;
use std::num::NonZeroU64;
use std::process::ExitCode;
use std::str::FromStr;

#[derive(Debug, Parser)]
#[command(name = "lucent review", about = "Show health event reviews")]
struct ReviewArgs {
    /// List recent reviews instead of the current review
    #[arg(long)]
    list: bool,
    /// Fetch a specific event review by id
    #[arg(long, value_name = "ID", conflicts_with = "list")]
    event: Option<String>,
    /// Filter list by status (active|ended)
    #[arg(long)]
    status: Option<String>,
    #[arg(long)]
    cursor: Option<String>,
    #[arg(long)]
    limit: Option<u64>,
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = ReviewArgs::parse_from(
        std::iter::once(OsString::from("lucent review")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent review: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: ReviewArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    if args.list {
        let status = match args.status.as_deref() {
            Some(status) => Some(
                api::types::ListReviewsStatus::from_str(status)
                    .map_err(|e| format!("invalid --status (active|ended): {e}"))?,
            ),
            None => None,
        };
        let limit = match args.limit {
            Some(value) => Some(
                NonZeroU64::new(value)
                    .ok_or_else(|| "--limit must be greater than 0".to_string())?,
            ),
            None => None,
        };
        let response = rt.block_on(async {
            let (_, client) = open_session(&profile, args.server.as_deref()).await?;
            client
                .list_reviews(args.cursor.as_deref(), limit, status)
                .await
                .map(|response| response.into_inner())
                .map_err(|e| format!("failed to list reviews: {e}"))
        })?;
        if args.json {
            print_json(&response)?;
        } else {
            println!("{} reviews", response.total);
            for item in &response.items {
                println!(
                    "{}  {}  {}  {}  {}",
                    item.id, item.status, item.kind, item.title, item.started_at
                );
            }
            if let Some(cursor) = &response.next_cursor {
                println!("next cursor: {cursor}");
            }
        }
        return Ok(());
    }

    let value = rt.block_on(async {
        let (_, client) = open_session(&profile, args.server.as_deref()).await?;
        if let Some(event_id) = args.event.as_deref() {
            client
                .get_event_review(event_id)
                .await
                .map(|response| serde_json::to_value(response.into_inner()))
                .map_err(|e| format!("failed to load event review: {e}"))?
                .map_err(|e| format!("failed to serialize review: {e}"))
        } else {
            client
                .get_current_review()
                .await
                .map(|response| serde_json::to_value(response.into_inner()))
                .map_err(|e| format!("failed to load current review: {e}"))?
                .map_err(|e| format!("failed to serialize review: {e}"))
        }
    })?;

    if args.json {
        print_json(&value)?;
    } else {
        render_review(&value);
    }
    Ok(())
}

fn render_review(value: &Value) {
    let event = &value["event"];
    println!(
        "{} ({})",
        event["title"].as_str().unwrap_or("Untitled"),
        event["id"].as_str().unwrap_or("")
    );
    println!(
        "status={} kind={} started={}{}",
        event["status"].as_str().unwrap_or(""),
        event["kind"].as_str().unwrap_or(""),
        event["startedAt"].as_str().unwrap_or(""),
        event["outcome"]
            .as_str()
            .map(|outcome| format!(" outcome={outcome}"))
            .unwrap_or_default()
    );

    let sections = &value["sections"];
    for (key, label) in [
        ("whatHappened", "What happened"),
        ("keyChanges", "Key changes"),
        ("completedActions", "Completed actions"),
        ("nextStep", "Next step"),
    ] {
        render_section(label, &sections[key]);
    }

    let coverage = &value["coverage"];
    println!("Coverage:");
    for key in ["checkIns", "records", "doseLogs"] {
        let item = &coverage[key];
        println!(
            "  {key}: {} ({}/{}{})",
            item["coverage"].as_str().unwrap_or("unknown"),
            item["observedCount"],
            item["expectedCount"]
                .as_f64()
                .map(|count| count.to_string())
                .unwrap_or_else(|| "?".to_string()),
            if item["state"].as_str() == Some("unknown") {
                " · unknown"
            } else {
                ""
            }
        );
    }
    if let Some(actions) = value["availableActions"].as_array() {
        if !actions.is_empty() {
            let actions: Vec<&str> = actions.iter().filter_map(Value::as_str).collect();
            println!("Actions: {}", actions.join(", "));
        }
    }
}

fn render_section(label: &str, section: &Value) {
    let state = section["state"].as_str().unwrap_or("unknown");
    let reason = section["reasonCode"].as_str();
    match reason {
        Some(reason) => println!("{label}: {state} ({reason})"),
        None => println!("{label}: {state}"),
    }
    if let Some(facts) = section.get("facts").filter(|facts| !facts.is_null()) {
        let code = facts["code"].as_str().unwrap_or("");
        let args = serde_json::to_string(&facts["arguments"]).unwrap_or_default();
        println!("  {code} {args}");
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
    <ReviewArgs as CommandFactory>::command().name("review")
}
