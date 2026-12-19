#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;

use crate::error::AppResult;

#[cfg(target_os = "windows")]
pub fn reveal_in_explorer(path: &Path) -> AppResult<()> {
    let mut target = path.to_string_lossy().replace('/', "\\");
    // Trim trailing backslash except for drive root like "C:\"
    while target.ends_with('\\') && target.len() > 3 {
        target.pop();
    }
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{target}\""))
        .spawn()?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[allow(dead_code)]
pub fn reveal_in_explorer(_path: &Path) -> AppResult<()> {
    Ok(())
}
