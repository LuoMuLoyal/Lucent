use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::Parser;
use crossterm::event::{self, Event, KeyCode, KeyEventKind};
use crossterm::execute;
use crossterm::terminal::{
    EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode,
};
use ratatui::backend::CrosstermBackend;
use ratatui::layout::{Constraint, Direction, Layout};
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Paragraph, Wrap};
use ratatui::{Frame, Terminal};
use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{self, IsTerminal, Stdout};
use std::num::NonZeroU64;
use std::process::ExitCode;
use std::str::FromStr;
use std::time::Duration;

#[derive(Debug, Parser)]
#[command(name = "lucent graph", about = "Query a medicine knowledge graph")]
struct GraphArgs {
    /// Drug name or DrugBank id (for example DB00001)
    query: String,
    #[arg(long, default_value = "drugbank")]
    source: String,
    #[arg(long, default_value_t = 1)]
    depth: u32,
    #[arg(long)]
    limit: Option<u64>,
    /// Render an interactive terminal graph view
    #[arg(long)]
    tui: bool,
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = GraphArgs::parse_from(
        std::iter::once(OsString::from("lucent graph")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent graph: {message}");
            ExitCode::FAILURE
        }
    }
}

fn execute(args: GraphArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let source = api::types::GetMedicineNetworkSource::from_str(&args.source)
        .map_err(|e| format!("invalid --source (drugbank|cn): {e}"))?;
    if args.depth != 1 {
        return Err("--depth currently supports only 1".into());
    }
    let depth = api::types::GetMedicineNetworkDepth::try_from(args.depth as f64)
        .map_err(|e| format!("invalid --depth: {e}"))?;
    let limit = match args.limit {
        Some(value) => Some(
            NonZeroU64::new(value).ok_or_else(|| "--limit must be greater than 0".to_string())?,
        ),
        None => None,
    };

    let rt = runtime()?;
    let network = rt.block_on(async {
        let (_, client) = open_session(&profile, args.server.as_deref()).await?;
        let id = if args.source == "drugbank" && args.query.to_ascii_uppercase().starts_with("DB") {
            args.query.to_ascii_uppercase()
        } else {
            let query = api::types::SearchQ::from_str(&args.query)
                .map_err(|e| format!("invalid query: {e}"))?;
            let page_size = NonZeroU64::new(10).unwrap();
            let results = client
                .search(
                    None,
                    Some(page_size),
                    Some(&query),
                    Some(&args.source),
                    None,
                )
                .await
                .map(|response| response.into_inner())
                .map_err(|e| format!("graph lookup failed: {e}"))?;
            results
                .items
                .first()
                .map(|item| item.id.clone())
                .ok_or_else(|| format!("no medicine found for `{}`", args.query))?
        };
        client
            .get_medicine_network(&id, Some(&depth), limit, Some(source))
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to load graph: {e}"))
    })?;

    if args.json {
        println!(
            "{}",
            serde_json::to_string_pretty(&network)
                .map_err(|e| format!("failed to serialize output: {e}"))?
        );
        return Ok(());
    }
    if args.tui && io::stdout().is_terminal() {
        return run_tui(&network);
    }
    print_text(&network);
    Ok(())
}

fn edge_fact(edge: &api::types::MedicineNetworkResponseEdges) -> String {
    let actions = if edge.actions.is_empty() {
        String::new()
    } else {
        format!(" [{}]", edge.actions.join("/"))
    };
    match edge.kind {
        api::types::MedicineNetworkResponseEdgesKind::Interaction => {
            format!("interaction{actions}")
        }
        api::types::MedicineNetworkResponseEdgesKind::Target => {
            let relation = edge.relation_kind.as_deref().unwrap_or("target");
            format!("{relation}{actions}")
        }
    }
}

fn facts_by_neighbour(network: &api::types::MedicineNetworkResponse) -> HashMap<&str, Vec<String>> {
    let mut map: HashMap<&str, Vec<String>> = HashMap::new();
    for edge in &network.edges {
        map.entry(edge.neighbour_id.as_str())
            .or_default()
            .push(edge_fact(edge));
    }
    map
}

fn print_text(network: &api::types::MedicineNetworkResponse) {
    println!(
        "{} ({})  interactions={} targets={}",
        network.center.name, network.center.id, network.degree.interactions, network.degree.targets
    );
    let facts = facts_by_neighbour(network);
    for neighbour in &network.neighbours {
        let kind = neighbour.node_kind.to_string();
        let summary = facts
            .get(neighbour.id.as_str())
            .map(|items| items.join(", "))
            .unwrap_or_default();
        println!(
            "{}  {}  {:<7}  {}",
            if neighbour.in_catalogue { "●" } else { "○" },
            neighbour.id,
            kind,
            neighbour.name
        );
        if !summary.is_empty() {
            println!("    {summary}");
        }
    }
    if network.truncated > 0 {
        println!("... and {} more", network.truncated);
    }
}

struct TuiGuard;

impl TuiGuard {
    fn enter() -> io::Result<Self> {
        enable_raw_mode()?;
        execute!(io::stdout(), EnterAlternateScreen)?;
        Ok(Self)
    }
}

impl Drop for TuiGuard {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let _ = execute!(io::stdout(), LeaveAlternateScreen);
    }
}

fn run_tui(network: &api::types::MedicineNetworkResponse) -> Result<(), String> {
    let _guard = TuiGuard::enter().map_err(|e| format!("failed to enter TUI: {e}"))?;
    let mut terminal: Terminal<CrosstermBackend<Stdout>> =
        Terminal::new(CrosstermBackend::new(io::stdout()))
            .map_err(|e| format!("failed to create terminal: {e}"))?;
    let facts = facts_by_neighbour(network);
    let mut selected = 0usize;
    let count = network.neighbours.len();
    loop {
        terminal
            .draw(|frame| draw_graph(frame, network, &facts, selected))
            .map_err(|e| format!("failed to draw TUI: {e}"))?;
        if !event::poll(Duration::from_millis(250))
            .map_err(|e| format!("failed to poll terminal: {e}"))?
        {
            continue;
        }
        let Event::Key(key) = event::read().map_err(|e| format!("failed to read terminal: {e}"))?
        else {
            continue;
        };
        if key.kind != KeyEventKind::Press {
            continue;
        }
        match key.code {
            KeyCode::Char('q') | KeyCode::Esc => break,
            KeyCode::Down | KeyCode::Char('j') if count > 0 => {
                selected = (selected + 1).min(count - 1);
            }
            KeyCode::Up | KeyCode::Char('k') => {
                selected = selected.saturating_sub(1);
            }
            KeyCode::Home | KeyCode::Char('g') => selected = 0,
            KeyCode::End | KeyCode::Char('G') if count > 0 => selected = count - 1,
            _ => {}
        }
    }
    Ok(())
}

fn draw_graph(
    frame: &mut Frame,
    network: &api::types::MedicineNetworkResponse,
    facts: &HashMap<&str, Vec<String>>,
    selected: usize,
) {
    let area = frame.area();
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(3),
            Constraint::Min(3),
            Constraint::Length(1),
        ])
        .split(area);

    let title = vec![
        Line::from(vec![
            Span::styled(
                network.center.name.clone(),
                Style::default().add_modifier(Modifier::BOLD),
            ),
            Span::raw(format!("  {}", network.center.id)),
        ]),
        Line::from(format!(
            "interactions {} · targets {} · showing {}{}",
            network.degree.interactions,
            network.degree.targets,
            network.neighbours.len(),
            if network.truncated > 0 {
                format!(
                    " of {} ({} more)",
                    network.neighbours.len() as i64 + network.truncated,
                    network.truncated
                )
            } else {
                String::new()
            }
        )),
    ];
    frame.render_widget(
        Paragraph::new(title).block(Block::default().borders(Borders::BOTTOM)),
        chunks[0],
    );

    let mut lines = Vec::new();
    for (index, neighbour) in network.neighbours.iter().enumerate() {
        let active = index == selected;
        let marker = if neighbour.in_catalogue { "●" } else { "○" };
        let kind = neighbour.node_kind.to_string();
        let mut spans = vec![
            Span::styled(
                format!("{marker} {}  ", neighbour.id),
                Style::default().add_modifier(if active {
                    Modifier::BOLD
                } else {
                    Modifier::empty()
                }),
            ),
            Span::styled(format!("{kind:<8}"), Style::default()),
            Span::raw(format!(" {}", neighbour.name)),
        ];
        if active {
            spans.insert(
                0,
                Span::styled("▌ ", Style::default().add_modifier(Modifier::BOLD)),
            );
        } else {
            spans.insert(0, Span::raw("  "));
        }
        lines.push(Line::from(spans));
        if let Some(items) = facts.get(neighbour.id.as_str()) {
            lines.push(Line::from(Span::styled(
                format!("      {}", items.join(", ")),
                Style::default(),
            )));
        }
    }
    if lines.is_empty() {
        lines.push(Line::from("No neighbours returned."));
    }
    frame.render_widget(
        Paragraph::new(lines)
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::NONE)),
        chunks[1],
    );

    let help = if network.truncated > 0 {
        format!(
            "↑/↓ j/k select  g/G top/bottom  q quit  ·  and {} more not shown",
            network.truncated
        )
    } else {
        "↑/↓ j/k select  g/G top/bottom  q quit".to_string()
    };
    frame.render_widget(Paragraph::new(help).style(Style::default()), chunks[2]);
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <GraphArgs as CommandFactory>::command().name("graph")
}
