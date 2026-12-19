use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::DbState;
use crate::error::{AppError, AppResult};
use crate::fs_ops;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTypeRecord {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub fields_schema_json: String,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct StageRecord {
    pub id: String,
    pub type_id: String,
    pub name: String,
    pub color: String,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: String,
    pub parent_id: Option<String>,
    pub type_id: String,
    pub stage_id: Option<String>,
    pub name: String,
    pub code: String,
    pub summary: String,
    pub status: String,
    pub progress: i64,
    pub pinned: i64,
    pub tags_json: String,
    pub extra_json: String,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProjectLocationRecord {
    pub id: String,
    pub project_id: String,
    pub path: String,
    pub label: String,
    pub is_primary: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct FolderTemplateRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub tree_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsSnapshot {
    pub projects: Vec<ProjectRecord>,
    pub locations: Vec<ProjectLocationRecord>,
    pub types: Vec<ProjectTypeRecord>,
    pub stages: Vec<StageRecord>,
    pub templates: Vec<FolderTemplateRecord>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    pub parent_id: Option<String>,
    pub type_id: String,
    pub stage_id: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub summary: Option<String>,
    pub status: Option<String>,
    pub progress: Option<i64>,
    pub pinned: Option<bool>,
    pub tags_json: Option<String>,
    pub extra_json: Option<String>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub root_path: Option<String>,
    pub root_label: Option<String>,
    pub template_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectInput {
    pub id: String,
    pub parent_id: Option<Option<String>>,
    pub type_id: Option<String>,
    pub stage_id: Option<Option<String>>,
    pub name: Option<String>,
    pub code: Option<String>,
    pub summary: Option<String>,
    pub status: Option<String>,
    pub progress: Option<i64>,
    pub pinned: Option<bool>,
    pub tags_json: Option<String>,
    pub extra_json: Option<String>,
    pub start_date: Option<Option<String>>,
    pub due_date: Option<Option<String>>,
}

#[tauri::command]
pub async fn projects_snapshot(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
) -> AppResult<ProjectsSnapshot> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);

    let projects: Vec<ProjectRecord> = if show_deleted {
        sqlx::query_as(
            "SELECT * FROM projects ORDER BY pinned DESC, updated_at DESC",
        )
        .fetch_all(&pool)
        .await?
    } else {
        sqlx::query_as(
            "SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY pinned DESC, updated_at DESC",
        )
        .fetch_all(&pool)
        .await?
    };

    let locations: Vec<ProjectLocationRecord> =
        sqlx::query_as("SELECT * FROM project_locations ORDER BY is_primary DESC, created_at ASC")
            .fetch_all(&pool)
            .await?;

    let types: Vec<ProjectTypeRecord> =
        sqlx::query_as("SELECT * FROM project_types ORDER BY sort_order ASC, name ASC")
            .fetch_all(&pool)
            .await?;

    let stages: Vec<StageRecord> =
        sqlx::query_as("SELECT * FROM stages ORDER BY sort_order ASC, name ASC")
            .fetch_all(&pool)
            .await?;

    let templates: Vec<FolderTemplateRecord> =
        sqlx::query_as("SELECT * FROM folder_templates ORDER BY created_at ASC")
            .fetch_all(&pool)
            .await?;

    Ok(ProjectsSnapshot {
        projects,
        locations,
        types,
        stages,
        templates,
    })
}

#[tauri::command]
pub async fn project_create(
    db: State<'_, DbState>,
    input: CreateProjectInput,
) -> AppResult<ProjectRecord> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("项目名称不能为空".into()));
    }

    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO projects (id, parent_id, type_id, stage_id, name, code, summary, status, progress, pinned, tags_json, extra_json, start_date, due_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.parent_id)
    .bind(&input.type_id)
    .bind(&input.stage_id)
    .bind(name)
    .bind(input.code.unwrap_or_default())
    .bind(input.summary.unwrap_or_default())
    .bind(input.status.unwrap_or_else(|| "active".into()))
    .bind(input.progress.unwrap_or(0).clamp(0, 100))
    .bind(if input.pinned.unwrap_or(false) { 1i64 } else { 0i64 })
    .bind(input.tags_json.unwrap_or_else(|| "[]".into()))
    .bind(input.extra_json.unwrap_or_else(|| "{}".into()))
    .bind(&input.start_date)
    .bind(&input.due_date)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    if let Some(root_path) = input.root_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        std::fs::create_dir_all(root_path)?;
        let loc_id = Uuid::new_v4().to_string();
        let label = input
            .root_label
            .unwrap_or_else(|| "主目录".to_string());
        sqlx::query(
            "INSERT INTO project_locations (id, project_id, path, label, is_primary, created_at)
             VALUES (?, ?, ?, ?, 1, ?)",
        )
        .bind(loc_id)
        .bind(&id)
        .bind(root_path)
        .bind(label)
        .bind(&now)
        .execute(&pool)
        .await?;

        if let Some(tpl_id) = input.template_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let tpl: Option<FolderTemplateRecord> =
                sqlx::query_as("SELECT * FROM folder_templates WHERE id = ?")
                    .bind(tpl_id)
                    .fetch_optional(&pool)
                    .await?;
            if let Some(t) = tpl {
                fs_ops::apply_folder_template(Path::new(root_path), &t.tree_json)?;
            }
        }
    }

    let created: ProjectRecord = sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(created)
}

#[tauri::command]
pub async fn project_update(
    db: State<'_, DbState>,
    input: UpdateProjectInput,
) -> AppResult<ProjectRecord> {
    let pool = db.pool().await;
    let existing: ProjectRecord = sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("项目不存在".into()))?;

    let name = input
        .name
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.name);
    if name.is_empty() {
        return Err(AppError::InvalidInput("项目名称不能为空".into()));
    }
    let parent_id = input.parent_id.unwrap_or(existing.parent_id);
    if parent_id.as_deref() == Some(&input.id) {
        return Err(AppError::InvalidInput("项目不能作为自身的子项目".into()));
    }

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE projects SET
            parent_id = ?, type_id = ?, stage_id = ?, name = ?, code = ?, summary = ?,
            status = ?, progress = ?, pinned = ?, tags_json = ?, extra_json = ?,
            start_date = ?, due_date = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(parent_id)
    .bind(input.type_id.unwrap_or(existing.type_id))
    .bind(input.stage_id.unwrap_or(existing.stage_id))
    .bind(name)
    .bind(input.code.unwrap_or(existing.code))
    .bind(input.summary.unwrap_or(existing.summary))
    .bind(input.status.unwrap_or(existing.status))
    .bind(input.progress.unwrap_or(existing.progress).clamp(0, 100))
    .bind(match input.pinned {
        Some(b) => if b { 1i64 } else { 0i64 },
        None => existing.pinned,
    })
    .bind(input.tags_json.unwrap_or(existing.tags_json))
    .bind(input.extra_json.unwrap_or(existing.extra_json))
    .bind(input.start_date.unwrap_or(existing.start_date))
    .bind(input.due_date.unwrap_or(existing.due_date))
    .bind(now)
    .bind(&input.id)
    .execute(&pool)
    .await?;

    let updated: ProjectRecord = sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    Ok(updated)
}

#[tauri::command]
pub async fn project_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "WITH RECURSIVE tree(id) AS (
            SELECT ?
            UNION ALL
            SELECT p.id FROM projects p INNER JOIN tree t ON p.parent_id = t.id
         )
         UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id IN (SELECT id FROM tree)",
    )
    .bind(&id)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn project_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE projects SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn project_hard_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query(
        "WITH RECURSIVE tree(id) AS (
            SELECT ?
            UNION ALL
            SELECT p.id FROM projects p INNER JOIN tree t ON p.parent_id = t.id
         )
         DELETE FROM projects WHERE id IN (SELECT id FROM tree)",
    )
    .bind(&id)
    .execute(&pool)
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn project_location_add(
    db: State<'_, DbState>,
    project_id: String,
    path: String,
    label: Option<String>,
) -> AppResult<ProjectLocationRecord> {
    let clean_path = path.trim();
    if clean_path.is_empty() {
        return Err(AppError::InvalidInput("目录路径不能为空".into()));
    }
    if !Path::new(clean_path).is_dir() {
        return Err(AppError::NotFound("所选文件夹不存在".into()));
    }
    let pool = db.pool().await;
    let existing_count: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM project_locations WHERE project_id = ?")
            .bind(&project_id)
            .fetch_one(&pool)
            .await?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let derived_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            Path::new(clean_path)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "目录".into())
        });
    let is_primary = if existing_count.0 == 0 { 1i64 } else { 0i64 };

    sqlx::query(
        "INSERT INTO project_locations (id, project_id, path, label, is_primary, created_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(clean_path)
    .bind(derived_label)
    .bind(is_primary)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: ProjectLocationRecord = sqlx::query_as("SELECT * FROM project_locations WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn project_location_remove(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM project_locations WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn project_location_set_primary(
    db: State<'_, DbState>,
    project_id: String,
    location_id: String,
) -> AppResult<()> {
    let pool = db.pool().await;
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE project_locations SET is_primary = 0 WHERE project_id = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE project_locations SET is_primary = 1 WHERE id = ? AND project_id = ?")
        .bind(&location_id)
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFolderTemplateInput {
    pub id: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub tree_json: String,
}

#[tauri::command]
pub async fn folder_template_save(
    db: State<'_, DbState>,
    input: SaveFolderTemplateInput,
) -> AppResult<FolderTemplateRecord> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("模板名称不能为空".into()));
    }
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("tpl-{}", Uuid::new_v4()));

    sqlx::query(
        "INSERT INTO folder_templates (id, name, description, tree_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            tree_json = excluded.tree_json,
            updated_at = excluded.updated_at",
    )
    .bind(&id)
    .bind(name)
    .bind(input.description.unwrap_or_default())
    .bind(&input.tree_json)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: FolderTemplateRecord = sqlx::query_as("SELECT * FROM folder_templates WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn folder_template_apply(
    db: State<'_, DbState>,
    template_id: String,
    target_dir: String,
) -> AppResult<Vec<String>> {
    let pool = db.pool().await;
    let tpl: FolderTemplateRecord = sqlx::query_as("SELECT * FROM folder_templates WHERE id = ?")
        .bind(&template_id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("文件夹模板不存在".into()))?;
    fs_ops::apply_folder_template(Path::new(target_dir.trim()), &tpl.tree_json)
}
