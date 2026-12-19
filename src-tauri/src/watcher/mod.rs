use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeskIncomingItem {
    pub root: String,
    pub path: String,
    pub name: String,
    pub size: u64,
    pub is_dir: bool,
    pub modified: Option<i64>,
}

pub struct WatcherState {
    inner: Mutex<Option<Debouncer<notify::RecommendedWatcher>>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }
}

impl WatcherState {
    pub fn set_watched_roots(&self, app: AppHandle, roots: Vec<String>) -> AppResult<Vec<String>> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Other("文件监听锁异常".into()))?;
        *guard = None;

        let valid_roots: Vec<String> = roots
            .into_iter()
            .filter(|r| Path::new(r).is_dir())
            .collect();

        if valid_roots.is_empty() {
            return Ok(Vec::new());
        }

        let app_clone = app.clone();
        let mut debouncer = new_debouncer(
            Duration::from_millis(350),
            move |res: DebounceEventResult| {
                if let Ok(events) = res {
                    let mut dirs = HashSet::new();
                    for ev in events {
                        let p = ev.path;
                        let name = p
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("")
                            .to_lowercase();
                        if name == ".git" || name == "node_modules" || name == "target" {
                            continue;
                        }
                        if let Some(parent) = p.parent() {
                            dirs.insert(parent.to_string_lossy().to_string());
                        }
                    }
                    if !dirs.is_empty() {
                        let list: Vec<String> = dirs.into_iter().collect();
                        let _ = app_clone.emit("fs-changed", list);
                    }
                }
            },
        )
        .map_err(|e| AppError::Other(format!("启动文件监听失败: {e}")))?;

        let mut active = Vec::new();
        for root in valid_roots {
            let p = Path::new(&root);
            if debouncer.watcher().watch(p, RecursiveMode::Recursive).is_ok() {
                active.push(root);
            }
        }

        *guard = Some(debouncer);
        Ok(active)
    }
}

pub struct DeskWatcherState {
    inner: Mutex<Option<Debouncer<notify::RecommendedWatcher>>>,
}

impl Default for DeskWatcherState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }
}

impl DeskWatcherState {
    pub fn watch_channels(&self, app: AppHandle, roots: Vec<String>) -> AppResult<Vec<String>> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| AppError::Other("案头监听锁异常".into()))?;
        *guard = None;

        let valid_roots: Vec<String> = roots
            .into_iter()
            .filter(|r| Path::new(r).is_dir())
            .collect();
        if valid_roots.is_empty() {
            return Ok(Vec::new());
        }

        let roots_for_cb = valid_roots.clone();
        let app_clone = app.clone();
        let mut debouncer = new_debouncer(
            Duration::from_millis(500),
            move |res: DebounceEventResult| {
                let Ok(events) = res else {
                    return;
                };
                let mut seen = HashSet::new();
                let mut incoming = Vec::new();
                for ev in events {
                    let p = ev.path;
                    if !p.exists() {
                        continue;
                    }
                    let name = p
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_string();
                    if is_ignored_desk_temp(&name) {
                        continue;
                    }
                    let key = p.to_string_lossy().to_lowercase();
                    if !seen.insert(key) {
                        continue;
                    }
                    let meta = match std::fs::metadata(&p) {
                        Ok(m) => m,
                        Err(_) => continue,
                    };
                    if meta.is_dir() {
                        continue;
                    }
                    let matched_root = roots_for_cb
                        .iter()
                        .find(|r| {
                            p.to_string_lossy()
                                .replace('\\', "/")
                                .to_lowercase()
                                .starts_with(&r.replace('\\', "/").to_lowercase())
                        })
                        .cloned()
                        .unwrap_or_default();
                    let modified = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64);

                    incoming.push(DeskIncomingItem {
                        root: matched_root,
                        path: p.to_string_lossy().to_string(),
                        name,
                        size: meta.len(),
                        is_dir: false,
                        modified,
                    });
                }
                if !incoming.is_empty() {
                    let _ = app_clone.emit("desk-incoming", incoming);
                }
            },
        )
        .map_err(|e| AppError::Other(format!("启动案头监听失败: {e}")))?;

        let mut active = Vec::new();
        for root in valid_roots {
            if debouncer
                .watcher()
                .watch(Path::new(&root), RecursiveMode::Recursive)
                .is_ok()
            {
                active.push(root);
            }
        }

        *guard = Some(debouncer);
        Ok(active)
    }
}

pub fn is_ignored_desk_temp(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with('.')
        || lower.starts_with("~$")
        || lower == "thumbs.db"
        || lower == "desktop.ini"
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".partial")
        || lower.ends_with(".crdownload")
        || lower.ends_with(".download")
}
