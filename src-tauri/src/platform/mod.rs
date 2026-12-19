pub mod macos;
pub mod windows;

use std::path::Path;
use serde::Serialize;

use crate::error::AppResult;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: &'static str,
    pub arch: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenDocInfo {
    pub path: String,
    pub lock_path: String,
    pub owner: Option<String>,
}

pub fn platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

pub fn reveal_in_file_manager(path: &Path) -> AppResult<()> {
    #[cfg(target_os = "windows")]
    {
        windows::reveal_in_explorer(path)
    }
    #[cfg(target_os = "macos")]
    {
        macos::reveal_in_finder(path)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let target = if path.is_dir() {
            path
        } else {
            path.parent().unwrap_or(path)
        };
        std::process::Command::new("xdg-open").arg(target).spawn()?;
        Ok(())
    }
}

/// Detect active Office / WPS / LibreOffice lock files in the given directories
/// and resolve them back to the underlying document paths.
pub fn detect_open_documents(dirs: &[String]) -> Vec<OpenDocInfo> {
    let mut results = Vec::new();
    for dir_str in dirs {
        let dir = Path::new(dir_str);
        if !dir.is_dir() {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        let mut real_files: Vec<(String, std::path::PathBuf)> = Vec::new();
        let mut locks: Vec<(String, std::path::PathBuf)> = Vec::new();

        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("~$") || (name.starts_with(".~lock.") && name.ends_with('#')) {
                locks.push((name, path));
            } else if path.is_file() {
                real_files.push((name, path));
            }
        }

        for (lock_name, lock_path) in locks {
            if let Some(target_name) = match_lock_to_file(&lock_name, &real_files) {
                let owner = extract_lock_owner(&lock_path);
                results.push(OpenDocInfo {
                    path: target_name.to_string_lossy().to_string(),
                    lock_path: lock_path.to_string_lossy().to_string(),
                    owner,
                });
            }
        }
    }
    results
}

fn match_lock_to_file<'a>(
    lock_name: &str,
    real_files: &'a [(String, std::path::PathBuf)],
) -> Option<&'a std::path::PathBuf> {
    if let Some(stripped) = lock_name
        .strip_prefix(".~lock.")
        .and_then(|s| s.strip_suffix('#'))
    {
        return real_files
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(stripped))
            .map(|(_, p)| p);
    }

    if let Some(after_tilde) = lock_name.strip_prefix("~$") {
        if let Some((_, p)) = real_files
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(after_tilde))
        {
            return Some(p);
        }
        let lock_ext = Path::new(after_tilde)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        let lock_stem = Path::new(after_tilde)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if lock_stem.len() >= 3 {
            if let Some((_, p)) = real_files.iter().find(|(name, p)| {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                ext == lock_ext && name.to_lowercase().ends_with(&format!("{lock_stem}.{lock_ext}"))
            }) {
                return Some(p);
            }
        }
    }

    None
}

fn extract_lock_owner(lock_path: &Path) -> Option<String> {
    let bytes = std::fs::read(lock_path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    if let Some(name) = lock_path.file_name().and_then(|n| n.to_str()) {
        if name.starts_with(".~lock.") {
            let text = String::from_utf8_lossy(&bytes);
            let first = text.split(',').next()?.trim();
            if !first.is_empty() {
                return Some(first.to_string());
            }
        }
    }
    let len = bytes[0] as usize;
    if len > 0 && len < 64 && bytes.len() > len {
        let candidate = String::from_utf8_lossy(&bytes[1..=len]).trim().to_string();
        if !candidate.is_empty() && candidate.chars().all(|c| !c.is_control()) {
            return Some(candidate);
        }
    }
    None
}
