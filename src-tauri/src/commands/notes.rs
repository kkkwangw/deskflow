use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::DbState;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct QuickNoteRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub title: String,
    pub content: String,
    pub pinned: i64,
    pub tags_json: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteInput {
    pub project_id: Option<String>,
    pub title: Option<String>,
    pub content: String,
    pub pinned: Option<bool>,
    pub tags_json: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNoteInput {
    pub id: String,
    pub project_id: Option<Option<String>>,
    pub title: Option<String>,
    pub content: Option<String>,
    pub pinned: Option<bool>,
    pub tags_json: Option<String>,
}

#[tauri::command]
pub async fn notes_list(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
    project_id: Option<String>,
) -> AppResult<Vec<QuickNoteRecord>> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);

    let rows: Vec<QuickNoteRecord> = match (show_deleted, project_id.filter(|s| !s.is_empty())) {
        (true, Some(pid)) => {
            sqlx::query_as("SELECT * FROM quick_notes WHERE project_id = ? ORDER BY pinned DESC, updated_at DESC")
                .bind(pid)
                .fetch_all(&pool)
                .await?
        }
        (false, Some(pid)) => {
            sqlx::query_as("SELECT * FROM quick_notes WHERE deleted_at IS NULL AND project_id = ? ORDER BY pinned DESC, updated_at DESC")
                .bind(pid)
                .fetch_all(&pool)
                .await?
        }
        (true, None) => {
            sqlx::query_as("SELECT * FROM quick_notes ORDER BY pinned DESC, updated_at DESC")
                .fetch_all(&pool)
                .await?
        }
        (false, None) => {
            sqlx::query_as("SELECT * FROM quick_notes WHERE deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC")
                .fetch_all(&pool)
                .await?
        }
    };
    Ok(rows)
}

#[tauri::command]
pub async fn note_create(
    db: State<'_, DbState>,
    input: CreateNoteInput,
) -> AppResult<QuickNoteRecord> {
    if input.content.trim().is_empty() && input.title.as_deref().unwrap_or("").trim().is_empty() {
        return Err(AppError::InvalidInput("速记标题和内容不能同时为空".into()));
    }
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO quick_notes (id, project_id, title, content, pinned, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.project_id)
    .bind(input.title.unwrap_or_default().trim())
    .bind(&input.content)
    .bind(if input.pinned.unwrap_or(false) { 1i64 } else { 0i64 })
    .bind(input.tags_json.unwrap_or_else(|| "[]".into()))
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: QuickNoteRecord = sqlx::query_as("SELECT * FROM quick_notes WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn note_update(
    db: State<'_, DbState>,
    input: UpdateNoteInput,
) -> AppResult<QuickNoteRecord> {
    let pool = db.pool().await;
    let existing: QuickNoteRecord = sqlx::query_as("SELECT * FROM quick_notes WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("速记不存在".into()))?;

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE quick_notes SET project_id = ?, title = ?, content = ?, pinned = ?, tags_json = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(input.project_id.unwrap_or(existing.project_id))
    .bind(input.title.unwrap_or(existing.title))
    .bind(input.content.unwrap_or(existing.content))
    .bind(match input.pinned {
        Some(b) => if b { 1i64 } else { 0i64 },
        None => existing.pinned,
    })
    .bind(input.tags_json.unwrap_or(existing.tags_json))
    .bind(&now)
    .bind(&input.id)
    .execute(&pool)
    .await?;

    let rec: QuickNoteRecord = sqlx::query_as("SELECT * FROM quick_notes WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn note_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE quick_notes SET deleted_at = ?, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn note_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE quick_notes SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn note_hard_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM quick_notes WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}
