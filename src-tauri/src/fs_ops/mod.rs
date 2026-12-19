pub mod archive;

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::UNIX_EPOCH;

use base64::Engine;

use serde::{Deserialize, Serialize};
use walkdir::{DirEntry, WalkDir};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<i64>,
    pub ext: String,
    pub is_hidden: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub name: String,
    pub path: String,
    pub root: String,
    pub rel: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<i64>,
    pub ext: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderStats {
    pub file_count: usize,
    pub dir_count: usize,
    pub total_bytes: u64,
    pub recent_files: Vec<FsEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreviewResult {
    pub content: String,
    pub truncated: bool,
    pub total_size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackagedFile {
    pub source_path: String,
    pub rel_path: String,
    pub size: u64,
}

#[derive(Default)]
pub struct SearchCancelState {
    pub active_ticket: Arc<AtomicU64>,
}

impl SearchCancelState {
    pub fn cancel(&self, ticket: u64) {
        self.active_ticket.store(ticket, Ordering::Relaxed);
    }
}

pub fn list_dir(dir: &Path, include_hidden: bool) -> AppResult<Vec<FsEntry>> {
    if !dir.exists() {
        return Err(AppError::NotFound(format!("目录不存在: {}", dir.display())));
    }
    if !dir.is_dir() {
        return Err(AppError::InvalidInput(format!("路径不是文件夹: {}", dir.display())));
    }

    let mut entries = Vec::new();
    for item in fs::read_dir(dir)? {
        let item = match item {
            Ok(i) => i,
            Err(_) => continue,
        };
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        let hidden = is_hidden_name(&name, &path);
        if !include_hidden && hidden {
            continue;
        }
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let is_dir = meta.is_dir();
        let size = if is_dir { 0 } else { meta.len() };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64);
        let ext = if is_dir {
            String::new()
        } else {
            extract_ext(&name)
        };
        entries.push(FsEntry {
            name,
            path: path.to_string_lossy().to_string(),
            is_dir,
            size,
            modified,
            ext,
            is_hidden: hidden,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

pub fn create_dir(parent: &Path, name: &str) -> AppResult<FsEntry> {
    let clean = sanitize_entry_name(name)?;
    let target = parent.join(&clean);
    if target.exists() {
        return Err(AppError::InvalidInput(format!("已存在同名项目: {clean}")));
    }
    fs::create_dir_all(&target)?;
    build_fs_entry(&target)
}

pub fn create_file(parent: &Path, name: &str, content: &str) -> AppResult<FsEntry> {
    let clean = sanitize_entry_name(name)?;
    let target = parent.join(&clean);
    if target.exists() {
        return Err(AppError::InvalidInput(format!("已存在同名文件: {clean}")));
    }
    fs::create_dir_all(parent)?;
    fs::write(&target, content.as_bytes())?;
    build_fs_entry(&target)
}

pub fn rename_entry(path: &Path, new_name: &str) -> AppResult<FsEntry> {
    if !path.exists() {
        return Err(AppError::NotFound("要重命名的目标不存在".into()));
    }
    let clean = sanitize_entry_name(new_name)?;
    let parent = path
        .parent()
        .ok_or_else(|| AppError::InvalidInput("无法解析父目录".into()))?;
    let dest = parent.join(&clean);
    if dest.exists() && dest != path {
        return Err(AppError::InvalidInput(format!("目标名称已存在: {clean}")));
    }
    fs::rename(path, &dest)?;
    build_fs_entry(&dest)
}

pub fn duplicate_entry(path: &Path) -> AppResult<FsEntry> {
    if !path.exists() {
        return Err(AppError::NotFound("源文件不存在".into()));
    }
    let parent = path
        .parent()
        .ok_or_else(|| AppError::InvalidInput("无法解析父目录".into()))?;
    let name = path
        .file_name()
        .ok_or_else(|| AppError::InvalidInput("无效的文件名".into()))?
        .to_string_lossy()
        .to_string();
    let dest = unique_copy_path(parent, &name, path.is_dir());
    if path.is_dir() {
        copy_dir_all(path, &dest)?;
    } else {
        fs::copy(path, &dest)?;
    }
    build_fs_entry(&dest)
}

pub fn copy_entries(sources: &[String], dest_dir: &Path) -> AppResult<Vec<String>> {
    if !dest_dir.is_dir() {
        return Err(AppError::NotFound("目标目录不存在".into()));
    }
    let mut created = Vec::new();
    for src_str in sources {
        let src = Path::new(src_str);
        if !src.exists() {
            continue;
        }
        let name = src
            .file_name()
            .ok_or_else(|| AppError::InvalidInput("无效的源路径".into()))?
            .to_string_lossy()
            .to_string();
        if src.is_dir() && is_same_or_descendant(src, dest_dir) {
            return Err(AppError::InvalidInput(format!(
                "不能将文件夹复制到自身或子目录中: {name}"
            )));
        }
        let dest = unique_copy_path(dest_dir, &name, src.is_dir());
        if src.is_dir() {
            copy_dir_all(src, &dest)?;
        } else {
            fs::copy(src, &dest)?;
        }
        created.push(dest.to_string_lossy().to_string());
    }
    Ok(created)
}

pub fn move_entries(sources: &[String], dest_dir: &Path) -> AppResult<Vec<String>> {
    if !dest_dir.is_dir() {
        return Err(AppError::NotFound("目标目录不存在".into()));
    }
    let mut moved = Vec::new();
    for src_str in sources {
        let src = Path::new(src_str);
        if !src.exists() {
            continue;
        }
        let name = src
            .file_name()
            .ok_or_else(|| AppError::InvalidInput("无效的源路径".into()))?
            .to_string_lossy()
            .to_string();
        if src.is_dir() && is_same_or_descendant(src, dest_dir) {
            return Err(AppError::InvalidInput(format!(
                "不能将文件夹移动到自身或子目录中: {name}"
            )));
        }
        let dest = unique_copy_path(dest_dir, &name, src.is_dir());
        if fs::rename(src, &dest).is_err() {
            if src.is_dir() {
                copy_dir_all(src, &dest)?;
                fs::remove_dir_all(src)?;
            } else {
                fs::copy(src, &dest)?;
                fs::remove_file(src)?;
            }
        }
        moved.push(dest.to_string_lossy().to_string());
    }
    Ok(moved)
}

pub fn trash_entries(paths: &[String], permanent: bool) -> AppResult<()> {
    let existing: Vec<PathBuf> = paths
        .iter()
        .map(PathBuf::from)
        .filter(|p| p.exists())
        .collect();
    if existing.is_empty() {
        return Ok(());
    }
    if permanent {
        for p in existing {
            if p.is_dir() {
                fs::remove_dir_all(p)?;
            } else {
                fs::remove_file(p)?;
            }
        }
    } else {
        trash::delete_all(&existing)?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum TemplateTreeNode {
    Path(String),
    Branch {
        name: String,
        #[serde(default)]
        children: Vec<TemplateTreeNode>,
    },
}

pub fn apply_folder_template(root_dir: &Path, tree_json: &str) -> AppResult<Vec<String>> {
    if !root_dir.exists() {
        fs::create_dir_all(root_dir)?;
    }
    if !root_dir.is_dir() {
        return Err(AppError::InvalidInput("目标路径不是目录".into()));
    }
    let nodes: Vec<TemplateTreeNode> = serde_json::from_str(tree_json)?;
    let mut rel_paths = Vec::new();
    collect_template_paths(&nodes, Path::new(""), &mut rel_paths)?;

    let mut created = Vec::new();
    for rel in rel_paths {
        let full = root_dir.join(&rel);
        fs::create_dir_all(&full)?;
        created.push(full.to_string_lossy().to_string());
    }
    Ok(created)
}

fn collect_template_paths(
    nodes: &[TemplateTreeNode],
    prefix: &Path,
    out: &mut Vec<PathBuf>,
) -> AppResult<()> {
    for node in nodes {
        match node {
            TemplateTreeNode::Path(rel_str) => {
                let rel = validate_relative_path(rel_str)?;
                out.push(prefix.join(rel));
            }
            TemplateTreeNode::Branch { name, children } => {
                let clean = sanitize_entry_name(name)?;
                let next = prefix.join(clean);
                out.push(next.clone());
                collect_template_paths(children, &next, out)?;
            }
        }
    }
    Ok(())
}

fn validate_relative_path(raw: &str) -> AppResult<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::InvalidInput("模板路径不能为空或包含空字符".into()));
    }
    if trimmed.contains(':') {
        return Err(AppError::InvalidInput(format!("非法模板路径: {trimmed}")));
    }
    let normalized = trimmed.replace('\\', "/");
    let path = Path::new(&normalized);
    if path.is_absolute() {
        return Err(AppError::InvalidInput(format!("模板路径不能为绝对路径: {trimmed}")));
    }
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Normal(part) => {
                let s = part.to_string_lossy();
                if s.is_empty() || s == "." || s == ".." {
                    return Err(AppError::InvalidInput(format!("非法模板路径段: {trimmed}")));
                }
                out.push(part);
            }
            Component::CurDir => {}
            _ => {
                return Err(AppError::InvalidInput(format!("模板路径不能包含父级跳转: {trimmed}")));
            }
        }
    }
    if out.as_os_str().is_empty() {
        return Err(AppError::InvalidInput("模板路径不能为空".into()));
    }
    Ok(out)
}

pub fn search_files(
    roots: &[String],
    query: &str,
    exts: Option<&[String]>,
    limit: usize,
    ticket: u64,
    active_ticket: &AtomicU64,
) -> Vec<SearchHit> {
    let q = query.trim().to_lowercase();
    let ext_set: Option<HashSet<String>> = exts.map(|list| {
        list.iter()
            .map(|e| e.trim().trim_start_matches('.').to_lowercase())
            .filter(|e| !e.is_empty())
            .collect()
    });
    let cap = limit.clamp(1, 2000);
    let mut hits = Vec::new();

    for root_str in roots {
        let root_path = Path::new(root_str);
        if !root_path.is_dir() {
            continue;
        }
        let walker = WalkDir::new(root_path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| !should_skip_walk(e));

        for entry in walker.flatten() {
            if active_ticket.load(Ordering::Relaxed) != ticket {
                return hits;
            }
            if entry.depth() == 0 {
                continue;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().is_dir();
            let ext = if is_dir {
                String::new()
            } else {
                extract_ext(&name)
            };

            if let Some(ref set) = ext_set {
                if is_dir || !set.contains(&ext) {
                    continue;
                }
            }

            if !q.is_empty() && !name.to_lowercase().contains(&q) {
                continue;
            }

            let meta = entry.metadata().ok();
            let size = if is_dir {
                0
            } else {
                meta.as_ref().map(|m| m.len()).unwrap_or(0)
            };
            let modified = meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64);

            let rel = path
                .strip_prefix(root_path)
                .map(|r| r.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| name.clone());

            hits.push(SearchHit {
                name,
                path: path.to_string_lossy().to_string(),
                root: root_str.clone(),
                rel,
                is_dir,
                size,
                modified,
                ext,
            });

            if hits.len() >= cap {
                return hits;
            }
        }
    }

    hits
}

pub fn folder_stats(dir: &Path) -> AppResult<FolderStats> {
    if !dir.is_dir() {
        return Err(AppError::NotFound("目标文件夹不存在".into()));
    }
    let mut file_count = 0usize;
    let mut dir_count = 0usize;
    let mut total_bytes = 0u64;
    let mut recent_files: Vec<FsEntry> = Vec::new();
    let now_ms = chrono::Utc::now().timestamp_millis();
    let cutoff_ms = now_ms - 14 * 24 * 60 * 60 * 1000;

    let walker = WalkDir::new(dir)
        .follow_links(false)
        .max_depth(8)
        .into_iter()
        .filter_entry(|e| !should_skip_walk(e));

    for entry in walker.flatten() {
        if entry.depth() == 0 {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_dir() {
            dir_count += 1;
            continue;
        }
        file_count += 1;
        let size = meta.len();
        total_bytes += size;

        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64);
        if let Some(ts) = modified {
            if ts >= cutoff_ms {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                recent_files.push(FsEntry {
                    ext: extract_ext(&name),
                    name,
                    path: path.to_string_lossy().to_string(),
                    is_dir: false,
                    size,
                    modified: Some(ts),
                    is_hidden: false,
                });
            }
        }
    }

    recent_files.sort_by(|a, b| b.modified.cmp(&a.modified));
    recent_files.truncate(20);

    Ok(FolderStats {
        file_count,
        dir_count,
        total_bytes,
        recent_files,
    })
}

pub fn read_text_preview(path: &Path, max_bytes: usize) -> AppResult<TextPreviewResult> {
    if !path.is_file() {
        return Err(AppError::NotFound("文件不存在".into()));
    }
    let meta = fs::metadata(path)?;
    let total_size = meta.len();
    let cap = max_bytes.clamp(1024, 2 * 1024 * 1024);

    let mut file = File::open(path)?;
    let mut buf = vec![0u8; (total_size as usize).min(cap)];
    let read_n = file.read(&mut buf)?;
    buf.truncate(read_n);

    let content = String::from_utf8_lossy(&buf).to_string();
    let truncated = (total_size as usize) > read_n;
    Ok(TextPreviewResult {
        content,
        truncated,
        total_size,
    })
}

pub fn read_bytes(path: &Path, max_bytes: usize) -> AppResult<Vec<u8>> {
    if !path.is_file() {
        return Err(AppError::NotFound("文件不存在".into()));
    }
    let meta = fs::metadata(path)?;
    let cap = max_bytes.clamp(1024, 128 * 1024 * 1024);
    if meta.len() > cap as u64 {
        return Err(AppError::InvalidInput(format!(
            "文件过大（{} MB），超过内置预览上限 {} MB，请使用系统默认程序打开",
            meta.len() / (1024 * 1024),
            cap / (1024 * 1024)
        )));
    }
    let mut file = File::open(path)?;
    let mut buf = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut buf)?;
    Ok(buf)
}

pub fn write_bytes_base64(path: &Path, data_base64: &str) -> AppResult<FsEntry> {
    let raw_b64 = data_base64.split(',').next_back().unwrap_or(data_base64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| AppError::InvalidInput(format!("数据解码失败: {e}")))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, bytes)?;
    build_fs_entry(path)
}

pub fn create_delivery_package(
    sources: &[String],
    output_path: &Path,
    as_zip: bool,
) -> AppResult<Vec<PackagedFile>> {
    if sources.is_empty() {
        return Err(AppError::InvalidInput("请至少选择一个文件或文件夹".into()));
    }
    let mut manifest = Vec::new();

    if as_zip {
        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = File::create(output_path)?;
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for src_str in sources {
            let src = Path::new(src_str);
            if !src.exists() {
                continue;
            }
            let base_name = src
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "item".into());

            if src.is_file() {
                let size = fs::metadata(src)?.len();
                zip.start_file(&base_name, opts)?;
                let mut f = File::open(src)?;
                std::io::copy(&mut f, &mut zip)?;
                manifest.push(PackagedFile {
                    source_path: src_str.clone(),
                    rel_path: base_name,
                    size,
                });
            } else if src.is_dir() {
                for entry in WalkDir::new(src).into_iter().flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        continue;
                    }
                    let rel = p
                        .strip_prefix(src)
                        .map(|r| format!("{}/{}", base_name, r.to_string_lossy().replace('\\', "/")))
                        .unwrap_or_else(|_| base_name.clone());
                    let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    zip.start_file(&rel, opts)?;
                    let mut f = File::open(p)?;
                    std::io::copy(&mut f, &mut zip)?;
                    manifest.push(PackagedFile {
                        source_path: p.to_string_lossy().to_string(),
                        rel_path: rel,
                        size,
                    });
                }
            }
        }
        zip.finish()?;
    } else {
        fs::create_dir_all(output_path)?;
        for src_str in sources {
            let src = Path::new(src_str);
            if !src.exists() {
                continue;
            }
            let name = src
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "item".into());
            let dest = unique_copy_path(output_path, &name, src.is_dir());
            let dest_name = dest
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or(name);
            if src.is_dir() {
                copy_dir_all(src, &dest)?;
                for entry in WalkDir::new(src).into_iter().flatten() {
                    if entry.path().is_file() {
                        let rel = entry
                            .path()
                            .strip_prefix(src)
                            .map(|r| format!("{}/{}", dest_name, r.to_string_lossy().replace('\\', "/")))
                            .unwrap_or_else(|_| dest_name.clone());
                        manifest.push(PackagedFile {
                            source_path: entry.path().to_string_lossy().to_string(),
                            rel_path: rel,
                            size: entry.metadata().map(|m| m.len()).unwrap_or(0),
                        });
                    }
                }
            } else {
                let size = fs::metadata(src)?.len();
                fs::copy(src, &dest)?;
                manifest.push(PackagedFile {
                    source_path: src_str.clone(),
                    rel_path: dest_name,
                    size,
                });
            }
        }
    }

    Ok(manifest)
}

fn build_fs_entry(path: &Path) -> AppResult<FsEntry> {
    let meta = fs::metadata(path)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let is_dir = meta.is_dir();
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);
    Ok(FsEntry {
        ext: if is_dir { String::new() } else { extract_ext(&name) },
        is_hidden: is_hidden_name(&name, path),
        name,
        path: path.to_string_lossy().to_string(),
        is_dir,
        size: if is_dir { 0 } else { meta.len() },
        modified,
    })
}

fn sanitize_entry_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(AppError::InvalidInput("文件或文件夹名称包含非法字符".into()));
    }
    Ok(trimmed.to_string())
}

fn extract_ext(name: &str) -> String {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
}

fn is_hidden_name(name: &str, _path: &Path) -> bool {
    if name.starts_with('.') || name.starts_with("~$") {
        return true;
    }
    let lower = name.to_lowercase();
    matches!(
        lower.as_str(),
        "thumbs.db" | "desktop.ini" | "$recycle.bin" | "system volume information"
    )
}

fn should_skip_walk(entry: &DirEntry) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    let name = entry.file_name().to_string_lossy();
    let lower = name.to_lowercase();
    matches!(
        lower.as_str(),
        ".git" | "node_modules" | "target" | "$recycle.bin" | "__macosx"
    ) || name.starts_with("~$")
}

pub fn unique_copy_path(parent: &Path, name: &str, is_dir: bool) -> PathBuf {
    let candidate = parent.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = if is_dir {
        (name.to_string(), String::new())
    } else {
        match name.rfind('.') {
            Some(idx) if idx > 0 => (name[..idx].to_string(), name[idx..].to_string()),
            _ => (name.to_string(), String::new()),
        }
    };
    for i in 2..=9999 {
        let next = parent.join(format!("{stem} ({i}){ext}"));
        if !next.exists() {
            return next;
        }
    }
    parent.join(format!("{stem} ({}){ext}", uuid::Uuid::new_v4()))
}

fn is_same_or_descendant(src: &Path, dest: &Path) -> bool {
    let s = fs::canonicalize(src).unwrap_or_else(|_| src.to_path_buf());
    let d = fs::canonicalize(dest).unwrap_or_else(|_| dest.to_path_buf());
    d == s || d.starts_with(&s)
}

pub fn copy_dir_all(src: &Path, dst: &Path) -> AppResult<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

// Keep unused Write import cleanly silenced if needed
#[allow(dead_code)]
fn _touch_write_trait<W: Write>(_w: W) {}
