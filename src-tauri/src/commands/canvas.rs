use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::DbState;
use crate::error::AppResult;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CanvasNodeRecord {
    pub id: String,
    pub project_id: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub data_json: String,
    pub parent_group_id: Option<String>,
    pub z_index: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CanvasEdgeRecord {
    pub id: String,
    pub project_id: String,
    pub source_id: String,
    pub target_id: String,
    pub label: String,
    pub style_json: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasSnapshot {
    pub nodes: Vec<CanvasNodeRecord>,
    pub edges: Vec<CanvasEdgeRecord>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCanvasNodeInput {
    pub id: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub data_json: String,
    pub parent_group_id: Option<String>,
    pub z_index: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveCanvasEdgeInput {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub label: Option<String>,
    pub style_json: Option<String>,
}

#[tauri::command]
pub async fn canvas_load(db: State<'_, DbState>, project_id: String) -> AppResult<CanvasSnapshot> {
    let pool = db.pool().await;
    let nodes: Vec<CanvasNodeRecord> =
        sqlx::query_as("SELECT * FROM canvas_nodes WHERE project_id = ? ORDER BY z_index ASC, id ASC")
            .bind(&project_id)
            .fetch_all(&pool)
            .await?;
    let edges: Vec<CanvasEdgeRecord> =
        sqlx::query_as("SELECT * FROM canvas_edges WHERE project_id = ? ORDER BY id ASC")
            .bind(&project_id)
            .fetch_all(&pool)
            .await?;
    Ok(CanvasSnapshot { nodes, edges })
}

#[tauri::command]
pub async fn canvas_save(
    db: State<'_, DbState>,
    project_id: String,
    nodes: Vec<SaveCanvasNodeInput>,
    edges: Vec<SaveCanvasEdgeInput>,
) -> AppResult<()> {
    let pool = db.pool().await;
    let now = Utc::now().to_rfc3339();
    let mut tx = pool.begin().await?;

    sqlx::query("DELETE FROM canvas_edges WHERE project_id = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM canvas_nodes WHERE project_id = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;

    for n in nodes {
        sqlx::query(
            "INSERT INTO canvas_nodes (id, project_id, kind, x, y, width, height, data_json, parent_group_id, z_index, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(n.id)
        .bind(&project_id)
        .bind(n.kind)
        .bind(n.x)
        .bind(n.y)
        .bind(n.width)
        .bind(n.height)
        .bind(n.data_json)
        .bind(n.parent_group_id)
        .bind(n.z_index.unwrap_or(0))
        .bind(&now)
        .execute(&mut *tx)
        .await?;
    }

    for e in edges {
        sqlx::query(
            "INSERT INTO canvas_edges (id, project_id, source_id, target_id, label, style_json)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(e.id)
        .bind(&project_id)
        .bind(e.source_id)
        .bind(e.target_id)
        .bind(e.label.unwrap_or_default())
        .bind(e.style_json.unwrap_or_else(|| "{}".into()))
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    Ok(())
}
