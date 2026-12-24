use crate::api;
use crate::lucent::output;
use crate::lucent::session::{
    StoredTokens, client_with_token, delete_tokens, env_token, load_tokens, now_unix, open_session,
    refresh_tokens, resolve_profile, resolve_server, runtime, save_tokens,
};
use clap::Parser;
use cli_core::config::Config;
use serde::Serialize;
use std::collections::BTreeSet;
use std::ffi::OsString;
use std::io::Read;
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
    #[arg(long, conflicts_with_all = ["email", "with_token"])]
    password_stdin: bool,
    /// Read an access token from stdin instead of email/password (non-interactive)
    #[arg(long, conflicts_with_all = ["email", "password_stdin"])]
    with_token: bool,
}

#[derive(Debug, Parser)]
#[command(
    name = "lucent logout",
    about = "Sign out and remove local credentials"
)]
struct LogoutArgs {
    #[arg(long)]
    profile: Option<String>,
    /// Sign out of every profile stored in config.toml
    #[arg(long, conflicts_with = "profile")]
    all: bool,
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
    /// Print the full access token instead of only the last characters
    #[arg(long)]
    show_token: bool,
}

#[derive(Debug, Parser)]
#[command(
    name = "lucent auth token",
    about = "Print the access token for the active profile"
)]
struct TokenArgs {
    #[arg(long)]
    profile: Option<String>,
}

#[derive(Debug, Parser)]
#[command(
    name = "lucent auth refresh",
    about = "Refresh the stored access token"
)]
struct RefreshArgs {
    #[arg(long)]
    profile: Option<String>,
    #[arg(long)]
    json: bool,
}

pub fn run_login(args: &[OsString]) -> ExitCode {
    let parsed = LoginArgs::parse_from(
        std::iter::once(OsString::from("lucent login")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent login",
        output::has_json_flag(args),
        execute_login(parsed),
    )
}

pub fn run_logout(args: &[OsString]) -> ExitCode {
    let parsed = LogoutArgs::parse_from(
        std::iter::once(OsString::from("lucent logout")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent logout",
        output::has_json_flag(args),
        execute_logout(parsed),
    )
}

pub fn run_whoami(args: &[OsString]) -> ExitCode {
    let parsed = WhoamiArgs::parse_from(
        std::iter::once(OsString::from("lucent whoami")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent whoami",
        output::has_json_flag(args),
        execute_whoami(parsed),
    )
}

pub fn run_auth_status(args: &[OsString]) -> ExitCode {
    let parsed = StatusArgs::parse_from(
        std::iter::once(OsString::from("lucent auth status")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent auth status",
        output::has_json_flag(args),
        execute_status(parsed),
    )
}

pub fn run_auth_token(args: &[OsString]) -> ExitCode {
    let parsed = TokenArgs::parse_from(
        std::iter::once(OsString::from("lucent auth token")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent auth token",
        output::has_json_flag(args),
        execute_token(parsed),
    )
}

pub fn run_auth_refresh(args: &[OsString]) -> ExitCode {
    let parsed = RefreshArgs::parse_from(
        std::iter::once(OsString::from("lucent auth refresh")).chain(args.iter().cloned()),
    );
    output::finish(
        "lucent auth refresh",
        output::has_json_flag(args),
        execute_refresh(parsed),
    )
}

fn execute_login(args: LoginArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let server = resolve_server(&profile, args.server.as_deref());
    if args.with_token {
        return login_with_token(&profile, &server);
    }
    if output::no_input() && (args.email.is_none() || !args.password_stdin) {
        return Err(
            "--no-input requires --email and --password-stdin (or use --with-token)".into(),
        );
    }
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

fn login_with_token(profile: &str, server: &str) -> Result<(), String> {
    let mut token = String::new();
    std::io::stdin()
        .read_to_string(&mut token)
        .map_err(|e| format!("failed to read token from stdin: {e}"))?;
    let token = token.trim().to_string();
    if token.is_empty() {
        return Err("no token provided on stdin".into());
    }
    let rt = runtime()?;
    let who = rt.block_on(async {
        let client = client_with_token(server, &token)?;
        let account = client
            .get_account()
            .await
            .map(|response| response.into_inner())
            .map_err(|e| format!("token verification failed: {e}"))?;
        Ok::<_, String>(account.email.or(account.nickname).unwrap_or(account.id))
    })?;
    let tokens = StoredTokens {
        server: server.to_string(),
        access_token: token,
        refresh_token: String::new(),
        expires_at: i64::MAX,
    };
    save_tokens(profile, &tokens)?;
    let mut config = Config::load();
    config.upsert_profile(profile, server);
    config.current_profile = Some(profile.to_string());
    config.save()?;
    println!("Signed in as {who} @ {server} (profile {profile}, token)");
    Ok(())
}

fn execute_logout(args: LogoutArgs) -> Result<(), String> {
    if args.all {
        let config = Config::load();
        let mut profiles: BTreeSet<String> = config.profiles.keys().cloned().collect();
        if let Some(current) = &config.current_profile {
            profiles.insert(current.clone());
        }
        profiles.insert(resolve_profile(None));
        profiles.insert("default".to_string());
        let mut removed = 0;
        for profile in &profiles {
            if delete_tokens(profile)? {
                removed += 1;
            }
        }
        println!("Signed out of {removed} profile(s)");
        return Ok(());
    }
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
        #[serde(skip_serializing_if = "Option::is_none")]
        token: Option<&'a str>,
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
    let full_token = env
        .as_deref()
        .or_else(|| tokens.as_ref().map(|tokens| tokens.access_token.as_str()));
    if let Some(format) = output::machine(args.json) {
        let status = StatusJson {
            profile: &profile,
            logged_in: source.is_some(),
            source,
            server,
            expires_at: tokens.as_ref().map(|tokens| tokens.expires_at),
            expired: tokens
                .as_ref()
                .map(|tokens| now_unix() >= tokens.expires_at),
            token: if args.show_token { full_token } else { None },
        };
        output::print_machine(format, &status)?;
        return Ok(());
    }
    let mask = |token: &str| -> String {
        if args.show_token {
            token.to_string()
        } else {
            token
                .chars()
                .rev()
                .take(6)
                .collect::<String>()
                .chars()
                .rev()
                .collect()
        }
    };
    if let Some(token) = env {
        println!(
            "Signed in via LUCENT_TOKEN: profile={profile} server={} token_tail={}",
            server.unwrap_or_default(),
            mask(&token)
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
                mask(&tokens.access_token)
            );
        }
        None => println!("Not signed in (profile {profile})"),
    }
    Ok(())
}

fn execute_token(args: TokenArgs) -> Result<(), String> {
    let profile = resolve_profile(args.profile.as_deref());
    let token = if let Some(token) = env_token() {
        token
    } else {
        let tokens = load_tokens(&profile)?.ok_or_else(|| {
            format!("not signed in (profile {profile}); run `lucent login` first")
        })?;
        if now_unix() + 30 >= tokens.expires_at {
            let server = resolve_server(&profile, None);
            let rt = runtime()?;
            rt.block_on(refresh_tokens(&profile, &tokens, &server))?
                .access_token
        } else {
            tokens.access_token
        }
    };
    println!("{token}");
    Ok(())
}

fn execute_refresh(args: RefreshArgs) -> Result<(), String> {
    if env_token().is_some() {
        return Err("cannot refresh a LUCENT_TOKEN session".into());
    }
    let profile = resolve_profile(args.profile.as_deref());
    let tokens = load_tokens(&profile)?
        .ok_or_else(|| format!("not signed in (profile {profile}); run `lucent login` first"))?;
    let server = resolve_server(&profile, None);
    let rt = runtime()?;
    let updated = rt.block_on(refresh_tokens(&profile, &tokens, &server))?;
    if let Some(format) = output::machine(args.json) {
        output::print_machine(
            format,
            &serde_json::json!({
                "profile": profile,
                "server": server,
                "expiresAt": updated.expires_at,
            }),
        )?;
    } else {
        let remaining = updated.expires_at - now_unix();
        println!(
            "Refreshed access token for profile {profile} @ {server} (expires in ~{remaining}s)"
        );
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

    if let Some(format) = output::machine(args.json) {
        output::print_machine(
            format,
            &serde_json::json!({
                "id": account.id,
                "email": account.email,
                "nickname": account.nickname,
                "server": server,
            }),
        )?;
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

pub fn command_token() -> clap::Command {
    use clap::CommandFactory;
    <TokenArgs as CommandFactory>::command().name("token")
}

pub fn command_refresh() -> clap::Command {
    use clap::CommandFactory;
    <RefreshArgs as CommandFactory>::command().name("refresh")
}
