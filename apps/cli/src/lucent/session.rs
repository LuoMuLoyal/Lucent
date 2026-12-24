use crate::api;
use cli_core::config::Config;
use serde::{Deserialize, Serialize};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const KEYRING_SERVICE: &str = "lucent-cli";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct StoredTokens {
    pub server: String,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
}

pub(crate) fn runtime() -> Result<tokio::runtime::Runtime, String> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("failed to create async runtime: {e}"))
}

pub(crate) fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn keyring_entry(profile: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, profile)
        .map_err(|e| format!("failed to initialize keyring: {e}"))
}

pub(crate) fn load_tokens(profile: &str) -> Result<Option<StoredTokens>, String> {
    let entry = keyring_entry(profile)?;
    match entry.get_password() {
        Ok(raw) => serde_json::from_str(&raw)
            .map(Some)
            .map_err(|e| format!("failed to parse stored credentials: {e}")),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("failed to read stored credentials: {e}")),
    }
}

pub(crate) fn save_tokens(profile: &str, tokens: &StoredTokens) -> Result<(), String> {
    let raw = serde_json::to_string(tokens)
        .map_err(|e| format!("failed to serialize credentials: {e}"))?;
    keyring_entry(profile)?
        .set_password(&raw)
        .map_err(|e| format!("failed to write to keyring: {e}"))
}

pub(crate) fn delete_tokens(profile: &str) -> Result<bool, String> {
    match keyring_entry(profile)?.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(format!("failed to delete stored credentials: {e}")),
    }
}

pub(crate) fn env_server() -> Option<String> {
    std::env::var("LUCENT_SERVER")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub(crate) fn resolve_server(profile: &str, server_override: Option<&str>) -> String {
    let config = Config::load();
    config.resolve_server(Some(profile), server_override, env_server().as_deref())
}

fn authorized_http(access_token: &str) -> Result<reqwest::Client, String> {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        reqwest::header::AUTHORIZATION,
        reqwest::header::HeaderValue::from_str(&format!("Bearer {access_token}"))
            .map_err(|e| format!("token cannot be converted to header: {e}"))?,
    );
    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("failed to create HTTP client: {e}"))
}

/// Open an authenticated raw HTTP client (for SSE endpoints not covered by the generated client).
pub(crate) async fn open_http(
    profile: &str,
    server_override: Option<&str>,
) -> Result<(String, reqwest::Client, StoredTokens), String> {
    let tokens = load_tokens(profile)?
        .ok_or_else(|| format!("not signed in (profile {profile}); run `lucent login` first"))?;
    let server = server_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(cli_core::config::normalize_server)
        .unwrap_or_else(|| {
            let config = Config::load();
            config.resolve_server(Some(profile), None, env_server().as_deref())
        });
    let tokens = if now_unix() + 30 >= tokens.expires_at {
        refresh_tokens(profile, &tokens, &server).await?
    } else {
        tokens
    };
    let http = authorized_http(&tokens.access_token)?;
    Ok((server, http, tokens))
}

/// Open an authenticated Lucent API client, refreshing the access token when needed.
pub(crate) async fn open_session(
    profile: &str,
    server_override: Option<&str>,
) -> Result<(String, api::Client), String> {
    let (server, http, _) = open_http(profile, server_override).await?;
    let client = api::Client::new_with_client(&server, http);
    Ok((server, client))
}

pub(crate) async fn refresh_tokens(
    profile: &str,
    tokens: &StoredTokens,
    server: &str,
) -> Result<StoredTokens, String> {
    use std::str::FromStr;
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
