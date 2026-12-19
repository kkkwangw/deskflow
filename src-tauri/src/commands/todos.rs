use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::db::DbState;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TodoRecord {
    pub id: String,
    pub project_id: Option<String>,
    pub title: String,
    pub note: String,
    pub done: i64,
    pub done_at: Option<String>,
    pub priority: i64,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub remind_at: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TodoFileRecord {
    pub id: String,
    pub todo_id: String,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoWithFiles {
    #[serde(flatten)]
    pub todo: TodoRecord,
    pub files: Vec<TodoFileRecord>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTodoInput {
    pub project_id: Option<String>,
    pub title: String,
    pub note: Option<String>,
    pub priority: Option<i64>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub remind_at: Option<String>,
    pub files: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTodoInput {
    pub id: String,
    pub project_id: Option<Option<String>>,
    pub title: Option<String>,
    pub note: Option<String>,
    pub done: Option<bool>,
    pub priority: Option<i64>,
    pub start_date: Option<Option<String>>,
    pub due_date: Option<Option<String>>,
    pub remind_at: Option<Option<String>>,
}

#[tauri::command]
pub async fn todos_list(
    db: State<'_, DbState>,
    include_deleted: Option<bool>,
    project_id: Option<String>,
) -> AppResult<Vec<TodoWithFiles>> {
    let pool = db.pool().await;
    let show_deleted = include_deleted.unwrap_or(false);

    let rows: Vec<TodoRecord> = match (show_deleted, project_id.filter(|s| !s.is_empty())) {
        (true, Some(pid)) => {
            sqlx::query_as("SELECT * FROM todos WHERE project_id = ? ORDER BY done ASC, priority DESC, updated_at DESC")
                .bind(pid)
                .fetch_all(&pool)
                .await?
        }
        (false, Some(pid)) => {
            sqlx::query_as("SELECT * FROM todos WHERE deleted_at IS NULL AND project_id = ? ORDER BY done ASC, priority DESC, updated_at DESC")
                .bind(pid)
                .fetch_all(&pool)
                .await?
        }
        (true, None) => {
            sqlx::query_as("SELECT * FROM todos ORDER BY done ASC, priority DESC, updated_at DESC")
                .fetch_all(&pool)
                .await?
        }
        (false, None) => {
            sqlx::query_as("SELECT * FROM todos WHERE deleted_at IS NULL ORDER BY done ASC, priority DESC, updated_at DESC")
                .fetch_all(&pool)
                .await?
        }
    };

    let all_files: Vec<TodoFileRecord> = sqlx::query_as("SELECT * FROM todo_files")
        .fetch_all(&pool)
        .await?;

    let out = rows
        .into_iter()
        .map(|todo| {
            let files = all_files
                .iter()
                .filter(|f| f.todo_id == todo.id)
                .cloned()
                .collect();
            TodoWithFiles { todo, files }
        })
        .collect();

    Ok(out)
}

#[tauri::command]
pub async fn todo_create(
    db: State<'_, DbState>,
    input: CreateTodoInput,
) -> AppResult<TodoWithFiles> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::InvalidInput("待办标题不能为空".into()));
    }
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO todos (id, project_id, title, note, done, priority, start_date, due_date, remind_at, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, ?, ?)",
    )
    .bind(&id)
    .bind(&input.project_id)
    .bind(title)
    .bind(input.note.unwrap_or_default())
    .bind(input.priority.unwrap_or(1).clamp(0, 3))
    .bind(&input.start_date)
    .bind(&input.due_date)
    .bind(&input.remind_at)
    .bind(&now)
    .bind(&now)
    .execute(&pool)
    .await?;

    let mut files = Vec::new();
    if let Some(paths) = input.files {
        for fp in paths {
            let clean = fp.trim();
            if clean.is_empty() {
                continue;
            }
            let fid = Uuid::new_v4().to_string();
            sqlx::query("INSERT INTO todo_files (id, todo_id, file_path) VALUES (?, ?, ?)")
                .bind(&fid)
                .bind(&id)
                .bind(clean)
                .execute(&pool)
                .await?;
            files.push(TodoFileRecord {
                id: fid,
                todo_id: id.clone(),
                file_path: clean.to_string(),
            });
        }
    }

    let todo: TodoRecord = sqlx::query_as("SELECT * FROM todos WHERE id = ?")
        .bind(&id)
        .fetch_one(&pool)
        .await?;

    Ok(TodoWithFiles { todo, files })
}

#[tauri::command]
pub async fn todo_update(
    db: State<'_, DbState>,
    input: UpdateTodoInput,
) -> AppResult<TodoWithFiles> {
    let pool = db.pool().await;
    let existing: TodoRecord = sqlx::query_as("SELECT * FROM todos WHERE id = ?")
        .bind(&input.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(|| AppError::NotFound("待办不存在".into()))?;

    let title = input
        .title
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.title);
    if title.is_empty() {
        return Err(AppError::InvalidInput("待办标题不能为空".into()));
    }
    let now = Utc::now().to_rfc3339();
    let (done, done_at) = match input.done {
        Some(true) => (1i64, existing.done_at.or_else(|| Some(now.clone()))),
        Some(false) => (0i64, None),
        None => (existing.done, existing.done_at),
    };

    sqlx::query(
        "UPDATE todos SET project_id = ?, title = ?, note = ?, done = ?, done_at = ?, priority = ?, start_date = ?, due_date = ?, remind_at = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(input.project_id.unwrap_or(existing.project_id))
    .bind(title)
    .bind(input.note.unwrap_or(existing.note))
    .bind(done)
    .bind(done_at)
    .bind(input.priority.unwrap_or(existing.priority).clamp(0, 3))
    .bind(input.start_date.unwrap_or(existing.start_date))
    .bind(input.due_date.unwrap_or(existing.due_date))
    .bind(input.remind_at.unwrap_or(existing.remind_at))
    .bind(&now)
    .bind(&input.id)
    .execute(&pool)
    .await?;

    let todo: TodoRecord = sqlx::query_as("SELECT * FROM todos WHERE id = ?")
        .bind(&input.id)
        .fetch_one(&pool)
        .await?;
    let files: Vec<TodoFileRecord> = sqlx::query_as("SELECT * FROM todo_files WHERE todo_id = ?")
        .bind(&input.id)
        .fetch_all(&pool)
        .await?;

    Ok(TodoWithFiles { todo, files })
}

#[tauri::command]
pub async fn todo_toggle(db: State<'_, DbState>, id: String, done: bool) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    let done_at = if done { Some(now.clone()) } else { None };
    sqlx::query("UPDATE todos SET done = ?, done_at = ?, updated_at = ? WHERE id = ?")
        .bind(if done { 1i64 } else { 0i64 })
        .bind(done_at)
        .bind(now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn todo_soft_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE todos SET deleted_at = ?, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn todo_restore(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    sqlx::query("UPDATE todos SET deleted_at = NULL, updated_at = ? WHERE id = ?")
        .bind(&now)
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn todo_hard_delete(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM todos WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn todo_file_add(
    db: State<'_, DbState>,
    todo_id: String,
    file_path: String,
) -> AppResult<TodoFileRecord> {
    let clean = file_path.trim();
    if clean.is_empty() {
        return Err(AppError::InvalidInput("文件路径不能为空".into()));
    }
    let pool = db.pool().await;
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO todo_files (id, todo_id, file_path) VALUES (?, ?, ?)")
        .bind(&id)
        .bind(&todo_id)
        .bind(clean)
        .execute(&pool)
        .await?;
    Ok(TodoFileRecord {
        id,
        todo_id,
        file_path: clean.to_string(),
    })
}

#[tauri::command]
pub async fn todo_file_remove(db: State<'_, DbState>, id: String) -> AppResult<()> {
    let pool = db.pool().await;
    sqlx::query("DELETE FROM todo_files WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(())
}
