use std::path::Path;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::DbState;
use crate::error::{AppError, AppResult};
use crate::fs_ops::{self, PackagedFile};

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

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct VersionGroupRecord {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub note: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct VersionMemberRecord {
    pub id: String,
    pub group_id: String,
    pub file_path: String,
    pub version_label: String,
    pub is_final: i64,
    pub sort_order: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionGroupWithMembers {
    #[serde(flatten)]
    pub group: VersionGroupRecord,
    pub members: Vec<VersionMemberRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryRecord {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub note: String,
    pub output_path: String,
    pub sent_at: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryFileRecord {
    pub id: String,
    pub delivery_id: String,
    pub source_path: String,
    pub rel_path: String,
    pub size: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryWithFiles {
    #[serde(flatten)]
    pub delivery: DeliveryRecord,
    pub files: Vec<DeliveryFileRecord>,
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
    sqlx::query("UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ? OR parent_id = ?")
        .bind(&now)
        .bind(&now)
        .bind(&id)
        .bind(&id)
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
    sqlx::query("DELETE FROM projects WHERE id = ? OR parent_id = ?")
        .bind(&id)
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
pub struct SaveProjectTypeInput {
    pub id: Option<String>,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub fields_schema_json: Option<String>,
    pub sort_order: Option<i64>,
}

#[tauri::command]
pub async fn project_type_save(
    db: State<'_, DbState>,
    input: SaveProjectTypeInput,
) -> AppResult<ProjectTypeRecord> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("项目类型名称不能为空".into()));
    }
    let pool = db.pool().await;
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("type-{}", Uuid::new_v4()));

    sqlx::query(
        "INSERT INTO project_types (id, name, icon, color, fields_schema_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            icon = excluded.icon,
            color = excluded.color,
            fields_schema_json = excluded.fields_schema_json,
            sort_order = excluded.sort_order",
    )
    .bind(&id)
    .bind(name)
    .bind(input.icon.unwrap_or_else(|| "folder".into()))
    .bind(input.color.unwrap_or_else(|| "#4f46e5".into()))
    .bind(input.fields_schema_json.unwrap_or_else(|| "[]".into()))
    .bind(input.sort_order.unwrap_or(10))
    .execute(&pool)
    .await?;

    // Ensure a newly created type has at least 3 default stages
    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM stages WHERE type_id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    if count.0 == 0 {
        for (idx, (sname, scolor)) in [("筹备中", "#64748b"), ("进行中", "#2563eb"), ("已完成", "#16a34a")]
            .iter()
            .enumerate()
        {
            let sid = format!("stage-{}", Uuid::new_v4());
            sqlx::query("INSERT INTO stages (id, type_id, name, color, sort_order) VALUES (?, ?, ?, ?, ?)")
                .bind(sid)
                .bind(&id)
                .bind(*sname)
                .bind(*scolor)
                .bind((idx + 1) as i64)
                .execute(&pool)
                .await?;
        }
    }

    let rec: ProjectTypeRecord = sqlx::query_as("SELECT * FROM project_types WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn project_type_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let total: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM project_types")
        .fetch_one(&pool)
        .await?;
    if total.0 <= 1 {
        return Err(AppError::InvalidInput("至少需要保留一种项目类型".into()));
    }
    let used: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM projects WHERE type_id = ? AND deleted_at IS NULL")
            .bind(&id)
            .fetch_one(&pool)
            .await?;
    if used.0 > 0 {
        return Err(AppError::InvalidInput("该类型下还有活动项目，无法删除".into()));
    }
    sqlx::query("DELETE FROM project_types WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveStageInput {
    pub id: Option<String>,
    pub type_id: String,
    pub name: String,
    pub color: Option<String>,
    pub sort_order: Option<i64>,
}

#[tauri::command]
pub async fn stage_save(db: State<'_, DbState>, input: SaveStageInput) -> AppResult<StageRecord> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(AppError::InvalidInput("阶段名称不能为空".into()));
    }
    let pool = db.pool().await;
    let id = input
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("stage-{}", Uuid::new_v4()));

    sqlx::query(
        "INSERT INTO stages (id, type_id, name, color, sort_order)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            color = excluded.color,
            sort_order = excluded.sort_order",
    )
    .bind(&id)
    .bind(&input.type_id)
    .bind(name)
    .bind(input.color.unwrap_or_else(|| "#64748b".into()))
    .bind(input.sort_order.unwrap_or(10))
    .execute(&pool)
    .await?;

    let rec: StageRecord = sqlx::query_as("SELECT * FROM stages WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn stage_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("UPDATE projects SET stage_id = NULL WHERE stage_id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    sqlx::query("DELETE FROM stages WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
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
pub async fn folder_templates_list(db: State<'_, DbState>) -> AppResult<Vec<FolderTemplateRecord>> {
    let pool = db.pool().await;
    let rows: Vec<FolderTemplateRecord> =
        sqlx::query_as("SELECT * FROM folder_templates ORDER BY created_at ASC")
            .fetch_all(&pool)
            .await?;
    Ok(rows)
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
pub async fn folder_template_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM folder_templates WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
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

#[tauri::command]
pub async fn version_groups_list(
    db: State<'_, DbState>,
    project_id: String,
) -> AppResult<Vec<VersionGroupWithMembers>> {
    let pool = db.pool().await;
    let groups: Vec<VersionGroupRecord> = sqlx::query_as(
        "SELECT * FROM version_groups WHERE project_id = ? ORDER BY updated_at DESC",
    )
    .bind(&project_id)
    .fetch_all(&pool)
    .await?;

    let mut out = Vec::with_capacity(groups.len());
    for g in groups {
        let members: Vec<VersionMemberRecord> = sqlx::query_as(
            "SELECT * FROM version_members WHERE group_id = ? ORDER BY is_final DESC, sort_order ASC, created_at ASC",
        )
        .bind(&g.id)
        .fetch_all(&pool)
        .await?;
        out.push(VersionGroupWithMembers { group: g, members });
    }
    Ok(out)
}

#[tauri::command]
pub async fn version_group_create(
    db: State<'_, DbState>,
    project_id: String,
    name: String,
    note: Option<String>,
) -> AppResult<VersionGroupRecord> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err(AppError::InvalidInput("版本组名称不能为空".into()));
    }
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO version_groups (id, project_id, name, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(clean)
    .bind(note.unwrap_or_default())
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let rec: VersionGroupRecord = sqlx::query_as("SELECT * FROM version_groups WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn version_group_rename(
    db: State<'_, DbState>,
    id: String,
    name: String,
    note: Option<String>,
) -> AppResult<()> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err(AppError::InvalidInput("版本组名称不能为空".into()));
    }
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE version_groups SET name = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?",
    )
    .bind(clean)
    .bind(note)
    .bind(now)
    .bind(&id)
    .execute(&pool)
    .await?;
    Ok(())
}

#[tauri::command]
pub async fn version_group_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM version_groups WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn version_member_add(
    db: State<'_, DbState>,
    group_id: String,
    file_path: String,
    version_label: Option<String>,
) -> AppResult<VersionMemberRecord> {
    let clean_path = file_path.trim();
    if clean_path.is_empty() {
        return Err(AppError::InvalidInput("文件路径不能为空".into()));
    }
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let label = version_label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "v1".into());

    sqlx::query(
        "INSERT INTO version_members (id, group_id, file_path, version_label, is_final, sort_order, created_at)
         VALUES (?, ?, ?, ?, 0, 0, ?)",
    )
    .bind(&id)
    .bind(&group_id)
    .bind(clean_path)
    .bind(label)
    .bind(&now)
    .execute(&pool)
    .await?;

    sqlx::query("UPDATE version_groups SET updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&group_id)
        .execute(&pool)
        .await?;

    let rec: VersionMemberRecord = sqlx::query_as("SELECT * FROM version_members WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    Ok(rec)
}

#[tauri::command]
pub async fn version_member_remove(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM version_members WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn version_member_set_final(
    db: State<'_, DbState>,
    group_id: String,
    member_id: String,
    is_final: bool,
) -> AppResult<()> {
    let pool = db.pool().await;
    let mut tx = pool.begin().await?;
    if is_final {
        sqlx::query("UPDATE version_members SET is_final = 0 WHERE group_id = ?")
            .bind(&group_id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("UPDATE version_members SET is_final = ? WHERE id = ? AND group_id = ?")
        .bind(if is_final { 1i64 } else { 0i64 })
        .bind(&member_id)
        .bind(&group_id)
        .execute(&mut *tx)
        .await?;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE version_groups SET updated_at = ? WHERE id = ?")
        .bind(now)
        .bind(&group_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

#[tauri::command]
pub async fn deliveries_list(
    db: State<'_, DbState>,
    project_id: String,
) -> AppResult<Vec<DeliveryWithFiles>> {
    let pool = db.pool().await;
    let deliveries: Vec<DeliveryRecord> = sqlx::query_as(
        "SELECT * FROM deliveries WHERE project_id = ? ORDER BY sent_at DESC",
    )
    .bind(&project_id)
    .fetch_all(&pool)
    .await?;

    let mut out = Vec::with_capacity(deliveries.len());
    for d in deliveries {
        let files: Vec<DeliveryFileRecord> = sqlx::query_as(
            "SELECT * FROM delivery_files WHERE delivery_id = ? ORDER BY rel_path ASC",
        )
        .bind(&d.id)
        .fetch_all(&pool)
        .await?;
        out.push(DeliveryWithFiles { delivery: d, files });
    }
    Ok(out)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeliveryInput {
    pub project_id: String,
    pub title: String,
    pub note: Option<String>,
    pub sources: Vec<String>,
    pub output_path: String,
    pub as_zip: bool,
}

#[tauri::command]
pub async fn delivery_create(
    db: State<'_, DbState>,
    input: CreateDeliveryInput,
) -> AppResult<DeliveryWithFiles> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err(AppError::InvalidInput("交付名称不能为空".into()));
    }
    let output_path = input.output_path.trim().to_string();
    let sources = input.sources;
    let as_zip = input.as_zip;

    let out_clone = output_path.clone();
    let packaged: Vec<PackagedFile> = tokio::task::spawn_blocking(move || {
        fs_ops::create_delivery_package(&sources, Path::new(&out_clone), as_zip)
    })
    .await
    .map_err(|e| AppError::Other(format!("打包任务中断: {e}")))??;

    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    let mut tx = pool.begin().await?;
    sqlx::query(
        "INSERT INTO deliveries (id, project_id, title, note, output_path, sent_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.project_id)
    .bind(&title)
    .bind(input.note.unwrap_or_default())
    .bind(&output_path)
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await?;

    for pf in &packaged {
        let fid = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO delivery_files (id, delivery_id, source_path, rel_path, size)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(fid)
        .bind(&id)
        .bind(&pf.source_path)
        .bind(&pf.rel_path)
        .bind(pf.size as i64)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    let delivery: DeliveryRecord = sqlx::query_as("SELECT * FROM deliveries WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;
    let files: Vec<DeliveryFileRecord> =
        sqlx::query_as("SELECT * FROM delivery_files WHERE delivery_id = ? ORDER BY rel_path ASC")
            .bind(&id)
            .fetch_all(&pool)
            .await?;

    Ok(DeliveryWithFiles { delivery, files })
}

#[tauri::command]
pub async fn delivery_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM deliveries WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await?;
    Ok(())
}
