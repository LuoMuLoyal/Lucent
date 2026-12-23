use crate::api;
use clap::Parser;
use cli_core::config::Config;
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::process::ExitCode;
use std::str::FromStr;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const KEYRING_SERVICE: &str = "lucent-cli";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredTokens {
    server: String,
    access_token: String,
    refresh_token: String,
    expires_at: i64,
}

#[derive(Debug, Parser)]
#[command(name = "lucent login", about = "Sign in to your Lucent account")]
struct LoginArgs {
    /// Config profile
    #[arg(long, default_value = "default")]
    profile: String,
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
    #[arg(long, default_value = "default")]
    profile: String,
}

#[derive(Debug, Parser)]
#[command(name = "lucent whoami", about = "Show the signed-in account")]
struct WhoamiArgs {
    #[arg(long, default_value = "default")]
    profile: String,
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
    #[arg(long, default_value = "default")]
    profile: String,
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

fn runtime() -> Result<tokio::runtime::Runtime, String> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("failed to create async runtime: {e}"))
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn keyring_entry(profile: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, profile)
        .map_err(|e| format!("failed to initialize keyring: {e}"))
}

fn load_tokens(profile: &str) -> Result<Option<StoredTokens>, String> {
    let entry = keyring_entry(profile)?;
    match entry.get_password() {
        Ok(raw) => serde_json::from_str(&raw)
            .map(Some)
            .map_err(|e| format!("failed to parse stored credentials: {e}")),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("failed to read stored credentials: {e}")),
    }
}

fn save_tokens(profile: &str, tokens: &StoredTokens) -> Result<(), String> {
    let raw = serde_json::to_string(tokens)
        .map_err(|e| format!("failed to serialize credentials: {e}"))?;
    keyring_entry(profile)?
        .set_password(&raw)
        .map_err(|e| format!("failed to write to keyring: {e}"))
}

fn delete_tokens(profile: &str) -> Result<bool, String> {
    match keyring_entry(profile)?.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("failed to delete stored credentials: {e}")),
    }
}

fn env_server() -> Option<String> {
    std::env::var("LUCENT_SERVER")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

fn execute_login(args: LoginArgs) -> Result<(), String> {
    let config = Config::load();
    let server = config.resolve_server(
        Some(&args.profile),
        args.server.as_deref(),
        env_server().as_deref(),
    );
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
    save_tokens(&args.profile, &tokens)?;

    let mut config = Config::load();
    config.upsert_profile(&args.profile, &server);
    config.current_profile = Some(args.profile.clone());
    config.save()?;

    let who = response
        .user
        .email
        .or(response.user.nickname)
        .unwrap_or(response.user.id);
    println!("Signed in as {who} @ {server} (profile {})", args.profile);
    Ok(())
}

fn execute_logout(args: LogoutArgs) -> Result<(), String> {
    let removed = delete_tokens(&args.profile)?;
    if removed {
        println!("Signed out (profile {})", args.profile);
    } else {
        println!("Profile {} is not signed in", args.profile);
    }
    Ok(())
}

fn execute_status(args: StatusArgs) -> Result<(), String> {
    let tokens = load_tokens(&args.profile)?;
    if args.json {
        let value = tokens.as_ref().map(|tokens| {
            serde_json::json!({
                "profile": args.profile,
                "logged_in": true,
                "server": tokens.server,
                "expires_at": tokens.expires_at,
                "expired": now_unix() >= tokens.expires_at,
            })
        });
        println!(
            "{}",
            serde_json::to_string_pretty(&value.unwrap_or_else(|| {
                serde_json::json!({"profile": args.profile, "logged_in": false})
            }))
            .map_err(|e| e.to_string())?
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
                "Signed in: profile={} server={} token_tail={} ({expiry})",
                args.profile,
                tokens.server,
                tokens
                    .access_token
                    .chars()
                    .rev()
                    .take(6)
                    .collect::<String>()
            );
        }
        None => println!("Not signed in (profile {})", args.profile),
    }
    Ok(())
}

fn execute_whoami(args: WhoamiArgs) -> Result<(), String> {
    let tokens = load_tokens(&args.profile)?.ok_or_else(|| {
        format!(
            "not signed in (profile {}); run `lucent login` first",
            args.profile
        )
    })?;
    let server = args
        .server
        .or_else(env_server)
        .unwrap_or_else(|| tokens.server.clone());

    let rt = runtime()?;
    let account = rt.block_on(async {
        let tokens = if now_unix() + 30 >= tokens.expires_at {
            refresh_tokens(&args.profile, &tokens, &server).await?
        } else {
            tokens
        };
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(
            reqwest::header::AUTHORIZATION,
            reqwest::header::HeaderValue::from_str(&format!("Bearer {}", tokens.access_token))
                .map_err(|e| format!("token cannot be converted to header: {e}"))?,
        );
        let http = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|e| format!("failed to create HTTP client: {e}"))?;
        let client = api::Client::new_with_client(&server, http);
        client
            .get_account()
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("failed to fetch account: {e}"))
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

async fn refresh_tokens(
    profile: &str,
    tokens: &StoredTokens,
    server: &str,
) -> Result<StoredTokens, String> {
    let client =
        api::Client::new(server).map_err(|e| format!("failed to create HTTP client: {e}"))?;
    let body = api::types::RefreshSessionRequest {
        refresh_token: api::types::RefreshSessionRequestRefreshToken::from_str(
            &tokens.refresh_token,
        )
        .map_err(|e| format!("invalid refresh token: {e}"))?,
    };
    let response = client
        .refresh_session(&body)
        .await
        .map(|response| response.into_inner())
        .map_err(|e| format!("failed to refresh session: {e}"))?;
    let updated = StoredTokens {
        server: server.to_string(),
        access_token: response.access_token,
        refresh_token: response.refresh_token,
        expires_at: now_unix() + response.expires_in as i64,
    };
    save_tokens(profile, &updated)?;
    Ok(updated)
}
