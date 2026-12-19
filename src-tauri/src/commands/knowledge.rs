use std::fs;
use std::path::Path;

use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::commands::library::BacklinkDoc;
use crate::db::DbState;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeDocSummary {
    pub id: String,
    pub project_id: Option<String>,
    pub parent_id: Option<String>,
    pub title: String,
    pub icon: String,
    pub plain_text: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeDocRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub parent_id: Option<String>,
    pub title: String,
    pub icon: String,
    pub content_json: String,
    pub plain_text: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeLinkInput {
    pub target_type: String,
    pub target_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateKnowledgeDocInput {
    pub project_id: Option<String>,
    pub parent_id: Option<String>,
    pub title: String,
    pub icon: Option<String>,
    pub content_json: Option<String>,
    pub plain_text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateKnowledgeDocInput {
    pub id: String,
    pub project_id: Option<Option<String>>,
    pub parent_id: Option<Option<String>>,
    pub title: Option<String>,
    pub icon: Option<String>,
    pub content_json: Option<String>,
    pub plain_text: Option<String>,
    pub links: Option<Vec<KnowledgeLinkInput>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KbAttachmentResult {
    pub path: String,
    pub name: String,
    pub size: u64,
}

#[tauri::command]
pub async fn kb_list(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
    project_id: Option<String>,
) -> AppResult<Vec<KnowledgeDocSummary>> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);

    let rows: Vec<KnowledgeDocSummary> = match (show_deleted, project_id.filter(|s| !s.is_empty())) {
        (true, Some(pid)) => {
            sqlx::query_as(
                "SELECT id, project_id, parent_id, title, icon, plain_text, sort_order, created_at, updated_at, deleted_at
                 FROM knowledge_docs WHERE project_id = ? ORDER BY sort_order ASC, updated_at DESC",
            )
            .bind(pid)
            .fetch_all(&pool)
            .await?
        }
        (false, Some(pid)) => {
            sqlx::query_as(
                "SELECT id, project_id, parent_id, title, icon, plain_text, sort_order, created_at, updated_at, deleted_at
                 FROM knowledge_docs WHERE deleted_at IS NULL AND project_id = ? ORDER BY sort_order ASC, updated_at DESC",
            )
            .bind(pid)
            .fetch_all(&pool)
            .await?
        }
        (true, None) => {
            sqlx::query_as(
                "SELECT id, project_id, parent_id, title, icon, plain_text, sort_order, created_at, updated_at, deleted_at
                 FROM knowledge_docs ORDER BY sort_order ASC, updated_at DESC",
            )
            .fetch_all(&pool)
            .await?
        }
        (false, None) => {
            sqlx::query_as(
                "SELECT id, project_id, parent_id, title, icon, plain_text, sort_order, created_at, updated_at, deleted_at
                 FROM knowledge_docs WHERE deleted_at IS NULL ORDER BY sort_order ASC, updated_at DESC",
            )
            .fetch_all(&pool)
            .await?
        }
    };
    Ok(rows)
}

#[tauri::command]
pub async fn kb_get(db: State<'_, DbState>, id: String) -> AppResult<KnowledgeDocRecord> {
    let pool = db.pool().await;
    sqlx::query_as("SELECT * FROM knowledge_docs WHERE id = ?")
        .bind(&id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("知识库文档不存在".into()))
}

#[tauri::command]
pub async fn kb_create(
    db: State<'_, DbState>,
    input: CreateKnowledgeDocInput,
) -> AppResult<KnowledgeDocRecord> {
    let title = input.title.trim();
    let final_title = if title.is_empty() { "未命名文档" } else { title };
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let content_json = input
        .content_json
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r#"{"type":"doc","content":[{"type":"paragraph"}]}"#.into());

    sqlx::query(
        "INSERT INTO knowledge_docs (id, project_id, parent_id, title, icon, content_json, plain_text, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
    )
    .bind(&id)
    .bind(&input.project_id)
    .bind(&input.parent_id)
    .bind(final_title)
    .bind(input.icon.unwrap_or_else(|| "file-text".into()))
    .bind(content_json)
    .bind(input.plain_text.unwrap_or_default())
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: KnowledgeDocRecord = sqlx::query_as("SELECT * FROM knowledge_docs WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn kb_update(
    db: State<'_, DbState>,
    input: UpdateKnowledgeDocInput,
) -> AppResult<KnowledgeDocRecord> {
    let pool = db.pool().await;
    let existing: KnowledgeDocRecord = sqlx::query_as("SELECT * FROM knowledge_docs WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("知识库文档不存在".into()))?;

    let parent_id = input.parent_id.unwrap_or(existing.parent_id);
    if parent_id.as_deref() == Some(&input.id) {
        return Err(AppError::InvalidInput("文档不能作为自身的子文档".into()));
    }

    let now = Utc::now().to_rfc3339();
    let mut tx = pool.begin().await?;
    sqlx::query(
        "UPDATE knowledge_docs SET project_id = ?, parent_id = ?, title = ?, icon = ?, content_json = ?, plain_text = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(input.project_id.unwrap_or(existing.project_id))
    .bind(parent_id)
    .bind(input.title.unwrap_or(existing.title))
    .bind(input.icon.unwrap_or(existing.icon))
    .bind(input.content_json.unwrap_or(existing.content_json))
    .bind(input.plain_text.unwrap_or(existing.plain_text))
    .bind(&now)
    .bind(&input.id)
    .execute(&mut *tx)
    .await?;

    if let Some(links) = input.links {
        sqlx::query("DELETE FROM knowledge_links WHERE source_doc_id = ?")
            .bind(&input.id)
            .execute(&mut *tx)
            .await?;
        for link in links {
            if link.target_id.trim().is_empty() || link.target_type.trim().is_empty() {
                continue;
            }
            let lid = Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO knowledge_links (id, source_doc_id, target_type, target_id) VALUES (?, ?, ?, ?)",
            )
            .bind(lid)
            .bind(&input.id)
            .bind(link.target_type.trim())
            .bind(link.target_id.trim())
            .execute(&mut *tx)
            .await?;
        }
    }

    tx.commit().await?;

    let rec: KnowledgeDocRecord = sqlx::query_as("SELECT * FROM knowledge_docs WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn kb_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE knowledge_docs SET deleted_at = ?, updated_at = ? WHERE id = ? OR parent_id = ?")
        .bind(&now)
        .bind(&now)
        .bind(&id)
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn kb_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE knowledge_docs SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn kb_hard_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM knowledge_docs WHERE id = ? OR parent_id = ?")
        .bind(&id)
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn kb_backlinks(
    db: State<'_, DbState>,
    doc_id: String,
) -> AppResult<Vec<BacklinkDoc>> {
    let pool = db.pool().await;
    let rows: Vec<BacklinkDoc> = sqlx::query_as(
        "SELECT DISTINCT d.id, d.title, d.icon, d.project_id, d.updated_at
         FROM knowledge_links l
         INNER JOIN knowledge_docs d ON d.id = l.source_doc_id
         WHERE l.target_type = 'doc' AND l.target_id = ? AND d.deleted_at IS NULL
         ORDER BY d.updated_at DESC",
    )
    .bind(doc_id)
    .fetch_all(&pool)
    .await?;
    Ok(rows)
}

#[tauri::command]
pub async fn kb_save_attachment(
    db: State<'_, DbState>,
    doc_id: String,
    source_path: Option<String>,
    file_name: Option<String>,
    data_base64: Option<String>,
) -> AppResult<KbAttachmentResult> {
    let attach_dir = db.data_dir().await.join("kb_attachments").join(&doc_id);
    fs::create_dir_all(&attach_dir)?;

    if let Some(src_str) = source_path.filter(|s| !s.trim().is_empty()) {
        let src = Path::new(src_str.trim());
        if !src.is_file() {
            return Err(AppError::NotFound("要插入的附件文件不存在".into()));
        }
        let name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "attachment".into());
        let prefix = Uuid::new_v4().simple().to_string();
        let dest = attach_dir.join(format!("{}_{}", &prefix[..8], name));
        fs::copy(src, &dest)?;
        let size = fs::metadata(&dest)?.len();
        return Ok(KbAttachmentResult {
            path: dest.to_string_lossy().to_string(),
            name,
            size,
        });
    }

    if let Some(b64) = data_base64.filter(|s| !s.trim().is_empty()) {
        let raw_b64 = b64.split(',').next_back().unwrap_or(&b64);
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(raw_b64)
            .map_err(|e| AppError::InvalidInput(format!("附件数据解码失败: {e}")))?;
        let name = file_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("image-{}.png", &Uuid::new_v4().simple().to_string()[..8]));
        let prefix = Uuid::new_v4().simple().to_string();
        let dest = attach_dir.join(format!("{}_{}", &prefix[..8], name));
        fs::write(&dest, &bytes)?;
        let size = bytes.len() as u64;
        return Ok(KbAttachmentResult {
            path: dest.to_string_lossy().to_string(),
            name,
            size,
        });
    }

    Err(AppError::InvalidInput("未提供附件来源路径或数据".into()))
}
