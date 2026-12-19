#[cfg(target_os = "windows")]
use std::collections::HashSet;
#[cfg(target_os = "windows")]
use std::fs;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;
#[cfg(target_os = "windows")]
use std::path::PathBuf;

use crate::error::AppResult;
#[cfg(target_os = "windows")]
use crate::platform::{DetectedChannel, ShellMenuStatus};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(target_os = "windows")]
const SHELL_FILE_KEY: &str = r"Software\Classes\*\shell\DeskflowDesk";
#[cfg(target_os = "windows")]
const SHELL_DIR_KEY: &str = r"Software\Classes\Directory\shell\DeskflowDesk";

#[cfg(target_os = "windows")]
pub fn reveal_in_explorer(path: &Path) -> AppResult<()> {
    let target = path.to_string_lossy().replace('/', "\\");
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{target}\""))
        .spawn()?;
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn open_with_shell(path: &Path) -> AppResult<()> {
    let target = path.to_string_lossy().replace('/', "\\");
    std::process::Command::new("cmd.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args(["/C", "start", "", &target])
        .spawn()?;
    Ok(())
}

#[cfg(target_os = "windows")]
pub fn detect_im_channels() -> Vec<DetectedChannel> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();

    let mut push_unique = |kind: &str, label: String, path: PathBuf, account: Option<String>| {
        if !path.is_dir() {
            return;
        }
        let norm = path.to_string_lossy().replace('/', "\\").to_lowercase();
        if seen.insert(norm) {
            found.push(DetectedChannel {
                kind: kind.to_string(),
                label,
                path: path.to_string_lossy().to_string(),
                account,
            });
        }
    };

    let mut candidate_docs = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        candidate_docs.push(PathBuf::from(profile).join("Documents"));
    }

    // Check WeChat custom location from 3ebffe94.ini
    if let Ok(appdata) = std::env::var("APPDATA") {
        let ini_path = PathBuf::from(&appdata)
            .join("Tencent")
            .join("WeChat")
            .join("All Users")
            .join("config")
            .join("3ebffe94.ini");
        if let Ok(text) = fs::read_to_string(ini_path) {
            let trimmed = text.trim();
            if !trimmed.is_empty() && !trimmed.eq_ignore_ascii_case("MyDocument:") {
                let custom = PathBuf::from(trimmed);
                if custom.is_dir() {
                    candidate_docs.push(custom);
                }
            }
        }
    }

    for docs in candidate_docs {
        // Legacy WeChat: WeChat Files/<account>/FileStorage/File
        let wx_root = docs.join("WeChat Files");
        if let Ok(entries) = fs::read_dir(&wx_root) {
            for e in entries.flatten() {
                let acct = e.file_name().to_string_lossy().to_string();
                if acct.eq_ignore_ascii_case("All Users") || acct.eq_ignore_ascii_case("Applet") {
                    continue;
                }
                let fdir = e.path().join("FileStorage").join("File");
                push_unique("wechat", format!("微信 ({acct})"), fdir, Some(acct));
            }
        }

        // WeChat 4.x: xwechat_files/<account>/msg/file
        let xwx_root = docs.join("xwechat_files");
        if let Ok(entries) = fs::read_dir(&xwx_root) {
            for e in entries.flatten() {
                let acct = e.file_name().to_string_lossy().to_string();
                let fdir = e.path().join("msg").join("file");
                push_unique("wechat", format!("微信 ({acct})"), fdir, Some(acct));
            }
        }

        // WeCom: WXWork/<account>/Cache/File
        let wecom_root = docs.join("WXWork");
        if let Ok(entries) = fs::read_dir(&wecom_root) {
            for e in entries.flatten() {
                let acct = e.file_name().to_string_lossy().to_string();
                let fdir = e.path().join("Cache").join("File");
                push_unique("wecom", format!("企业微信 ({acct})"), fdir, Some(acct));
            }
        }

        // QQ: Tencent Files/<account>/FileRecv & nt_qq
        let qq_root = docs.join("Tencent Files");
        if let Ok(entries) = fs::read_dir(&qq_root) {
            for e in entries.flatten() {
                let acct = e.file_name().to_string_lossy().to_string();
                if acct.chars().all(|c| c.is_ascii_digit()) {
                    let fdir = e.path().join("FileRecv");
                    push_unique("qq", format!("QQ ({acct})"), fdir, Some(acct.clone()));
                }
                let nt_dir = e.path().join("nt_qq").join("nt_data");
                if nt_dir.is_dir() {
                    push_unique("qq", format!("QQ NT ({acct})"), nt_dir, Some(acct));
                }
            }
        }
    }

    found
}

#[cfg(target_os = "windows")]
pub fn desk_shell_status() -> ShellMenuStatus {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let enabled = hkcu.open_subkey(SHELL_FILE_KEY).is_ok();
    ShellMenuStatus {
        supported: true,
        enabled,
    }
}

#[cfg(target_os = "windows")]
pub fn desk_shell_set(enabled: bool, exe_path: &Path) -> AppResult<ShellMenuStatus> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);

    if enabled {
        let exe_str = exe_path.to_string_lossy().to_string();
        let cmd_val = format!("\"{exe_str}\" --desk \"%1\"");
        let icon_val = format!("\"{exe_str}\",0");
        for sub in [SHELL_FILE_KEY, SHELL_DIR_KEY] {
            let (key, _) = hkcu.create_subkey(sub)?;
            key.set_value("", &"发送到 Deskflow 案头")?;
            key.set_value("Icon", &icon_val)?;
            let (cmd_key, _) = key.create_subkey("command")?;
            cmd_key.set_value("", &cmd_val)?;
        }
    } else {
        for sub in [SHELL_FILE_KEY, SHELL_DIR_KEY] {
            let _ = hkcu.delete_subkey_all(sub);
        }
    }

    Ok(ShellMenuStatus {
        supported: true,
        enabled,
    })
}

#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
pub fn reveal_in_explorer(_path: &Path) -> AppResult<()> {
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
pub fn open_with_shell(_path: &Path) -> AppResult<()> {
    Ok(())
}
