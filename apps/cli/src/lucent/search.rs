use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::Parser;
use std::ffi::OsString;
use std::num::NonZeroU64;
use std::process::ExitCode;
use std::str::FromStr;

#[derive(Debug, Parser)]
#[command(name = "lucent search", about = "Search medicines and knowledge")]
struct SearchArgs {
    /// Query text
    query: String,
    /// Knowledge source filter (for example drugbank or cn)
    #[arg(long)]
    source: Option<String>,
    #[arg(long)]
    page: Option<u64>,
    #[arg(long)]
    page_size: Option<u64>,
    /// Config profile
    #[arg(long)]
    profile: Option<String>,
    /// Lucent server URL
    #[arg(long)]
    server: Option<String>,
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = SearchArgs::parse_from(
        std::iter::once(OsString::from("lucent search")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent search: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: SearchArgs) -> Result<(), String> {
    let query =
        api::types::SearchQ::from_str(&args.query).map_err(|e| format!("invalid query: {e}"))?;
    let page = optional_nonzero(args.page, "--page")?;
    let page_size = optional_nonzero(args.page_size, "--page-size")?;
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    let response = rt.block_on(async {
        let (_, client) = open_session(&profile, args.server.as_deref()).await?;
        client
            .search(page, page_size, Some(&query), args.source.as_deref(), None)
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("search failed: {e}"))
    })?;

    if args.json {
        println!(
            "{}",
            serde_json::to_string_pretty(&response)
                .map_err(|e| format!("failed to serialize output: {e}"))?
        );
        return Ok(());
    }

    let pagination = &response.pagination;
    println!(
        "{} results (page {}/{})",
        pagination.total as i64, pagination.page as i64, pagination.total_pages as i64
    );
    for item in &response.items {
        let subtitle = item.subtitle.as_deref().unwrap_or("");
        let tags = if item.tags.is_empty() {
            String::new()
        } else {
            format!("  #{}", item.tags.join(" #"))
        };
        println!(
            "{}  [{}] {}  {}{}",
            item.id, item.source, item.name, subtitle, tags
        );
        if let Some(summary) = &item.summary {
            println!("  {summary}");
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

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <SearchArgs as CommandFactory>::command().name("search")
}
