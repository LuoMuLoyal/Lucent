use crate::lucent::output;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::Parser;
use std::ffi::OsString;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(name = "lucent today", about = "Show today's briefing and suggestions")]
struct TodayArgs {
    /// Config profile
    #[arg(long)]
    profile: Option<String>,
    /// Lucent server URL
    #[arg(long)]
    server: Option<String>,
    /// Date (YYYY-MM-DD); defaults to the server's today
    #[arg(long)]
    date: Option<String>,
    /// Accept-Language header for suggestion copy
    #[arg(long, default_value = "zh-CN")]
    lang: String,
    /// Output JSON
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = TodayArgs::parse_from(
        std::iter::once(OsString::from("lucent today")).chain(args.iter().cloned()),
    );
    output::finish("lucent today", output::has_json_flag(args), execute(parsed))
}

fn execute(args: TodayArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    let (server, analysis, suggestions) = rt.block_on(async {
        let (server, client) = open_session(&profile, args.server.as_deref()).await?;
        let analysis = client
            .read(args.date.as_deref())
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to load today analysis: {e}"))?;
        let suggestions = client
            .get_suggestions(args.date.as_deref(), None, &args.lang)
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to load today suggestions: {e}"))?;
        Ok::<_, String>((server, analysis, suggestions))
    })?;

    if let Some(format) = output::machine(args.json) {
        output::print_machine(
            format,
            &serde_json::json!({
                "server": server,
                "analysis": analysis,
                "suggestions": suggestions,
            }),
        )?;
        return Ok(());
    }

    let status = analysis.status.to_string();
    println!("Today ({status})");
    if let Some(analysis_data) = analysis.analysis.0.as_ref() {
        println!("{}", analysis_data.summary);
        for bullet in &analysis_data.bullets {
            println!("- {}", bullet.text);
        }
        if !analysis_data.action_label.is_empty() {
            println!("Next: {}", analysis_data.action_label);
        }
    } else {
        println!("No briefing available yet.");
    }

    let mut cards = Vec::new();
    if let Some(primary) = &suggestions.primary {
        cards.push(format!(
            "[{}] {} — {}",
            primary.confidence, primary.title, primary.reason
        ));
    }
    for card in &suggestions.secondary {
        cards.push(format!(
            "[{}] {} — {}",
            card.confidence, card.title, card.reason
        ));
    }
    if cards.is_empty() {
        println!("No suggestions for today.");
    } else {
        println!("\nSuggestions ({})", cards.len());
        for card in cards {
            println!("{card}");
        }
    }
    Ok(())
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <TodayArgs as CommandFactory>::command().name("today")
}
