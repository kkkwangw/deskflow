use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;
use walkdir::{DirEntry, WalkDir};

use crate::db::DbState;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveRecord {
    pub id: String,
    pub project_id: String,
    pub project_name: String,
    pub title: String,
    pub note: String,
    pub tags_json: String,
    pub source_path: String,
    pub archive_path: String,
    pub is_dir: i64,
    pub file_count: i64,
    pub dir_count: i64,
    pub total_bytes: i64,
    pub archived_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateArchiveInput {
    pub project_id: String,
    pub project_name: Option<String>,
    pub title: Option<String>,
    pub note: Option<String>,
    pub tags_json: Option<String>,
    pub source_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateArchiveInput {
    pub id: String,
    pub title: Option<String>,
    pub note: Option<String>,
    pub tags_json: Option<String>,
}

fn should_skip_stats_entry(entry: &DirEntry) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    let lower = name.to_lowercase();
    matches!(
        lower.as_str(),
        ".git" | "node_modules" | "target" | "$recycle.bin" | "__macosx"
    ) || name.starts_with("~$")
}

fn compute_path_stats(path: &Path) -> (i64, i64, i64) {
    if !path.is_dir() {
        let len = fs::metadata(path).map(|m| m.len() as i64).unwrap_or(0);
        return (1, 0, len);
    }
    let mut files = 0i64;
    let mut dirs = 0i64;
    let mut bytes = 0i64;
    let mut visited = 0usize;
    let walker = WalkDir::new(path)
        .follow_links(false)
        .max_depth(8)
        .min_depth(1)
        .into_iter()
        .filter_entry(|e| !should_skip_stats_entry(e));
    for entry in walker.filter_map(|e| e.ok()) {
        visited += 1;
        if visited > 50_000 {
            break;
        }
        let ft = entry.file_type();
        if ft.is_dir() {
            dirs += 1;
        } else if ft.is_file() {
            files += 1;
            bytes += entry.metadata().map(|m| m.len() as i64).unwrap_or(0);
        }
    }
    (files, dirs, bytes)
}

#[tauri::command]
pub async fn archives_list(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
    project_id: Option<String>,
) -> AppResult<Vec<ArchiveRecord>> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);
    let pid = project_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let rows: Vec<ArchiveRecord> = match (pid, show_deleted) {
        (Some(pid), true) => {
            sqlx::query_as(
                "SELECT * FROM project_archives WHERE project_id = ? ORDER BY archived_at DESC",
            )
            .bind(pid)
            .fetch_all(&pool)
            .await?
        }
        (Some(pid), false) => {
            sqlx::query_as(
                "SELECT * FROM project_archives WHERE project_id = ? AND deleted_at IS NULL ORDER BY archived_at DESC",
            )
            .bind(pid)
            .fetch_all(&pool)
            .await?
        }
        (None, true) => {
            sqlx::query_as("SELECT * FROM project_archives ORDER BY archived_at DESC")
                .fetch_all(&pool)
                .await?
        }
        (None, false) => {
            sqlx::query_as(
                "SELECT * FROM project_archives WHERE deleted_at IS NULL ORDER BY archived_at DESC",
            )
            .fetch_all(&pool)
            .await?
        }
    };
    Ok(rows)
}

pub(crate) async fn create_archive_index(
    db: &DbState,
    input: CreateArchiveInput,
) -> AppResult<ArchiveRecord> {
    let src_trimmed = input.source_path.trim().to_string();
    let src_path = PathBuf::from(&src_trimmed);
    if src_trimmed.is_empty() || !src_path.exists() {
        return Err(AppError::NotFound("要归档的目录或文件不存在".into()));
    }
    let project_id = input.project_id.trim().to_string();
    if project_id.is_empty() {
        return Err(AppError::InvalidInput("归档必须关联一个项目".into()));
    }

    let id = Uuid::new_v4().to_string();
    let is_dir = src_path.is_dir();
    let fallback_title = src_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "未命名归档".to_string());
    let title = input
        .title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_title);

    let src_for_stats = src_path.clone();
    let (file_count, dir_count, total_bytes) =
        tokio::task::spawn_blocking(move || compute_path_stats(&src_for_stats))
            .await
            .map_err(|e| AppError::Other(format!("统计归档路径异常: {e}")))?;

    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO project_archives (
            id, project_id, project_name, title, note, tags_json,
            source_path, archive_path, is_dir, file_count, dir_count, total_bytes,
            archived_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(input.project_name.unwrap_or_default().trim())
    .bind(&title)
    .bind(input.note.unwrap_or_default())
    .bind(input.tags_json.unwrap_or_else(|| "[]".into()))
    .bind(&src_trimmed)
    .bind(&src_trimmed)
    .bind(if is_dir { 1i64 } else { 0i64 })
    .bind(file_count)
    .bind(dir_count)
    .bind(total_bytes)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: ArchiveRecord = sqlx::query_as("SELECT * FROM project_archives WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn archive_create(
    db: State<'_, DbState>,
    input: CreateArchiveInput,
) -> AppResult<ArchiveRecord> {
    create_archive_index(&db, input).await
}

#[tauri::command]
pub async fn archive_update(
    db: State<'_, DbState>,
    input: UpdateArchiveInput,
) -> AppResult<ArchiveRecord> {
    let pool = db.pool().await;
    let existing: ArchiveRecord = sqlx::query_as("SELECT * FROM project_archives WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("归档记录不存在".into()))?;

    let title = input
        .title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.title);
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "UPDATE project_archives SET title = ?, note = ?, tags_json = ?, updated_at = ? WHERE id = ?",
    )
    .bind(title)
    .bind(input.note.unwrap_or(existing.note))
    .bind(input.tags_json.unwrap_or(existing.tags_json))
    .bind(&now)
    .bind(&input.id)
    .execute(&pool)
    .await?;

    let rec: ArchiveRecord = sqlx::query_as("SELECT * FROM project_archives WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn archive_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE project_archives SET deleted_at = ?, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn archive_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE project_archives SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

pub(crate) async fn hard_delete_archive_index(db: &DbState, id: &str) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM project_archives WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn archive_hard_delete(
    db: State<'_, DbState>,
    id: String,
    _delete_files: Option<bool>,
) -> AppResult<()> {
    // Pure index mode: never touch files or directories on disk
    hard_delete_archive_index(&db, &id).await
}
