use crate::api;
use crate::lucent::output;
use crate::lucent::session::{open_http, open_session, resolve_profile, runtime};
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
use ratatui::widgets::{Block, Borders, Paragraph, Wrap};
use ratatui::{Frame, Terminal};
use serde_json::{Value, json};
use std::ffi::OsString;
use std::io::{self, IsTerminal, Stdout};
use std::process::ExitCode;
use std::sync::mpsc;

#[derive(Debug, Parser)]
#[command(name = "lucent agent", about = "Chat with the Lucent assistant")]
struct AgentArgs {
    /// Send one prompt non-interactively and print the reply
    #[arg(short = 'p', long = "prompt", value_name = "PROMPT")]
    prompt: Option<String>,
    /// Persisted conversation id (optional)
    #[arg(long)]
    conversation: Option<String>,
    /// Resume the latest persisted conversation
    #[arg(long, conflicts_with = "conversation")]
    resume: bool,
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
    /// With --prompt, print the final result as JSON
    #[arg(long)]
    json: bool,
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = AgentArgs::parse_from(
        std::iter::once(OsString::from("lucent agent")).chain(args.iter().cloned()),
    );
    output::finish("lucent agent", output::has_json_flag(args), execute(parsed))
}

struct TurnRequest {
    history: Vec<(String, String)>,
    conversation: Option<String>,
}

enum StreamEvent {
    Chunk(String),
    Result(Value),
    Done,
    Error(String),
}

fn execute(mut args: AgentArgs) -> Result<(), String> {
    if let Some(prompt) = args.prompt.take() {
        return run_once(args, prompt);
    }
    if !io::stdout().is_terminal() || !io::stdin().is_terminal() {
        return Err("interactive TUI requires a terminal; use --prompt in scripts".into());
    }
    run_tui(args)
}

fn stream_events(
    profile: &str,
    server: Option<&str>,
    request: &TurnRequest,
    mut on_event: impl FnMut(StreamEvent),
) -> Result<(), String> {
    let rt = runtime()?;
    rt.block_on(async {
        let (server, http, _) = open_http(profile, server).await?;
        let messages: Vec<Value> = request
            .history
            .iter()
            .map(|(role, content)| json!({ "role": role, "content": content }))
            .collect();
        let mut body = json!({ "messages": messages });
        if let Some(conversation) = &request.conversation {
            body["conversationId"] = json!(conversation);
        }
        let request_body: api::types::StreamMessagesRequest =
            serde_json::from_value(body).map_err(|e| format!("invalid stream request: {e}"))?;
        let url = format!("{server}/api/v1/user/assistant/messages/stream");
        let response = http
            .post(&url)
            .header("Accept", "text/event-stream")
            .header("Content-Type", "application/json")
            .json(&request_body)
            .send()
            .await
            .map_err(|e| format!("assistant request failed: {e}"))?;
        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("assistant request failed ({status}): {text}"));
        }
        let mut stream = response.bytes_stream();
        use futures::StreamExt;
        let mut buffer = String::new();
        let mut event_name = String::new();
        let mut data_lines: Vec<String> = Vec::new();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("stream read failed: {e}"))?;
            buffer.push_str(&String::from_utf8_lossy(&chunk));
            while let Some(index) = buffer.find('\n') {
                let line = buffer[..index].trim_end_matches('\r').to_string();
                buffer.drain(..=index);
                if line.is_empty() {
                    dispatch_event(&event_name, &data_lines, &mut on_event);
                    event_name.clear();
                    data_lines.clear();
                    continue;
                }
                if let Some(rest) = line.strip_prefix("event:") {
                    event_name = rest.trim().to_string();
                } else if let Some(rest) = line.strip_prefix("data:") {
                    data_lines.push(rest.trim_start().to_string());
                }
            }
        }
        if !event_name.is_empty() || !data_lines.is_empty() {
            dispatch_event(&event_name, &data_lines, &mut on_event);
        }
        Ok::<_, String>(())
    })
}

fn dispatch_event(event: &str, data_lines: &[String], on_event: &mut impl FnMut(StreamEvent)) {
    let data = data_lines.join("\n");
    let parsed: Value = serde_json::from_str(&data).unwrap_or(Value::Null);
    match event {
        "chunk" => {
            if let Some(content) = parsed.get("content").and_then(Value::as_str) {
                on_event(StreamEvent::Chunk(content.to_string()));
            }
        }
        "result" => on_event(StreamEvent::Result(parsed)),
        "done" => on_event(StreamEvent::Done),
        "error" => {
            let message = parsed
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("assistant stream error")
                .to_string();
            on_event(StreamEvent::Error(message));
        }
        _ => {}
    }
}

fn load_latest_conversation(
    profile: &str,
    server: Option<&str>,
) -> Result<(Option<String>, Vec<(String, String)>), String> {
    let rt = runtime()?;
    rt.block_on(async {
        let (_, client) = open_session(profile, server).await?;
        let response = client
            .get_latest_conversation()
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to load latest conversation: {e}"))?;
        let Some(inner) = response.0 else {
            return Ok((None, Vec::new()));
        };
        let id = inner.id;
        let history = inner
            .messages
            .into_iter()
            .map(|message| (message.role.to_string(), message.content))
            .collect();
        Ok((Some(id), history))
    })
}

fn run_once(args: AgentArgs, prompt: String) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let mut history = Vec::new();
    let mut conversation = args.conversation.clone();
    if args.resume {
        let (id, prior) = load_latest_conversation(&profile, args.server.as_deref())?;
        let Some(id) = id else {
            return Err("no previous conversation to resume".into());
        };
        conversation = Some(id);
        history = prior;
    }
    history.push(("user".into(), prompt));
    let request = TurnRequest {
        history,
        conversation,
    };
    let mut result = None;
    let mut stream_error = None;
    let format = output::machine(args.json);
    stream_events(
        &profile,
        args.server.as_deref(),
        &request,
        |event| match event {
            StreamEvent::Chunk(content) => {
                if format.is_none() {
                    print!("{content}");
                    use std::io::Write;
                    let _ = io::stdout().flush();
                }
            }
            StreamEvent::Result(value) => result = Some(value),
            StreamEvent::Done => {}
            StreamEvent::Error(message) => stream_error = Some(message),
        },
    )?;
    if format.is_none() {
        println!();
    }
    if let Some(message) = stream_error {
        return Err(message);
    }
    if let Some(format) = format {
        let value = result.unwrap_or(Value::Null);
        output::print_machine(format, &value)?;
    } else if result.is_none() {
        return Err("assistant stream ended without a result event".into());
    }
    Ok(())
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

struct ChatState {
    history: Vec<(String, String)>,
    input: String,
    streaming: bool,
    status: String,
    scroll: u16,
}

fn run_tui(args: AgentArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let mut initial_history = Vec::new();
    let mut conversation = args.conversation.clone();
    let mut initial_status = "Ready. Enter to send, Ctrl+C to quit.".to_string();
    if args.resume {
        let (id, prior) = load_latest_conversation(&profile, args.server.as_deref())?;
        if let Some(id) = id {
            initial_history = prior;
            initial_status = format!("Resumed conversation {id} · Enter to send, Ctrl+C to quit.");
            conversation = Some(id);
        } else {
            initial_status = "No previous conversation; starting a new one.".into();
        }
    }
    let _guard = TuiGuard::enter().map_err(|e| format!("failed to enter TUI: {e}"))?;
    let mut terminal: Terminal<CrosstermBackend<Stdout>> =
        Terminal::new(CrosstermBackend::new(io::stdout()))
            .map_err(|e| format!("failed to create terminal: {e}"))?;
    let mut state = ChatState {
        history: initial_history,
        input: String::new(),
        streaming: false,
        status: initial_status,
        scroll: 0,
    };
    let (tx, rx) = mpsc::channel::<StreamEvent>();
    loop {
        while let Ok(event) = rx.try_recv() {
            match event {
                StreamEvent::Chunk(content) => {
                    if let Some((_, last)) = state.history.last_mut() {
                        last.push_str(&content);
                    }
                    state.scroll = u16::MAX;
                }
                StreamEvent::Result(value) => {
                    let content = value
                        .get("content")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string();
                    if let Some((_, last)) = state.history.last_mut() {
                        *last = content;
                    }
                    let tools = value
                        .get("usedTools")
                        .and_then(Value::as_array)
                        .map(|items| items.len())
                        .unwrap_or(0);
                    let proposals = value
                        .get("proposedActions")
                        .and_then(Value::as_array)
                        .map(|items| items.len())
                        .unwrap_or(0);
                    state.status = if proposals > 0 {
                        format!(
                            "Reply received · {tools} tools · {proposals} proposed actions (use --prompt for JSON)"
                        )
                    } else {
                        format!("Reply received · {tools} tools")
                    };
                    state.scroll = u16::MAX;
                }
                StreamEvent::Done => {
                    state.streaming = false;
                }
                StreamEvent::Error(message) => {
                    state.streaming = false;
                    state.status = format!("Error: {message}");
                    state
                        .history
                        .push(("assistant".into(), format!("Error: {message}")));
                }
            }
        }

        terminal
            .draw(|frame| draw_chat(frame, &state, conversation.as_deref()))
            .map_err(|e| format!("failed to draw TUI: {e}"))?;

        if !event::poll(std::time::Duration::from_millis(80))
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
            KeyCode::Char('c') if key.modifiers.contains(KeyModifiers::CONTROL) => break,
            KeyCode::PageUp => state.scroll = state.scroll.saturating_sub(10),
            KeyCode::PageDown => state.scroll = state.scroll.saturating_add(10),
            KeyCode::Esc if !state.streaming => break,
            KeyCode::Enter if !state.streaming => {
                let prompt = state.input.trim().to_string();
                if prompt.is_empty() {
                    continue;
                }
                state.input.clear();
                state.history.push(("user".into(), prompt));
                state.history.push(("assistant".into(), String::new()));
                state.streaming = true;
                state.status = "Thinking…".into();
                state.scroll = u16::MAX;
                let request = TurnRequest {
                    history: state.history[..state.history.len() - 1].to_vec(),
                    conversation: conversation.clone(),
                };
                let tx = tx.clone();
                let thread_profile = profile.clone();
                let server = args.server.clone();
                std::thread::spawn(move || {
                    let result =
                        stream_events(&thread_profile, server.as_deref(), &request, |event| {
                            let _ = tx.send(event);
                        });
                    if let Err(message) = result {
                        let _ = tx.send(StreamEvent::Error(message));
                        let _ = tx.send(StreamEvent::Done);
                    }
                });
            }
            KeyCode::Backspace if !state.streaming => {
                state.input.pop();
            }
            KeyCode::Char(ch) if !state.streaming => state.input.push(ch),
            _ => {}
        }
    }
    Ok(())
}

fn draw_chat(frame: &mut Frame, state: &ChatState, conversation: Option<&str>) {
    let area = frame.area();
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(1),
            Constraint::Min(3),
            Constraint::Length(3),
            Constraint::Length(1),
        ])
        .split(area);

    let header = if let Some(conversation) = conversation {
        format!("Lucent Agent · conversation {conversation}")
    } else {
        "Lucent Agent".to_string()
    };
    frame.render_widget(
        Paragraph::new(header).style(Style::default().add_modifier(Modifier::BOLD)),
        chunks[0],
    );

    let mut lines: Vec<Line> = Vec::new();
    for (role, content) in &state.history {
        let (label, style) = match role.as_str() {
            "user" => ("You", Style::default().add_modifier(Modifier::BOLD)),
            _ => ("Assistant", Style::default().add_modifier(Modifier::BOLD)),
        };
        lines.push(Line::from(Span::styled(format!("{label}:"), style)));
        for text_line in content.lines() {
            lines.push(Line::from(format!("  {text_line}")));
        }
        if content.is_empty() {
            lines.push(Line::from("  …"));
        } else {
            lines.push(Line::from(""));
        }
    }
    if lines.is_empty() {
        lines.push(Line::from(
            "Ask about your health records, medicines or daily plan.",
        ));
    }
    let scroll = if state.scroll == u16::MAX {
        // Approximate wrapping line count so the latest reply stays visible.
        let width = chunks[1].width.max(1) as usize;
        let wrapped: usize = lines
            .iter()
            .map(|line| {
                let len = line.width();
                if len == 0 {
                    1
                } else {
                    (len + width - 1) / width
                }
            })
            .sum();
        wrapped.saturating_sub(chunks[1].height as usize) as u16
    } else {
        state.scroll
    };
    frame.render_widget(
        Paragraph::new(lines)
            .wrap(Wrap { trim: false })
            .scroll((scroll, 0))
            .block(Block::default().borders(Borders::ALL)),
        chunks[1],
    );

    let input = format!("› {}", state.input);
    let cursor_hint = if state.streaming {
        " · streaming…"
    } else {
        ""
    };
    frame.render_widget(
        Paragraph::new(format!("{input}{cursor_hint}"))
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::ALL)),
        chunks[2],
    );

    frame.render_widget(
        Paragraph::new(format!(
            "{} · Enter send · PgUp/PgDn scroll · Ctrl+C quit",
            state.status
        ))
        .wrap(Wrap { trim: false }),
        chunks[3],
    );
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <AgentArgs as CommandFactory>::command().name("agent")
}
