use crate::api;
use crate::lucent::session::{open_session, resolve_profile, runtime};
use clap::Parser;
use crossterm::event::{self, Event, KeyCode, KeyEventKind, KeyModifiers};
use crossterm::execute;
use crossterm::terminal::{
    EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode,
};
use ratatui::backend::CrosstermBackend;
use ratatui::layout::{Constraint, Direction, Layout};
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Paragraph};
use ratatui::{Frame, Terminal};
use serde_json::{Map, Value, json};
use std::ffi::OsString;
use std::io::{self, IsTerminal, Stdout};
use std::process::ExitCode;

const AGENT_MODES: [&str; 3] = ["default", "graph", "deepagents"];

#[derive(Debug, Parser)]
#[command(name = "lucent tui", about = "Open the settings TUI")]
struct TuiArgs {
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = TuiArgs::parse_from(
        std::iter::once(OsString::from("lucent tui")).chain(args.iter().cloned()),
    );
    let profile = resolve_profile(parsed.profile.as_deref());
    match run_settings(&profile, parsed.server.as_deref()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent tui: {message}");
            ExitCode::FAILURE
        }
    }
}

struct SettingsState {
    selected: usize,
    digest_enabled: bool,
    data_sharing_consent: bool,
    assistant_enabled: bool,
    assistant_memory_enabled: bool,
    agent_mode_index: usize,
    water_target_count: u32,
    dirty: bool,
    status: String,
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

pub fn run_settings(profile: &str, server: Option<&str>) -> Result<(), String> {
    if !io::stdout().is_terminal() || !io::stdin().is_terminal() {
        return Err(
            "the settings TUI requires a terminal; use `lucent setting` / `lucent setting set`"
                .into(),
        );
    }
    let rt = runtime()?;
    let settings = rt.block_on(async {
        let (_, client) = open_session(profile, server).await?;
        client
            .get_settings()
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to load settings: {e}"))
    })?;
    let agent_mode = settings.assistant_agent_mode.to_string();
    let mut state = SettingsState {
        selected: 0,
        digest_enabled: settings.digest_enabled,
        data_sharing_consent: settings.data_sharing_consent,
        assistant_enabled: settings.assistant_enabled,
        assistant_memory_enabled: settings.assistant_memory_enabled,
        agent_mode_index: AGENT_MODES
            .iter()
            .position(|mode| *mode == agent_mode)
            .unwrap_or(0),
        water_target_count: settings.water_target_count.max(1.0).round() as u32,
        dirty: false,
        status: "Changes are local until saved.".into(),
    };

    let _guard = TuiGuard::enter().map_err(|e| format!("failed to enter TUI: {e}"))?;
    let mut terminal: Terminal<CrosstermBackend<Stdout>> =
        Terminal::new(CrosstermBackend::new(io::stdout()))
            .map_err(|e| format!("failed to create terminal: {e}"))?;
    let row_count = 6;
    loop {
        terminal
            .draw(|frame| draw_settings(frame, &state, profile))
            .map_err(|e| format!("failed to draw TUI: {e}"))?;
        if !event::poll(std::time::Duration::from_millis(120))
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
        if key.modifiers.contains(KeyModifiers::CONTROL) && key.code == KeyCode::Char('c') {
            break;
        }
        match key.code {
            KeyCode::Char('q') | KeyCode::Esc => break,
            KeyCode::Down | KeyCode::Char('j') => {
                state.selected = (state.selected + 1).min(row_count - 1);
            }
            KeyCode::Up | KeyCode::Char('k') => {
                state.selected = state.selected.saturating_sub(1);
            }
            KeyCode::Char(' ') | KeyCode::Enter => activate(&mut state),
            KeyCode::Right | KeyCode::Char('l') => adjust(&mut state, 1),
            KeyCode::Left | KeyCode::Char('h') => adjust(&mut state, -1),
            KeyCode::Char('s') => match save_settings(profile, server, &state) {
                Ok(()) => {
                    state.dirty = false;
                    state.status = "Saved.".into();
                }
                Err(message) => state.status = format!("Save failed: {message}"),
            },
            _ => {}
        }
    }
    Ok(())
}

fn activate(state: &mut SettingsState) {
    match state.selected {
        0 => state.digest_enabled = !state.digest_enabled,
        1 => state.data_sharing_consent = !state.data_sharing_consent,
        2 => state.assistant_enabled = !state.assistant_enabled,
        3 => state.assistant_memory_enabled = !state.assistant_memory_enabled,
        4 => state.agent_mode_index = (state.agent_mode_index + 1) % AGENT_MODES.len(),
        5 => {
            state.water_target_count = if state.water_target_count >= 30 {
                1
            } else {
                state.water_target_count + 1
            }
        }
        _ => {}
    }
    state.dirty = true;
    state.status = "Unsaved changes · press s to save".into();
}

fn adjust(state: &mut SettingsState, delta: i32) {
    match state.selected {
        4 => {
            let index = state.agent_mode_index as i32 + delta;
            state.agent_mode_index = index.rem_euclid(AGENT_MODES.len() as i32) as usize;
        }
        5 => {
            let next = state.water_target_count as i32 + delta;
            state.water_target_count = next.clamp(1, 30) as u32;
        }
        _ => return,
    }
    state.dirty = true;
    state.status = "Unsaved changes · press s to save".into();
}

fn save_settings(profile: &str, server: Option<&str>, state: &SettingsState) -> Result<(), String> {
    let mut body = Map::new();
    body.insert("digestEnabled".into(), json!(state.digest_enabled));
    body.insert(
        "dataSharingConsent".into(),
        json!(state.data_sharing_consent),
    );
    body.insert("assistantEnabled".into(), json!(state.assistant_enabled));
    body.insert(
        "assistantMemoryEnabled".into(),
        json!(state.assistant_memory_enabled),
    );
    body.insert(
        "assistantAgentMode".into(),
        json!(AGENT_MODES[state.agent_mode_index]),
    );
    body.insert("waterTargetCount".into(), json!(state.water_target_count));
    let request: api::types::UpdateSettingsRequest = serde_json::from_value(Value::Object(body))
        .map_err(|e| format!("invalid settings: {e}"))?;
    let rt = runtime()?;
    rt.block_on(async {
        let (_, client) = open_session(profile, server).await?;
        client
            .update_settings(&request)
            .await
            .map(|_| ())
            .map_err(|e| format!("failed to save settings: {e}"))
    })
}

fn draw_settings(frame: &mut Frame, state: &SettingsState, profile: &str) {
    let area = frame.area();
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(2),
            Constraint::Min(8),
            Constraint::Length(2),
        ])
        .split(area);

    let title = vec![
        Line::from(Span::styled(
            "Settings",
            Style::default().add_modifier(Modifier::BOLD),
        )),
        Line::from(format!(
            "profile={profile}{}",
            if state.dirty {
                " · unsaved changes"
            } else {
                ""
            }
        )),
    ];
    frame.render_widget(Paragraph::new(title), chunks[0]);

    let rows: Vec<(&str, String)> = vec![
        ("Digest summaries", on_off(state.digest_enabled)),
        ("Data sharing consent", on_off(state.data_sharing_consent)),
        ("Assistant", on_off(state.assistant_enabled)),
        ("Assistant memory", on_off(state.assistant_memory_enabled)),
        (
            "Agent mode",
            format!("‹ {} ›", AGENT_MODES[state.agent_mode_index]),
        ),
        (
            "Water target",
            format!("‹ {} glasses ›", state.water_target_count),
        ),
    ];
    let mut lines = Vec::new();
    for (index, (label, value)) in rows.iter().enumerate() {
        let selected = index == state.selected;
        let marker = if selected { "›" } else { " " };
        let line = format!("{marker} {label:<22} {value}");
        let style = if selected {
            Style::default().add_modifier(Modifier::BOLD | Modifier::REVERSED)
        } else {
            Style::default()
        };
        lines.push(Line::from(Span::styled(line, style)));
    }
    frame.render_widget(
        Paragraph::new(lines).block(Block::default().borders(Borders::ALL)),
        chunks[1],
    );

    let footer = format!(
        "{}\n↑/↓ select · Space/Enter toggle/cycle · ←/→ adjust · s save · q quit",
        state.status
    );
    frame.render_widget(Paragraph::new(footer), chunks[2]);
}

fn on_off(value: bool) -> String {
    if value { "On".into() } else { "Off".into() }
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <TuiArgs as CommandFactory>::command().name("tui")
}
