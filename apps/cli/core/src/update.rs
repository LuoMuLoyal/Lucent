//! Pure helpers for `lucent update`: version comparison, release asset selection
//! and checksum manifest parsing.

use std::cmp::Ordering;

fn normalize_version(value: &str) -> &str {
    value.trim().trim_start_matches(['v', 'V'])
}

/// Compare two release tags (`v0.1.0`, `0.2.0-rc.1`). A pre-release sorts before
/// the corresponding stable version.
pub fn compare_versions(left: &str, right: &str) -> Ordering {
    fn split(value: &str) -> (Vec<u64>, Option<&str>) {
        let value = normalize_version(value);
        let (core, pre) = match value.split_once('-') {
            Some((core, pre)) => (core, Some(pre)),
            None => (value, None),
        };
        let core = core
            .split('.')
            .map(|part| {
                let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
                digits.parse::<u64>().unwrap_or(0)
            })
            .collect();
        (core, pre)
    }
    let (left_core, left_pre) = split(left);
    let (right_core, right_pre) = split(right);
    let len = left_core.len().max(right_core.len());
    for index in 0..len {
        let a = left_core.get(index).copied().unwrap_or(0);
        let b = right_core.get(index).copied().unwrap_or(0);
        match a.cmp(&b) {
            Ordering::Equal => {}
            other => return other,
        }
    }
    match (left_pre, right_pre) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a), Some(b)) => a.cmp(b),
    }
}

/// Host target triple used to pick a release asset. Falls back to
/// `<arch>-<os>` when the host is not one of the published targets.
pub fn host_target() -> String {
    if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        "x86_64-pc-windows-msvc".into()
    } else if cfg!(all(target_os = "windows", target_arch = "aarch64")) {
        "aarch64-pc-windows-msvc".into()
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        "x86_64-unknown-linux-gnu".into()
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        "aarch64-unknown-linux-gnu".into()
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        "x86_64-apple-darwin".into()
    } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "aarch64-apple-darwin".into()
    } else {
        format!("{}-{}", std::env::consts::ARCH, std::env::consts::OS)
    }
}

fn is_checksum_or_meta(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".sha256")
        || lower.ends_with(".sha256sum")
        || lower.ends_with(".sha512")
        || lower.ends_with(".sig")
        || lower.ends_with(".asc")
        || lower.ends_with(".txt")
        || lower.ends_with(".json")
        || lower.contains("installer")
        || lower.ends_with(".tar.xz")
        || lower.ends_with(".txz")
}

/// Pick the release asset for `target` among `names`, preferring the archive
/// format the updater can extract on that platform. Supported formats are
/// `.zip`, `.tar.gz`/`.tgz` and bare executables.
pub fn select_release_asset(names: &[String], target: &str) -> Option<usize> {
    let windows = target.contains("windows");
    let target_lower = target.to_ascii_lowercase();
    let mut best: Option<(usize, i32)> = None;
    for (index, name) in names.iter().enumerate() {
        let lower = name.to_ascii_lowercase();
        if is_checksum_or_meta(name) || !lower.contains(&target_lower) {
            continue;
        }
        let score = if lower.ends_with(".zip") {
            if windows { 40 } else { 30 }
        } else if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
            if windows { 30 } else { 40 }
        } else if lower.ends_with(".exe") || !lower.contains('.') {
            if windows { 35 } else { 25 }
        } else {
            continue;
        };
        if best.is_none_or(|(_, current)| score > current) {
            best = Some((index, score));
        }
    }
    best.map(|(index, _)| index)
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|c| c.is_ascii_hexdigit())
}

/// Extract the SHA-256 digest for `asset` from a checksum manifest. Supports
/// `sha256sum` lines (`<hex>  <name>`), BSD lines (`SHA256 (<name>) = <hex>`)
/// and a bare digest file.
pub fn parse_checksum(text: &str, asset: &str) -> Option<String> {
    let asset_base = asset.rsplit('/').next().unwrap_or(asset);
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(rest) = line.strip_prefix("SHA256 (") {
            if let Some((name, digest)) = rest.split_once(") = ") {
                let name = name.trim_start_matches("./");
                let digest = digest.trim();
                if is_sha256(digest) && (name == asset || name.ends_with(&format!("/{asset_base}")))
                {
                    return Some(digest.to_ascii_lowercase());
                }
            }
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(first) = parts.next() else {
            continue;
        };
        let second = parts.next();
        match second {
            None => {
                if is_sha256(first) {
                    return Some(first.to_ascii_lowercase());
                }
            }
            Some(other) => {
                let (digest, name) = if is_sha256(first) {
                    (first, other)
                } else if is_sha256(other) {
                    (other, first)
                } else {
                    continue;
                };
                let name = name.trim_start_matches('*').trim_start_matches("./");
                if name == asset || name.ends_with(&format!("/{asset_base}")) {
                    return Some(digest.to_ascii_lowercase());
                }
            }
        }
    }
    // A bare single-digest file without a filename.
    let single = text.trim();
    if is_sha256(single) {
        return Some(single.to_ascii_lowercase());
    }
    None
}

/// Candidate checksum asset names for a release asset, in lookup order.
pub fn checksum_asset_candidates(asset: &str) -> Vec<String> {
    vec![
        format!("{asset}.sha256"),
        format!("{asset}.sha256sum"),
        "sha256.sum".into(),
        "SHA256SUMS".into(),
        "sha256sums.txt".into(),
        "checksums.txt".into(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_versions() {
        assert_eq!(compare_versions("v0.1.0", "0.1.0"), Ordering::Equal);
        assert_eq!(compare_versions("v0.2.0", "0.10.0"), Ordering::Less);
        assert_eq!(compare_versions("1.0.0", "v0.9.9"), Ordering::Greater);
        assert_eq!(compare_versions("0.1.0-rc.1", "0.1.0"), Ordering::Less);
        assert_eq!(compare_versions("0.1.0", "0.1.0-beta.2"), Ordering::Greater);
    }

    #[test]
    fn selects_platform_asset() {
        let names = vec![
            "lucent-installer.sh".to_string(),
            "lucent-aarch64-apple-darwin.tar.gz".to_string(),
            "lucent-x86_64-pc-windows-msvc.zip".to_string(),
            "lucent-x86_64-pc-windows-msvc.zip.sha256".to_string(),
            "lucent-x86_64-unknown-linux-gnu.tar.xz".to_string(),
            "source.tar.gz".to_string(),
        ];
        assert_eq!(
            select_release_asset(&names, "x86_64-pc-windows-msvc"),
            Some(2)
        );
        assert_eq!(
            select_release_asset(&names, "aarch64-apple-darwin"),
            Some(1)
        );
        assert_eq!(
            select_release_asset(&names, "x86_64-unknown-linux-gnu"),
            None
        );
    }

    #[test]
    fn parses_checksum_formats() {
        let digest = "A".repeat(64);
        let lower = digest.to_ascii_lowercase();
        assert_eq!(
            parse_checksum(&format!("{digest}  lucent.zip\n"), "lucent.zip"),
            Some(lower.clone())
        );
        assert_eq!(
            parse_checksum(&format!("{digest} *dist/lucent.zip\n"), "lucent.zip"),
            Some(lower.clone())
        );
        assert_eq!(
            parse_checksum(&format!("SHA256 (lucent.zip) = {digest}\n"), "lucent.zip"),
            Some(lower.clone())
        );
        assert_eq!(
            parse_checksum(&format!("{digest}  other.zip\n"), "lucent.zip"),
            None
        );
        assert_eq!(parse_checksum(&digest, "anything.zip"), Some(lower));
        assert_eq!(parse_checksum("not a digest", "x.zip"), None);
    }
}
