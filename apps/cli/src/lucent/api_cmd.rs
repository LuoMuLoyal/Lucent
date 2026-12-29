use crate::lucent::output;
use crate::lucent::session::{open_http, resolve_profile, runtime};
use clap::Parser;
use serde_json::{Map, Value};
use std::ffi::OsString;
use std::io::Read;
use std::process::ExitCode;

#[derive(Debug, Parser)]
#[command(
    name = "lucent api",
    about = "Make an authenticated Lucent REST API request"
)]
struct ApiArgs {
    /// Endpoint path (for example /api/v1/user/account)
    endpoint: String,
    /// HTTP method (defaults to GET, or POST when a body is supplied)
    #[arg(short = 'X', long = "method")]
    method: Option<String>,
    /// String field for the JSON body (repeatable)
    #[arg(short = 'f', long = "field", value_name = "KEY=VALUE")]
    fields: Vec<String>,
    /// Read the JSON request body from a file, or `-` for stdin
    #[arg(long, value_name = "FILE")]
    input: Option<String>,
    /// Print response status and headers before the body
    #[arg(long)]
    include: bool,
    /// Print JSON output
    #[arg(long)]
    json: bool,
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <ApiArgs as CommandFactory>::command().name("api")
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = ApiArgs::parse_from(
        std::iter::once(OsString::from("lucent api")).chain(args.iter().cloned()),
    );
    output::finish("lucent api", output::has_json_flag(args), execute(parsed))
}

fn read_input(input: &str) -> Result<Value, String> {
    let text = if input == "-" {
        let mut buffer = String::new();
        std::io::stdin()
            .read_to_string(&mut buffer)
            .map_err(|e| format!("failed to read stdin: {e}"))?;
        buffer
    } else {
        std::fs::read_to_string(input).map_err(|e| format!("failed to read {input}: {e}"))?
    };
    serde_json::from_str(&text).map_err(|e| format!("invalid JSON body: {e}"))
}

fn execute(args: ApiArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let mut body: Option<Value> = match &args.input {
        Some(input) => Some(read_input(input)?),
        None => None,
    };
    if !args.fields.is_empty() {
        let mut map = match body.take() {
            Some(Value::Object(map)) => map,
            Some(_) => {
                return Err("--input must be a JSON object when combined with --field".into());
            }
            None => Map::new(),
        };
        for field in &args.fields {
            let (key, value) = field
                .split_once('=')
                .ok_or_else(|| format!("invalid --field `{field}` (expected key=value)"))?;
            map.insert(key.to_string(), Value::String(value.to_string()));
        }
        body = Some(Value::Object(map));
    }
    let method = match args.method {
        Some(method) => method.to_ascii_uppercase(),
        None if body.is_some() => "POST".into(),
        None => "GET".into(),
    };
    let method = reqwest::Method::from_bytes(method.as_bytes())
        .map_err(|e| format!("invalid HTTP method `{method}`: {e}"))?;

    let rt = runtime()?;
    let (status, headers, text) = rt.block_on(async {
        let (server, http, _) = open_http(&profile, args.server.as_deref()).await?;
        let url = if args.endpoint.starts_with("http://") || args.endpoint.starts_with("https://") {
            if !args.endpoint.starts_with(&server) {
                return Err(format!(
                    "absolute URL must target the configured server ({server})"
                ));
            }
            args.endpoint.clone()
        } else {
            format!("{server}/{}", args.endpoint.trim_start_matches('/'))
        };
        let mut request = http
            .request(method, &url)
            .header("Accept", "application/json")
            .header(
                "User-Agent",
                format!("lucent/{}", env!("CARGO_PKG_VERSION")),
            );
        if let Some(body) = &body {
            request = request
                .header("Content-Type", "application/json")
                .json(body);
        }
        let response = request
            .send()
            .await
            .map_err(|e| format!("request failed: {e}"))?;
        let status = response.status();
        let headers = response.headers().clone();
        let text = response
            .text()
            .await
            .map_err(|e| format!("failed to read response: {e}"))?;
        Ok::<_, String>((status, headers, text))
    })?;

    if args.include {
        println!("HTTP {status}");
        for (name, value) in &headers {
            if let Ok(value) = value.to_str() {
                println!("{name}: {value}");
            }
        }
        println!();
    }
    if !status.is_success() {
        return Err(format!("HTTP {status}: {text}"));
    }
    match serde_json::from_str::<Value>(&text) {
        Ok(value) => {
            if let Some(format) = output::machine(args.json) {
                output::print_machine(format, &value)?;
            } else {
                output::print_machine(output::MachineFormat::Json, &value)?;
            }
        }
        Err(_) => print!("{text}"),
    }
    Ok(())
}
