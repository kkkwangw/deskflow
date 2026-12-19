use std::collections::HashSet;
use std::path::{Component, Path};
use std::sync::Mutex;
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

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
                        let should_skip = p.components().any(|c| match c {
                            Component::Normal(part) => {
                                let name = part.to_string_lossy().to_lowercase();
                                name == ".git" || name == "node_modules" || name == "target"
                            }
                            _ => false,
                        });
                        if should_skip {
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
