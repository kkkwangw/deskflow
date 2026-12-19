use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::DbState;
use crate::error::{AppError, AppResult};
use crate::fs_ops;
use crate::platform::{self, DetectedChannel, ShellMenuStatus};
use crate::watcher::{is_ignored_desk_temp, DeskWatcherState};

#[derive(Default)]
pub struct DeskLaunchState {
    pub pending_paths: Mutex<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DeskItemRecord {
    pub id: String,
    pub path: String,
    pub name: String,
    pub size: i64,
    pub is_dir: i64,
    pub source_kind: String,
    pub source_label: String,
    pub status: String,
    pub target_project_id: Option<String>,
    pub received_at: String,
    pub placed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedChannelFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub is_dir: bool,
    pub modified: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddDeskItemInput {
    pub path: String,
    pub name: Option<String>,
    pub size: Option<i64>,
    pub is_dir: Option<bool>,
    pub source_kind: Option<String>,
    pub source_label: Option<String>,
    pub received_at: Option<String>,
}

#[tauri::command]
pub async fn desk_detect_channels(app: AppHandle) -> AppResult<Vec<DetectedChannel>> {
    Ok(platform::detect_desk_channels(&app))
}

#[tauri::command]
pub async fn desk_watch_channels(
    app: AppHandle,
    watcher: State<'_, DeskWatcherState>,
    roots: Vec<String>,
) -> AppResult<Vec<String>> {
    watcher.watch_channels(app, roots)
}

#[tauri::command]
pub async fn desk_scan_channel(
    path: String,
    since_ms: Option<i64>,
    limit: Option<usize>,
) -> AppResult<Vec<ScannedChannelFile>> {
    let cap = limit.unwrap_or(200).clamp(1, 2000);
    tokio::task::spawn_blocking(move || {
        let root = Path::new(path.trim());
        if !root.is_dir() {
            return Vec::new();
        }
        let mut items = Vec::new();
        for entry in WalkDir::new(root)
            .follow_links(false)
            .max_depth(5)
            .into_iter()
            .flatten()
        {
            if entry.depth() == 0 {
                continue;
            }
            if entry.file_type().is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if is_ignored_desk_temp(&name) {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64);

            if let Some(cutoff) = since_ms {
                if modified.unwrap_or(0) < cutoff {
                    continue;
                }
            }
            items.push(ScannedChannelFile {
                path: entry.path().to_string_lossy().to_string(),
                name,
                size: meta.len(),
                is_dir: false,
                modified,
            });
        }
        items.sort_by(|a, b| b.modified.cmp(&a.modified));
        items.truncate(cap);
        items
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))
}

#[tauri::command]
pub async fn desk_list(
    db: State<'_, DbState>,
    status_filter: Option<String>,
) -> AppResult<Vec<DeskItemRecord>> {
    let pool = db.pool().await;
    let rows: Vec<DeskItemRecord> = match status_filter.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() && s != "all" => {
            sqlx::query_as("SELECT * FROM desk_items WHERE status = ? ORDER BY received_at DESC")
                .bind(s)
                .fetch_all(&pool)
                .await?
        }
        _ => {
            sqlx::query_as("SELECT * FROM desk_items ORDER BY received_at DESC")
                .fetch_all(&pool)
                .await?
        }
    };
    Ok(rows)
}

#[tauri::command]
pub async fn desk_add_items(
    db: State<'_, DbState>,
    items: Vec<AddDeskItemInput>,
) -> AppResult<Vec<DeskItemRecord>> {
    let pool = db.pool().await;
    let mut created = Vec::new();
    let now = Utc::now().to_rfc3339();

    for item in items {
        let clean_path = item.path.trim();
        if clean_path.is_empty() {
            continue;
        }
        // Avoid duplicating an already active 'new' entry for the exact same path
        let exists: (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM desk_items WHERE LOWER(path) = LOWER(?) AND status = 'new'",
        )
        .bind(clean_path)
        .fetch_one(&pool)
        .await?;
        if exists.0 > 0 {
            continue;
        }

        let p = Path::new(clean_path);
        let meta = fs::metadata(p).ok();
        let is_dir = item
            .is_dir
            .unwrap_or_else(|| meta.as_ref().map(|m| m.is_dir()).unwrap_or(false));
        let size = item
            .size
            .unwrap_or_else(|| if is_dir { 0 } else { meta.as_ref().map(|m| m.len() as i64).unwrap_or(0) });
        let name = item
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                p.file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| clean_path.to_string())
            });
        let id = Uuid::new_v4().to_string();
        let received_at = item
            .received_at
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| now.clone());

        sqlx::query(
            "INSERT INTO desk_items (id, path, name, size, is_dir, source_kind, source_label, status, received_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)",
        )
        .bind(&id)
        .bind(clean_path)
        .bind(&name)
        .bind(size)
        .bind(if is_dir { 1i64 } else { 0i64 })
        .bind(item.source_kind.unwrap_or_else(|| "manual".into()))
        .bind(item.source_label.unwrap_or_else(|| "手动添加".into()))
        .bind(&received_at)
        .execute(&pool)
        .await?;

        let rec: DeskItemRecord = sqlx::query_as("SELECT * FROM desk_items WHERE id = ?")
            .bind(&id)
            .fetch_one(&pool)
            .await?;
        created.push(rec);
    }

    Ok(created)
}

#[tauri::command]
pub async fn desk_archive_item(
    db: State<'_, DbState>,
    id: String,
    target_project_id: Option<String>,
    dest_dir: String,
    move_file: bool,
) -> AppResult<DeskItemRecord> {
    let pool = db.pool().await;
    let item: DeskItemRecord = sqlx::query_as("SELECT * FROM desk_items WHERE id = ?")
        .bind(&id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("案头条目不存在".into()))?;

    let src_path = Path::new(&item.path);
    if !src_path.exists() {
        return Err(AppError::NotFound("原文件已不存在或已被移动".into()));
    }
    let dest = Path::new(dest_dir.trim());
    fs::create_dir_all(dest)?;

    let src_list = vec![item.path.clone()];
    let dest_owned = dest_dir.trim().to_string();
    let new_paths = tokio::task::spawn_blocking(move || {
        if move_file {
            fs_ops::move_entries(&src_list, Path::new(&dest_owned))
        } else {
            fs_ops::copy_entries(&src_list, Path::new(&dest_owned))
        }
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))??;

    let final_path = new_paths.into_iter().next().unwrap_or(item.path);
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE desk_items SET path = ?, status = 'placed', target_project_id = ?, placed_at = ? WHERE id = ?",
    )
    .bind(&final_path)
    .bind(target_project_id)
    .bind(&now)
    .bind(&id)
    .execute(&pool)
    .await?;

    let updated: DeskItemRecord = sqlx::query_as("SELECT * FROM desk_items WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(updated)
}

#[tauri::command]
pub async fn desk_update_status(
    db: State<'_, DbState>,
    id: String,
    status: String,
) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("UPDATE desk_items SET status = ? WHERE id = ?")
        .bind(status.trim())
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn desk_delete_item(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM desk_items WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn desk_clear_placed(db: State<'_, DbState>) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM desk_items WHERE status IN ('placed', 'ignored')")
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn desk_shell_status() -> AppResult<ShellMenuStatus> {
    Ok(platform::desk_shell_status())
}

#[tauri::command]
pub async fn desk_shell_set(enabled: bool) -> AppResult<ShellMenuStatus> {
    let exe = std::env::current_exe()
        .map_err(|e| AppError::Other(format!("获取主程序路径失败: {e}")))?;
    platform::desk_shell_set(enabled, &exe)
}

#[tauri::command]
pub async fn desk_take_launch_paths(state: State<'_, DeskLaunchState>) -> AppResult<Vec<String>> {
    let mut guard = state
        .pending_paths
        .lock()
        .map_err(|_| AppError::Other("读取启动参数锁异常".into()))?;
    let out = guard.drain(..).collect();
    Ok(out)
}
