use std::fs;
use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::DbState;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItemRecord {
    pub id: String,
    pub category: String,
    pub title: String,
    pub code: String,
    pub file_path: String,
    pub status: String,
    pub replaced_by: Option<String>,
    pub tags_json: String,
    pub note: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkDoc {
    pub id: String,
    pub title: String,
    pub icon: String,
    pub project_id: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLibraryItemInput {
    pub category: Option<String>,
    pub title: String,
    pub code: Option<String>,
    pub file_path: Option<String>,
    pub copy_into_library: Option<bool>,
    pub status: Option<String>,
    pub replaced_by: Option<String>,
    pub tags_json: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLibraryItemInput {
    pub id: String,
    pub category: Option<String>,
    pub title: Option<String>,
    pub code: Option<String>,
    pub file_path: Option<String>,
    pub status: Option<String>,
    pub replaced_by: Option<Option<String>>,
    pub tags_json: Option<String>,
    pub note: Option<String>,
}

#[tauri::command]
pub async fn library_list(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
) -> AppResult<Vec<LibraryItemRecord>> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);
    let rows: Vec<LibraryItemRecord> = if show_deleted {
        sqlx::query_as("SELECT * FROM library_items ORDER BY updated_at DESC")
            .fetch_all(&pool)
            .await?
    } else {
        sqlx::query_as("SELECT * FROM library_items WHERE deleted_at IS NULL ORDER BY updated_at DESC")
            .fetch_all(&pool)
            .await?
    };
    Ok(rows)
}

#[tauri::command]
pub async fn library_create(
    db: State<'_, DbState>,
    input: CreateLibraryItemInput,
) -> AppResult<LibraryItemRecord> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::InvalidInput("资料标题不能为空".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let mut final_path = input.file_path.unwrap_or_default().trim().to_string();

    if input.copy_into_library.unwrap_or(false) && !final_path.is_empty() {
        let src = Path::new(&final_path);
        if src.is_file() {
            let lib_dir = db.data_dir().await.join("library");
            fs::create_dir_all(&lib_dir)?;
            let fname = src
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "file".into());
            let dest = lib_dir.join(format!("{id}_{fname}"));
            fs::copy(src, &dest)?;
            final_path = dest.to_string_lossy().to_string();
        }
    }

    let pool = db.pool().await;
    let category = input
        .category
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "通用资料".into());

    sqlx::query(
        "INSERT INTO library_items (id, category, title, code, file_path, status, replaced_by, tags_json, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(category)
    .bind(title)
    .bind(input.code.unwrap_or_default().trim())
    .bind(final_path)
    .bind(input.status.unwrap_or_else(|| "current".into()))
    .bind(&input.replaced_by)
    .bind(input.tags_json.unwrap_or_else(|| "[]".into()))
    .bind(input.note.unwrap_or_default())
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: LibraryItemRecord = sqlx::query_as("SELECT * FROM library_items WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn library_update(
    db: State<'_, DbState>,
    input: UpdateLibraryItemInput,
) -> AppResult<LibraryItemRecord> {
    let pool = db.pool().await;
    let existing: LibraryItemRecord = sqlx::query_as("SELECT * FROM library_items WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("资料条目不存在".into()))?;

    let title = input
        .title
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.title);
    if title.is_empty() {
        return Err(AppError::InvalidInput("资料标题不能为空".into()));
    }
    let replaced_by = input.replaced_by.unwrap_or(existing.replaced_by);
    if replaced_by.as_deref() == Some(&input.id) {
        return Err(AppError::InvalidInput("资料不能标记为被自身替代".into()));
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE library_items SET category = ?, title = ?, code = ?, file_path = ?, status = ?, replaced_by = ?, tags_json = ?, note = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(input.category.unwrap_or(existing.category))
    .bind(title)
    .bind(input.code.unwrap_or(existing.code))
    .bind(input.file_path.unwrap_or(existing.file_path))
    .bind(input.status.unwrap_or(existing.status))
    .bind(replaced_by)
    .bind(input.tags_json.unwrap_or(existing.tags_json))
    .bind(input.note.unwrap_or(existing.note))
    .bind(&now)
    .bind(&input.id)
    .execute(&pool)
    .await?;

    let rec: LibraryItemRecord = sqlx::query_as("SELECT * FROM library_items WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn library_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE library_items SET deleted_at = ?, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn library_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE library_items SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn library_hard_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM library_items WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn library_backlinks(
    db: State<'_, DbState>,
    item_id: String,
) -> AppResult<Vec<BacklinkDoc>> {
    let pool = db.pool().await;
    let rows: Vec<BacklinkDoc> = sqlx::query_as(
        "SELECT DISTINCT d.id, d.title, d.icon, d.project_id, d.updated_at
         FROM knowledge_links l
         INNER JOIN knowledge_docs d ON d.id = l.source_doc_id
         WHERE l.target_type = 'library' AND l.target_id = ? AND d.deleted_at IS NULL
         ORDER BY d.updated_at DESC",
    )
    .bind(item_id)
    .fetch_all(&pool)
    .await?;
    Ok(rows)
}
