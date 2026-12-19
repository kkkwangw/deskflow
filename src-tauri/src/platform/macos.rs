#[cfg(target_os = "macos")]
use std::fs;
use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;

use crate::error::AppResult;
#[cfg(target_os = "macos")]
use crate::platform::DetectedChannel;

#[cfg(target_os = "macos")]
pub fn reveal_in_finder(path: &Path) -> AppResult<()> {
    std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn()?;
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn open_with_default(path: &Path) -> AppResult<()> {
    std::process::Command::new("open").arg(path).spawn()?;
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn detect_im_channels() -> Vec<DetectedChannel> {
    let mut found = Vec::new();
    let Ok(home) = std::env::var("HOME") else {
        return found;
    };
    let h = PathBuf::from(home);

    let candidates = [
        (
            "wechat",
            "微信接收目录",
            h.join("Library/Containers/com.tencent.xinWeChat/Data/Library/Application Support/com.tencent.xinWeChat"),
        ),
        (
            "wecom",
            "企业微信目录",
            h.join("Library/Containers/com.tencent.WeWorkMac/Data/Library/Application Support/WXWork"),
        ),
        (
            "qq",
            "QQ 接收目录",
            h.join("Library/Containers/com.tencent.qq/Data/Library/Application Support/QQ"),
        ),
    ];

    for (kind, label, path) in candidates {
        if path.is_dir() && fs::read_dir(&path).is_ok() {
            found.push(DetectedChannel {
                kind: kind.to_string(),
                label: label.to_string(),
                path: path.to_string_lossy().to_string(),
                account: None,
            });
        }
    }
    found
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn reveal_in_finder(_path: &Path) -> AppResult<()> {
    Ok(())
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn open_with_default(_path: &Path) -> AppResult<()> {
    Ok(())
}
