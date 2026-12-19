use std::path::Path;
use std::sync::atomic::Ordering;

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};
use crate::fs_ops::{
    self, FolderStats, FsEntry, SearchCancelState, SearchHit, TextPreviewResult,
};
use crate::platform::{self, OpenDocInfo};
use crate::watcher::WatcherState;

#[tauri::command]
pub async fn fs_list_dir(path: String, include_hidden: Option<bool>) -> AppResult<Vec<FsEntry>> {
    let show_hidden = include_hidden.unwrap_or(false);
    tokio::task::spawn_blocking(move || fs_ops::list_dir(Path::new(path.trim()), show_hidden))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_create_dir(parent: String, name: String) -> AppResult<FsEntry> {
    fs_ops::create_dir(Path::new(parent.trim()), &name)
}

#[tauri::command]
pub async fn fs_create_file(
    parent: String,
    name: String,
    content: Option<String>,
) -> AppResult<FsEntry> {
    fs_ops::create_file(Path::new(parent.trim()), &name, &content.unwrap_or_default())
}

#[tauri::command]
pub async fn fs_rename(path: String, new_name: String) -> AppResult<FsEntry> {
    fs_ops::rename_entry(Path::new(path.trim()), &new_name)
}

#[tauri::command]
pub async fn fs_duplicate(path: String) -> AppResult<FsEntry> {
    tokio::task::spawn_blocking(move || fs_ops::duplicate_entry(Path::new(path.trim())))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_copy(sources: Vec<String>, dest_dir: String) -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(move || fs_ops::copy_entries(&sources, Path::new(dest_dir.trim())))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_move(sources: Vec<String>, dest_dir: String) -> AppResult<Vec<String>> {
    tokio::task::spawn_blocking(move || fs_ops::move_entries(&sources, Path::new(dest_dir.trim())))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_trash(paths: Vec<String>, permanent: Option<bool>) -> AppResult<()> {
    let perm = permanent.unwrap_or(false);
    tokio::task::spawn_blocking(move || fs_ops::trash_entries(&paths, perm))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_open(app: AppHandle, path: String) -> AppResult<()> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(AppError::NotFound("要打开的文件或目录不存在".into()));
    }
    app.opener()
        .open_path(target.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::Other(format!("无法打开文件: {e}")))
}

#[tauri::command]
pub async fn fs_reveal(path: String) -> AppResult<()> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(AppError::NotFound("要定位的文件或目录不存在".into()));
    }
    platform::reveal_in_file_manager(target)
}

#[tauri::command]
pub async fn fs_search(
    cancel: State<'_, SearchCancelState>,
    roots: Vec<String>,
    query: String,
    exts: Option<Vec<String>>,
    limit: Option<usize>,
    ticket: u64,
) -> AppResult<Vec<SearchHit>> {
    cancel.active_ticket.store(ticket, Ordering::Relaxed);
    let active = cancel.active_ticket.clone();
    let cap = limit.unwrap_or(300);

    let hits = tokio::task::spawn_blocking(move || {
        fs_ops::search_files(&roots, &query, exts.as_deref(), cap, ticket, &active)
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))?;

    Ok(hits)
}

#[tauri::command]
pub async fn fs_cancel_search(cancel: State<'_, SearchCancelState>, next_ticket: u64) -> AppResult<()> {
    cancel.cancel(next_ticket);
    Ok(())
}

#[tauri::command]
pub async fn fs_folder_stats(dir: String) -> AppResult<FolderStats> {
    tokio::task::spawn_blocking(move || fs_ops::folder_stats(Path::new(dir.trim())))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_read_text(path: String, max_bytes: Option<usize>) -> AppResult<TextPreviewResult> {
    let limit = max_bytes.unwrap_or(512 * 1024);
    tokio::task::spawn_blocking(move || fs_ops::read_text_preview(Path::new(path.trim()), limit))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_read_bytes(
    path: String,
    max_bytes: Option<usize>,
) -> AppResult<tauri::ipc::Response> {
    let limit = max_bytes.unwrap_or(64 * 1024 * 1024);
    let bytes =
        tokio::task::spawn_blocking(move || fs_ops::read_bytes(Path::new(path.trim()), limit))
            .await
            .map_err(|e| AppError::Other(e.to_string()))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn fs_write_bytes(path: String, data_base64: String) -> AppResult<FsEntry> {
    tokio::task::spawn_blocking(move || {
        fs_ops::write_bytes_base64(Path::new(path.trim()), &data_base64)
    })
    .await
    .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_list_archive(path: String) -> AppResult<fs_ops::archive::ArchiveListResult> {
    tokio::task::spawn_blocking(move || fs_ops::archive::list_archive(Path::new(path.trim())))
        .await
        .map_err(|e| AppError::Other(e.to_string()))?
}

#[tauri::command]
pub async fn fs_open_docs(dirs: Vec<String>) -> AppResult<Vec<OpenDocInfo>> {
    Ok(tokio::task::spawn_blocking(move || platform::detect_open_documents(&dirs))
        .await
        .unwrap_or_default())
}

#[tauri::command]
pub async fn fs_watch(
    app: AppHandle,
    watcher: State<'_, WatcherState>,
    roots: Vec<String>,
) -> AppResult<Vec<String>> {
    watcher.set_watched_roots(app, roots)
}

#[tauri::command]
pub async fn fs_unwatch(app: AppHandle, watcher: State<'_, WatcherState>) -> AppResult<()> {
    watcher.set_watched_roots(app, Vec::new())?;
    Ok(())
}
