use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};

use chrono::Utc;
use tauri::{AppHandle, State};
use tauri_plugin_autostart::ManagerExt;

use crate::db::{BackupFileInfo, DataLocationInfo, DbState};
use crate::error::{AppError, AppResult};
use crate::platform::{self, PlatformInfo};

#[derive(Default)]
pub struct DesktopState {
    pub close_to_tray: AtomicBool,
}

#[tauri::command]
pub async fn platform_info() -> AppResult<PlatformInfo> {
    Ok(platform::platform_info())
}

#[tauri::command]
pub async fn settings_get_all(db: State<'_, DbState>) -> AppResult<HashMap<String, serde_json::Value>> {
    let pool = db.pool().await;
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value_json FROM app_settings")
            .fetch_all(&pool)
            .await?;

    let mut map = HashMap::new();
    for (k, v) in rows {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&v) {
            map.insert(k, parsed);
        }
    }
    Ok(map)
}

#[tauri::command]
pub async fn settings_set(
    db: State<'_, DbState>,
    desktop: State<'_, DesktopState>,
    key: String,
    value: serde_json::Value,
) -> AppResult<()> {
    let clean_key = key.trim();
    if clean_key.is_empty() {
        return Err(AppError::InvalidInput("设置键名不能为空".into()));
    }
    if clean_key == "desktop.closeToTray" {
        if let Some(b) = value.as_bool() {
            desktop.close_to_tray.store(b, Ordering::Relaxed);
        }
    }
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    let val_str = serde_json::to_string(&value)?;
    sqlx::query(
        "INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
    )
    .bind(clean_key)
    .bind(val_str)
    .bind(now)
    .execute(&pool)
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn data_location(db: State<'_, DbState>) -> AppResult<DataLocationInfo> {
    db.get_data_location().await
}

#[tauri::command]
pub async fn data_backup(
    db: State<'_, DbState>,
    dest_path: Option<String>,
) -> AppResult<BackupFileInfo> {
    db.backup_database(dest_path).await
}

#[tauri::command]
pub async fn data_list_backups(db: State<'_, DbState>) -> AppResult<Vec<BackupFileInfo>> {
    db.list_backups().await
}

async fn sync_close_to_tray(db: &DbState, desktop: &DesktopState) {
    let pool = db.pool().await;
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT value_json FROM app_settings WHERE key = 'desktop.closeToTray'",
    )
    .fetch_optional(&pool)
    .await
    .ok()
    .flatten();
    let enabled = row
        .and_then(|(s,)| serde_json::from_str::<bool>(&s).ok())
        .unwrap_or(false);
    desktop.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
pub async fn data_restore(
    db: State<'_, DbState>,
    desktop: State<'_, DesktopState>,
    backup_path: String,
) -> AppResult<()> {
    db.restore_backup(backup_path).await?;
    sync_close_to_tray(&db, &desktop).await;
    Ok(())
}

#[tauri::command]
pub async fn data_switch_dir(
    db: State<'_, DbState>,
    desktop: State<'_, DesktopState>,
    new_dir: String,
    copy_existing: bool,
) -> AppResult<DataLocationInfo> {
    let info = db.switch_data_dir(new_dir, copy_existing).await?;
    sync_close_to_tray(&db, &desktop).await;
    Ok(info)
}

#[tauri::command]
pub async fn data_reset_default(
    db: State<'_, DbState>,
    desktop: State<'_, DesktopState>,
    copy_existing: bool,
) -> AppResult<DataLocationInfo> {
    let info = db.reset_default_data_dir(copy_existing).await?;
    sync_close_to_tray(&db, &desktop).await;
    Ok(info)
}

#[tauri::command]
pub async fn desktop_get_autostart(app: AppHandle) -> AppResult<bool> {
    app.autolaunch()
        .is_enabled()
        .map_err(|e| AppError::Other(format!("读取开机自启状态失败: {e}")))
}

#[tauri::command]
pub async fn desktop_set_autostart(app: AppHandle, enabled: bool) -> AppResult<bool> {
    let mgr = app.autolaunch();
    if enabled {
        mgr.enable()
            .map_err(|e| AppError::Other(format!("开启开机自启失败: {e}")))?;
    } else {
        mgr.disable()
            .map_err(|e| AppError::Other(format!("关闭开机自启失败: {e}")))?;
    }
    Ok(enabled)
}

#[tauri::command]
pub async fn desktop_set_close_to_tray(
    db: State<'_, DbState>,
    desktop: State<'_, DesktopState>,
    enabled: bool,
) -> AppResult<bool> {
    desktop.close_to_tray.store(enabled, Ordering::Relaxed);
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    let val_str = serde_json::to_string(&enabled)?;
    sqlx::query(
        "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('desktop.closeToTray', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
    )
    .bind(val_str)
    .bind(now)
    .execute(&pool)
    .await?;
    Ok(enabled)
}

#[tauri::command]
pub async fn desktop_quit(app: AppHandle) -> AppResult<()> {
    app.exit(0);
    Ok(())
}
