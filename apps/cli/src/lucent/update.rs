use clap::Parser;
use flate2::read::{DeflateDecoder, GzDecoder};
use serde_json::{Value, json};
use std::cmp::Ordering;
use std::ffi::OsString;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

const DEFAULT_API: &str = "https://api.github.com/repos/LuoMuLoyal/Lucent/releases/latest";

#[derive(Debug, Parser)]
#[command(name = "lucent update", about = "Update lucent from GitHub Releases")]
struct UpdateArgs {
    /// Only check whether a newer release exists
    #[arg(long)]
    check: bool,
    /// Reinstall the latest release even when it is not newer
    #[arg(long)]
    force: bool,
    #[arg(long)]
    json: bool,
}

pub fn command() -> clap::Command {
    use clap::CommandFactory;
    <UpdateArgs as CommandFactory>::command().name("update")
}

pub fn run(args: &[OsString]) -> ExitCode {
    let parsed = UpdateArgs::parse_from(
        std::iter::once(OsString::from("lucent update")).chain(args.iter().cloned()),
    );
    match execute(parsed) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("lucent update: {message}");
            ExitCode::FAILURE
        }
    }
}

struct ReleaseAsset {
    name: String,
    url: String,
}

fn execute(args: UpdateArgs) -> Result<(), String> {
    let current = env!("CARGO_PKG_VERSION");
    let api = std::env::var("LUCENT_UPDATE_API").unwrap_or_else(|_| DEFAULT_API.to_string());
    let client = reqwest::blocking::Client::builder()
        .user_agent(format!("lucent/{current}"))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("failed to create HTTP client: {e}"))?;

    let response = client
        .get(&api)
        .header("Accept", "application/vnd.github+json")
        .send()
        .map_err(|e| format!("failed to query latest release: {e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().unwrap_or_default();
        return Err(format!("release query failed ({status}): {body}"));
    }
    let release: Value = response
        .json()
        .map_err(|e| format!("invalid release response: {e}"))?;
    let latest = release["tag_name"]
        .as_str()
        .ok_or_else(|| "release response is missing tag_name".to_string())?
        .to_string();
    let assets: Vec<ReleaseAsset> = release["assets"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    Some(ReleaseAsset {
                        name: item["name"].as_str()?.to_string(),
                        url: item["browser_download_url"].as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let newer = cli_core::update::compare_versions(&latest, current) == Ordering::Greater;
    if args.check {
        if args.json {
            println!(
                "{}",
                serde_json::to_string_pretty(&json!({
                    "current": current,
                    "latest": latest,
                    "updateAvailable": newer,
                }))
                .map_err(|e| format!("failed to serialize output: {e}"))?
            );
        } else {
            println!("Current version: {current}");
            println!("Latest release: {latest}");
            if newer {
                println!("Update available. Run `lucent update`.");
            } else {
                println!("lucent is up to date.");
            }
        }
        return Ok(());
    }
    if !newer && !args.force {
        if args.json {
            println!(
                "{}",
                serde_json::to_string_pretty(&json!({
                    "current": current,
                    "latest": latest,
                    "updated": false,
                }))
                .map_err(|e| format!("failed to serialize output: {e}"))?
            );
        } else {
            println!("lucent {current} is up to date (latest release {latest}).");
        }
        return Ok(());
    }

    let target = cli_core::update::host_target();
    let names: Vec<String> = assets.iter().map(|asset| asset.name.clone()).collect();
    let index = cli_core::update::select_release_asset(&names, &target).ok_or_else(|| {
        format!(
            "release {latest} has no supported asset for {target} (looked for .tar.gz, .zip or a bare executable)"
        )
    })?;
    let asset = &assets[index];
    let checksum_url = cli_core::update::checksum_asset_candidates(&asset.name)
        .into_iter()
        .find_map(|candidate| {
            assets
                .iter()
                .find(|item| item.name.eq_ignore_ascii_case(&candidate))
                .map(|item| item.url.clone())
        });
    let checksum_text = match checksum_url {
        Some(url) => {
            let response = client
                .get(&url)
                .send()
                .map_err(|e| format!("failed to download checksum: {e}"))?;
            if !response.status().is_success() {
                return Err(format!("checksum download failed ({})", response.status()));
            }
            response
                .text()
                .map_err(|e| format!("failed to read checksum: {e}"))?
        }
        None => {
            return Err(format!(
                "release {latest} has no SHA-256 checksum for {}; refusing to install an unverified binary",
                asset.name
            ));
        }
    };
    let expected =
        cli_core::update::parse_checksum(&checksum_text, &asset.name).ok_or_else(|| {
            format!(
                "checksum manifest does not list {}; refusing to install an unverified binary",
                asset.name
            )
        })?;
    let download = client
        .get(&asset.url)
        .send()
        .map_err(|e| format!("failed to download {}: {e}", asset.name))?;
    if !download.status().is_success() {
        return Err(format!(
            "download of {} failed ({})",
            asset.name,
            download.status()
        ));
    }
    let archive = download
        .bytes()
        .map_err(|e| format!("failed to read {}: {e}", asset.name))?;
    let actual = sha256_hex(&archive);
    if !actual.eq_ignore_ascii_case(&expected) {
        return Err(format!(
            "checksum mismatch for {} (expected {expected}, got {actual})",
            asset.name
        ));
    }
    let binary = extract_binary(&asset.name, &archive)?;
    let installed = install_binary(&binary)?;
    if args.json {
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({
                "current": current,
                "latest": latest,
                "updated": true,
                "asset": asset.name,
                "path": installed.display().to_string(),
            }))
            .map_err(|e| format!("failed to serialize output: {e}"))?
        );
    } else {
        println!("Updated lucent from {current} to {latest}.");
        println!("Installed: {}", installed.display());
    }
    Ok(())
}

fn sha256_hex(data: &[u8]) -> String {
    use sha2::Digest;
    let digest = sha2::Sha256::digest(data);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

pub(crate) fn extract_binary(asset_name: &str, archive: &[u8]) -> Result<Vec<u8>, String> {
    let lower = asset_name.to_ascii_lowercase();
    if lower.ends_with(".zip") {
        extract_from_zip(archive)
    } else if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        extract_from_tar_gz(archive)
    } else {
        Ok(archive.to_vec())
    }
}

fn binary_candidates() -> [&'static str; 2] {
    if cfg!(windows) {
        ["lucent.exe", "lucent"]
    } else {
        ["lucent", "lucent.exe"]
    }
}

fn base_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

fn extract_from_tar_gz(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let decoder = GzDecoder::new(bytes);
    let mut archive = tar::Archive::new(decoder);
    let entries = archive
        .entries()
        .map_err(|e| format!("invalid tar.gz archive: {e}"))?;
    let mut fallback = None;
    for entry in entries {
        let mut entry = entry.map_err(|e| format!("invalid tar entry: {e}"))?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry
            .path()
            .map_err(|e| format!("invalid tar path: {e}"))?
            .to_string_lossy()
            .to_string();
        let base = base_name(&path).to_string();
        let exact = binary_candidates().iter().any(|name| *name == base);
        if !exact && !(base.starts_with("lucent") && !base.contains('.')) {
            continue;
        }
        let mut data = Vec::new();
        entry
            .read_to_end(&mut data)
            .map_err(|e| format!("failed to read {path} from archive: {e}"))?;
        if exact {
            return Ok(data);
        }
        if fallback.is_none() {
            fallback = Some(data);
        }
    }
    fallback.ok_or_else(|| "archive does not contain a lucent binary".to_string())
}

fn read_u16(data: &[u8], offset: usize) -> Option<u16> {
    let end = offset.checked_add(2)?;
    let slice = data.get(offset..end)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32(data: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let slice = data.get(offset..end)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn extract_from_zip(data: &[u8]) -> Result<Vec<u8>, String> {
    const EOCD_SIG: [u8; 4] = [0x50, 0x4b, 0x05, 0x06];
    const CENTRAL_SIG: [u8; 4] = [0x50, 0x4b, 0x01, 0x02];
    const LOCAL_SIG: [u8; 4] = [0x50, 0x4b, 0x03, 0x04];
    let min_eocd = data.len().saturating_sub(22 + 65535);
    let eocd = (min_eocd..data.len().saturating_sub(21))
        .rev()
        .find(|&pos| data.get(pos..pos + 4) == Some(&EOCD_SIG))
        .ok_or_else(|| "invalid zip archive: missing end of central directory".to_string())?;
    let total_entries = read_u16(data, eocd + 10).ok_or("truncated zip directory")? as usize;
    let mut offset = read_u32(data, eocd + 16).ok_or("truncated zip directory offset")? as usize;

    let mut fallback: Option<Vec<u8>> = None;
    for _ in 0..total_entries {
        if data.get(offset..offset + 4) != Some(&CENTRAL_SIG) {
            return Err("invalid zip archive: bad central directory entry".into());
        }
        let method = read_u16(data, offset + 10).ok_or("truncated zip entry")?;
        let crc = read_u32(data, offset + 16).ok_or("truncated zip entry")?;
        let compressed = read_u32(data, offset + 20).ok_or("truncated zip entry")? as usize;
        let name_len = read_u16(data, offset + 28).ok_or("truncated zip entry")? as usize;
        let extra_len = read_u16(data, offset + 30).ok_or("truncated zip entry")? as usize;
        let comment_len = read_u16(data, offset + 32).ok_or("truncated zip entry")? as usize;
        let local_offset = read_u32(data, offset + 42).ok_or("truncated zip entry")? as usize;
        let name_start = offset + 46;
        let name_bytes = data
            .get(name_start..name_start + name_len)
            .ok_or("truncated zip entry name")?;
        let name = String::from_utf8_lossy(name_bytes).to_string();
        let base = base_name(&name);
        let exact = binary_candidates()
            .iter()
            .any(|candidate| *candidate == base);
        let candidate = !exact && base.starts_with("lucent") && base.ends_with(".exe");
        if exact || (candidate && fallback.is_none()) {
            let entry = extract_zip_entry(data, local_offset, compressed, method, crc, &LOCAL_SIG);
            if exact {
                return entry;
            }
            if let Ok(entry) = entry {
                fallback = Some(entry);
            }
        }
        offset = offset
            .checked_add(46 + name_len + extra_len + comment_len)
            .ok_or("zip directory overflow")?;
    }
    fallback.ok_or_else(|| "archive does not contain a lucent binary".into())
}

fn extract_zip_entry(
    data: &[u8],
    local_offset: usize,
    compressed: usize,
    method: u16,
    crc: u32,
    local_sig: &[u8; 4],
) -> Result<Vec<u8>, String> {
    if data.get(local_offset..local_offset + 4) != Some(local_sig) {
        return Err("invalid zip archive: bad local file header".into());
    }
    let name_len = read_u16(data, local_offset + 26).ok_or("truncated zip header")? as usize;
    let extra_len = read_u16(data, local_offset + 28).ok_or("truncated zip header")? as usize;
    let start = local_offset + 30 + name_len + extra_len;
    let end = start
        .checked_add(compressed)
        .ok_or("zip entry size overflow")?;
    let compressed_bytes = data.get(start..end).ok_or("truncated zip entry data")?;
    let decoded = match method {
        0 => compressed_bytes.to_vec(),
        8 => {
            let mut out = Vec::new();
            DeflateDecoder::new(compressed_bytes)
                .read_to_end(&mut out)
                .map_err(|e| format!("failed to inflate zip entry: {e}"))?;
            out
        }
        other => return Err(format!("unsupported zip compression method {other}")),
    };
    if crc32fast::hash(&decoded) != crc {
        return Err("zip entry failed CRC32 verification".into());
    }
    Ok(decoded)
}

fn install_binary(binary: &[u8]) -> Result<PathBuf, String> {
    if binary.is_empty() {
        return Err("release archive contains an empty binary".into());
    }
    let executable =
        std::env::current_exe().map_err(|e| format!("failed to locate current executable: {e}"))?;
    let executable = fs::canonicalize(&executable).unwrap_or(executable);
    let parent = executable
        .parent()
        .ok_or_else(|| "current executable has no parent directory".to_string())?;
    let file_name = executable
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("lucent")
        .to_string();
    cleanup_old_backups(parent, &file_name);
    let pid = std::process::id();
    let temp = parent.join(format!(".{file_name}.new-{pid}"));
    fs::write(&temp, binary).map_err(|e| format!("failed to write {}: {e}", temp.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&temp, fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("failed to mark binary executable: {e}"))?;
    }

    #[cfg(windows)]
    {
        let backup = parent.join(format!("{file_name}.old-{pid}"));
        fs::rename(&executable, &backup)
            .map_err(|e| format!("failed to move current binary aside: {e}"))?;
        if let Err(error) = fs::rename(&temp, &executable) {
            let _ = fs::rename(&backup, &executable);
            let _ = fs::remove_file(&temp);
            return Err(format!(
                "failed to replace {}: {error}",
                executable.display()
            ));
        }
        let _ = fs::remove_file(&backup);
    }
    #[cfg(not(windows))]
    {
        if let Err(error) = fs::rename(&temp, &executable) {
            let _ = fs::remove_file(&temp);
            return Err(format!(
                "failed to replace {}: {error}",
                executable.display()
            ));
        }
    }
    Ok(executable)
}

fn cleanup_old_backups(parent: &Path, file_name: &str) {
    let prefix = format!("{file_name}.old-");
    let prefix_new = format!(".{file_name}.new-");
    if let Ok(entries) = fs::read_dir(parent) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(&prefix) || name.starts_with(&prefix_new) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}
