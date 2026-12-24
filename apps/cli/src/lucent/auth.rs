use crate::api;
use crate::lucent::session::{
    StoredTokens, delete_tokens, env_token, load_tokens, now_unix, open_session, resolve_profile,
    resolve_server, runtime, save_tokens,
};
use clap::Parser;
use cli_core::config::Config;
use serde::Serialize;
use std::ffi::OsString;
use std::process::ExitCode;
use std::str::FromStr;

#[derive(Debug, Parser)]
#[command(name = "lucent login", about = "Sign in to your Lucent account")]
struct LoginArgs {
    /// Config profile
    #[arg(long)]
    profile: Option<String>,
    /// Lucent server URL
    #[arg(long)]
    server: Option<String>,
    /// Email address
    #[arg(long)]
    email: Option<String>,
    /// Read password from stdin (non-interactive)
    #[arg(long)]
    password_stdin: bool,
}

#[derive(Debug, Parser)]
#[command(
    name = "lucent logout",
    about = "Sign out and remove local credentials"
)]
struct LogoutArgs {
    #[arg(long)]
    profile: Option<String>,
}

#[derive(Debug, Parser)]
#[command(name = "lucent whoami", about = "Show the signed-in account")]
struct WhoamiArgs {
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    server: Option<String>,
    #[arg(long)]
    json: bool,
}

#[derive(Debug, Parser)]
#[command(
    name = "lucent auth status",
    about = "Show local authentication status"
)]
struct StatusArgs {
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    json: bool,
}

pub fn run_login(args: &[OsString]) -> ExitCode {
    let parsed = LoginArgs::parse_from(
        std::iter::once(OsString::from("lucent login")).chain(args.iter().cloned()),
    );
    finish(execute_login(parsed))
}

pub fn run_logout(args: &[OsString]) -> ExitCode {
    let parsed = LogoutArgs::parse_from(
        std::iter::once(OsString::from("lucent logout")).chain(args.iter().cloned()),
    );
    finish(execute_logout(parsed))
}

pub fn run_whoami(args: &[OsString]) -> ExitCode {
    let parsed = WhoamiArgs::parse_from(
        std::iter::once(OsString::from("lucent whoami")).chain(args.iter().cloned()),
    );
    finish(execute_whoami(parsed))
}

pub fn run_auth_status(args: &[OsString]) -> ExitCode {
    let parsed = StatusArgs::parse_from(
        std::iter::once(OsString::from("lucent auth status")).chain(args.iter().cloned()),
    );
    finish(execute_status(parsed))
}

fn finish(result: Result<(), String>) -> ExitCode {
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn execute_login(args: LoginArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let server = resolve_server(&profile, args.server.as_deref());
    let email = match args.email {
        Some(email) => email,
        None => inquire::Text::new("Email")
            .prompt()
            .map_err(|e| format!("failed to read email: {e}"))?,
    };
    let password = if args.password_stdin {
        let mut line = String::new();
        std::io::stdin()
            .read_line(&mut line)
            .map_err(|e| format!("failed to read password from stdin: {e}"))?;
        line.trim_end_matches(['\r', '\n']).to_string()
    } else {
        rpassword::prompt_password("Password: ")
            .map_err(|e| format!("failed to read password: {e}"))?
    };

    let rt = runtime()?;
    let response = rt.block_on(async {
        let client =
            api::Client::new(&server).map_err(|e| format!("failed to create HTTP client: {e}"))?;
        let body = api::types::LoginRequest {
            captcha_token: None,
            code: None,
            email: api::types::LoginRequestEmail::from_str(&email)
                .map_err(|e| format!("invalid email: {e}"))?,
            password: Some(
                api::types::LoginRequestPassword::from_str(&password)
                    .map_err(|e| format!("invalid password: {e}"))?,
            ),
        };
        client
            .login(&body)
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("login failed: {e}"))
    })?;

    let tokens = StoredTokens {
        server: server.clone(),
        access_token: response.tokens.access_token,
        refresh_token: response.tokens.refresh_token,
        expires_at: now_unix() + response.tokens.expires_in as i64,
    };
    save_tokens(&profile, &tokens)?;

    let mut config = Config::load();
    config.upsert_profile(&profile, &server);
    config.current_profile = Some(profile.clone());
    config.save()?;

    let who = response
        .user
        .email
        .or(response.user.nickname)
        .unwrap_or(response.user.id);
    println!("Signed in as {who} @ {server} (profile {profile})");
    Ok(())
}

fn execute_logout(args: LogoutArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let removed = delete_tokens(&profile)?;
    if removed {
        println!("Signed out (profile {profile})");
    } else {
        println!("Profile {profile} is not signed in");
    }
    Ok(())
}

fn execute_status(args: StatusArgs) -> Result<(), String> {
    #[derive(Serialize)]
    struct StatusJson<'a> {
        profile: &'a str,
        logged_in: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<&'a str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        server: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        expires_at: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        expired: Option<bool>,
    }

    let profile = resolve_profile(args.profile.as_deref());
    let env = env_token();
    let tokens = if env.is_some() {
        None
    } else {
        load_tokens(&profile)?
    };
    let source = if env.is_some() {
        Some("env")
    } else if tokens.is_some() {
        Some("keyring")
    } else {
        None
    };
    let server = if env.is_some() {
        Some(resolve_server(&profile, None))
    } else {
        tokens.as_ref().map(|tokens| tokens.server.clone())
    };
    if args.json {
        let status = StatusJson {
            profile: &profile,
            logged_in: source.is_some(),
            source,
            server,
            expires_at: tokens.as_ref().map(|tokens| tokens.expires_at),
            expired: tokens
                .as_ref()
                .map(|tokens| now_unix() >= tokens.expires_at),
        };
        println!(
            "{}",
            serde_json::to_string_pretty(&status).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    if let Some(token) = env {
        let tail: String = token
            .chars()
            .rev()
            .take(6)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        println!(
            "Signed in via LUCENT_TOKEN: profile={profile} server={} token_tail={tail}",
            server.unwrap_or_default()
        );
        return Ok(());
    }
    match tokens {
        Some(tokens) => {
            let remaining = tokens.expires_at - now_unix();
            let expiry = if remaining > 0 {
                format!("access token expires in ~{remaining}s")
            } else {
                "access token expired (will refresh on next request)".to_string()
            };
            println!(
                "Signed in: profile={profile} server={} token_tail={} ({expiry})",
                tokens.server,
                tokens
                    .access_token
                    .chars()
                    .rev()
                    .take(6)
                    .collect::<String>()
            );
        }
        None => println!("Not signed in (profile {profile})"),
    }
    Ok(())
}

fn execute_whoami(args: WhoamiArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let rt = runtime()?;
    let (server, account) = rt.block_on(async {
        let (server, client) = open_session(&profile, args.server.as_deref()).await?;
        let account = client
            .get_account()
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to fetch account: {e}"))?;
        Ok::<_, String>((server, account))
    })?;

    if args.json {
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "id": account.id,
                "email": account.email,
                "nickname": account.nickname,
                "server": server,
            }))
            .map_err(|e| e.to_string())?
        );
    } else {
        let name = account
            .nickname
            .or(account.email)
            .unwrap_or_else(|| account.id.clone());
        println!("{name} ({}) @ {server}", account.id);
    }
    Ok(())
}

pub fn command_login() -> clap::Command {
    use clap::CommandFactory;
    <LoginArgs as CommandFactory>::command().name("login")
}

pub fn command_logout() -> clap::Command {
    use clap::CommandFactory;
    <LogoutArgs as CommandFactory>::command().name("logout")
}

pub fn command_whoami() -> clap::Command {
    use clap::CommandFactory;
    <WhoamiArgs as CommandFactory>::command().name("whoami")
}

pub fn command_status() -> clap::Command {
    use clap::CommandFactory;
    <StatusArgs as CommandFactory>::command().name("status")
}
