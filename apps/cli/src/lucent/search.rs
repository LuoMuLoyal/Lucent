use crate::api;
use crate::lucent::output;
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
    /// Maximum number of results to return (fetches additional pages as needed)
    #[arg(short = 'L', long)]
    limit: Option<u64>,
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
    output::finish(
        "lucent search",
        output::has_json_flag(args),
        execute(parsed),
    )
}

fn execute(args: SearchArgs) -> Result<(), String> {
    let query =
        api::types::SearchQ::from_str(&args.query).map_err(|e| format!("invalid query: {e}"))?;
    let page = optional_nonzero(args.page, "--page")?;
    let page_size = optional_nonzero(args.page_size, "--page-size")?;
    let limit = match args.limit {
        Some(value) => Some(
            NonZeroU64::new(value).ok_or_else(|| "--limit must be greater than 0".to_string())?,
        ),
        None => None,
    };
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    let response = rt.block_on(async {
        let (_, client) = open_session(&profile, args.server.as_deref()).await?;
        let first_page = page.unwrap_or_else(|| NonZeroU64::new(1).unwrap());
        let effective_size = match (page_size, limit) {
            (Some(size), _) => Some(size),
            (None, Some(limit)) => Some(NonZeroU64::new(limit.get().min(100)).unwrap()),
            (None, None) => None,
        };
        let mut response = client
            .search(
                Some(first_page),
                effective_size,
                Some(&query),
                args.source.as_deref(),
                None,
            )
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("search failed: {e}"))?;
        if let Some(limit) = limit {
            let wanted = limit.get() as usize;
            let total_pages = response.pagination.total_pages as u64;
            let mut next_page = first_page.get() + 1;
            while response.items.len() < wanted && next_page <= total_pages {
                let extra = client
                    .search(
                        Some(NonZeroU64::new(next_page).unwrap()),
                        effective_size,
                        Some(&query),
                        args.source.as_deref(),
                        None,
                    )
                    .await
                    .map(|response| response.into_inner())
                    .map_err(|e| format!("search failed: {e}"))?;
                if extra.items.is_empty() {
                    break;
                }
                response.items.extend(extra.items);
                next_page += 1;
            }
            response.items.truncate(wanted);
        }
        Ok::<_, String>(response)
    })?;

    if let Some(format) = output::machine(args.json) {
        output::print_machine(format, &response)?;
        return Ok(());
    }

    let pagination = &response.pagination;
    if limit.is_some() {
        println!(
            "{} results (showing {} of page {}/{})",
            pagination.total as i64,
            response.items.len(),
            pagination.page as i64,
            pagination.total_pages as i64
        );
    } else {
        println!(
            "{} results (page {}/{})",
            pagination.total as i64, pagination.page as i64, pagination.total_pages as i64
        );
    }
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
