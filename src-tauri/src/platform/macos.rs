use std::path::Path;

use crate::error::AppResult;

#[cfg(target_os = "macos")]
pub fn reveal_in_finder(path: &Path) -> AppResult<()> {
    std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn()?;
    Ok(())
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn reveal_in_finder(_path: &Path) -> AppResult<()> {
    Ok(())
}
