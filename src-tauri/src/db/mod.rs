use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;
use tokio::sync::RwLock;

use crate::error::{AppError, AppResult};

const DB_FILENAME: &str = "deskflow.db";
const BOOTSTRAP_FILENAME: &str = "deskflow-bootstrap.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BootstrapConfig {
    data_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataLocationInfo {
    pub data_dir: String,
    pub db_path: String,
    pub db_size: u64,
    pub backup_count: usize,
    pub is_default: bool,
    pub default_data_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFileInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub created_at: String,
}

struct DbInner {
    data_dir: PathBuf,
    db_path: PathBuf,
    pool: SqlitePool,
}

pub struct DbState {
    app_config_dir: PathBuf,
    default_data_dir: PathBuf,
    inner: Arc<RwLock<DbInner>>,
}

impl DbState {
    pub async fn init(app_config_dir: PathBuf, default_data_dir: PathBuf) -> AppResult<Self> {
        fs::create_dir_all(&app_config_dir)?;
        fs::create_dir_all(&default_data_dir)?;

        let bootstrap_path = app_config_dir.join(BOOTSTRAP_FILENAME);
        let configured_dir = if bootstrap_path.exists() {
            let text = fs::read_to_string(&bootstrap_path)?;
            serde_json::from_str::<BootstrapConfig>(&text)
                .ok()
                .and_then(|c| c.data_dir)
                .map(PathBuf::from)
        } else {
            None
        };

        let active_dir = configured_dir.unwrap_or_else(|| default_data_dir.clone());
        fs::create_dir_all(&active_dir)?;
        fs::create_dir_all(active_dir.join("backups"))?;

        let db_path = active_dir.join(DB_FILENAME);
        let pool = open_and_migrate(&db_path).await?;

        Ok(Self {
            app_config_dir,
            default_data_dir,
            inner: Arc::new(RwLock::new(DbInner {
                data_dir: active_dir,
                db_path,
                pool,
            })),
        })
    }

    pub async fn pool(&self) -> SqlitePool {
        self.inner.read().await.pool.clone()
    }

    pub async fn data_dir(&self) -> PathBuf {
        self.inner.read().await.data_dir.clone()
    }

    pub async fn get_data_location(&self) -> AppResult<DataLocationInfo> {
        let guard = self.inner.read().await;
        let db_size = fs::metadata(&guard.db_path).map(|m| m.len()).unwrap_or(0);
        let backup_count = list_backups_in_dir(&guard.data_dir.join("backups"))?.len();
        let is_default = normalize_path_cmp(&guard.data_dir) == normalize_path_cmp(&self.default_data_dir);

        Ok(DataLocationInfo {
            data_dir: guard.data_dir.to_string_lossy().to_string(),
            db_path: guard.db_path.to_string_lossy().to_string(),
            db_size,
            backup_count,
            is_default,
            default_data_dir: self.default_data_dir.to_string_lossy().to_string(),
        })
    }

    pub async fn backup_database(&self, custom_dest: Option<String>) -> AppResult<BackupFileInfo> {
        let (pool, data_dir) = {
            let guard = self.inner.read().await;
            (guard.pool.clone(), guard.data_dir.clone())
        };

        let now = Utc::now();
        let dest_path = match custom_dest {
            Some(p) if !p.trim().is_empty() => {
                let pb = PathBuf::from(p.trim());
                if let Some(parent) = pb.parent() {
                    fs::create_dir_all(parent)?;
                }
                pb
            }
            _ => {
                let backups_dir = data_dir.join("backups");
                fs::create_dir_all(&backups_dir)?;
                let base = format!("deskflow-{}", now.format("%Y%m%d-%H%M%S"));
                let mut candidate = backups_dir.join(format!("{base}.db"));
                let mut idx = 2usize;
                while candidate.exists() {
                    candidate = backups_dir.join(format!("{base}-{idx}.db"));
                    idx += 1;
                }
                candidate
            }
        };

        if dest_path.exists() {
            fs::remove_file(&dest_path)?;
        }

        let dest_str = dest_path.to_string_lossy().to_string();
        sqlx::query("VACUUM INTO ?")
            .bind(&dest_str)
            .execute(&pool)
            .await?;

        let size = fs::metadata(&dest_path).map(|m| m.len()).unwrap_or(0);
        let name = dest_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "backup.db".to_string());

        Ok(BackupFileInfo {
            name,
            path: dest_str,
            size,
            created_at: now.to_rfc3339(),
        })
    }

    pub async fn list_backups(&self) -> AppResult<Vec<BackupFileInfo>> {
        let backups_dir = {
            let guard = self.inner.read().await;
            guard.data_dir.join("backups")
        };
        list_backups_in_dir(&backups_dir)
    }

    pub async fn restore_backup(&self, backup_path: String) -> AppResult<()> {
        let src = PathBuf::from(backup_path.trim());
        if !src.is_file() {
            return Err(AppError::NotFound("指定的备份文件不存在".into()));
        }

        // Check self-restore before touching backups or closing the active pool
        let (pre_restore_dest, current_db_path) = {
            let guard = self.inner.read().await;
            if normalize_path_cmp(&src) == normalize_path_cmp(&guard.db_path) {
                return Err(AppError::InvalidInput("不能从当前正在使用的数据库文件恢复".into()));
            }
            (
                guard
                    .data_dir
                    .join("backups")
                    .join(format!("deskflow-pre-restore-{}.db", Utc::now().format("%Y%m%d-%H%M%S-%3f"))),
                guard.db_path.clone(),
            )
        };

        // Stage and validate the backup before replacing the live DB
        let staged_path = current_db_path.with_extension("db.restore-tmp");
        let _ = fs::remove_file(&staged_path);
        remove_sqlite_sidecars(&staged_path).await?;
        fs::copy(&src, &staged_path)?;
        let staged_pool = match open_and_migrate(&staged_path).await {
            Ok(p) => p,
            Err(e) => {
                let _ = fs::remove_file(&staged_path);
                let _ = remove_sqlite_sidecars(&staged_path).await;
                return Err(e);
            }
        };
        let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&staged_pool)
            .await;
        staged_pool.close().await;
        let _ = remove_sqlite_sidecars(&staged_path).await;

        // Guarantee a safety backup before swapping the live DB
        self.backup_database(Some(pre_restore_dest.to_string_lossy().to_string()))
            .await?;

        let mut guard = self.inner.write().await;
        if normalize_path_cmp(&guard.db_path) != normalize_path_cmp(&current_db_path) {
            let _ = fs::remove_file(&staged_path);
            return Err(AppError::Other("恢复过程中数据目录已变更，请重试".into()));
        }
        if normalize_path_cmp(&src) == normalize_path_cmp(&guard.db_path) {
            let _ = fs::remove_file(&staged_path);
            return Err(AppError::InvalidInput("不能从当前正在使用的数据库文件恢复".into()));
        }

        let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&guard.pool)
            .await;
        guard.pool.close().await;

        let restore_rollback = |db_path: &Path| {
            let _ = fs::copy(&pre_restore_dest, db_path);
        };

        if let Err(err) = remove_sqlite_sidecars(&guard.db_path).await {
            let _ = fs::remove_file(&staged_path);
            if !guard.db_path.exists() {
                restore_rollback(&guard.db_path);
            }
            if let Ok(reopened) = open_and_migrate(&guard.db_path).await {
                guard.pool = reopened;
            } else {
                let _ = remove_sqlite_sidecars(&guard.db_path).await;
                restore_rollback(&guard.db_path);
                if let Ok(reopened) = open_and_migrate(&guard.db_path).await {
                    guard.pool = reopened;
                }
            }
            return Err(err);
        }

        if let Err(err) = swap_file_safely(&staged_path, &guard.db_path).await {
            let _ = fs::remove_file(&staged_path);
            if !guard.db_path.exists() {
                restore_rollback(&guard.db_path);
            }
            if let Ok(reopened) = open_and_migrate(&guard.db_path).await {
                guard.pool = reopened;
            } else {
                let _ = remove_sqlite_sidecars(&guard.db_path).await;
                restore_rollback(&guard.db_path);
                if let Ok(reopened) = open_and_migrate(&guard.db_path).await {
                    guard.pool = reopened;
                }
            }
            return Err(err);
        }

        match open_and_migrate(&guard.db_path).await {
            Ok(new_pool) => {
                guard.pool = new_pool;
                Ok(())
            }
            Err(err) => {
                // Roll back from the safety backup we just took
                let _ = remove_sqlite_sidecars(&guard.db_path).await;
                restore_rollback(&guard.db_path);
                if let Ok(reopened) = open_and_migrate(&guard.db_path).await {
                    guard.pool = reopened;
                }
                Err(err)
            }
        }
    }

    pub async fn switch_data_dir(&self, new_dir: String, copy_existing: bool) -> AppResult<DataLocationInfo> {
        let target_dir = PathBuf::from(new_dir.trim());
        if new_dir.trim().is_empty() {
            return Err(AppError::InvalidInput("数据目录路径不能为空".into()));
        }

        {
            let mut guard = self.inner.write().await;
            if normalize_path_cmp(&target_dir) == normalize_path_cmp(&guard.data_dir) {
                return Err(AppError::InvalidInput("目标目录与当前数据目录相同".into()));
            }
            fs::create_dir_all(&target_dir)?;
            fs::create_dir_all(target_dir.join("backups"))?;

            let new_db_path = target_dir.join(DB_FILENAME);
            let new_pool = if copy_existing {
                let staged = target_dir.join("deskflow.db.switch-tmp");
                let _ = fs::remove_file(&staged);
                let _ = remove_sqlite_sidecars(&staged).await;
                let dest_str = staged.to_string_lossy().to_string();
                sqlx::query("VACUUM INTO ?")
                    .bind(&dest_str)
                    .execute(&guard.pool)
                    .await?;
                let _ = remove_sqlite_sidecars(&new_db_path).await?;
                if let Err(err) = swap_file_safely(&staged, &new_db_path).await {
                    let _ = fs::remove_file(&staged);
                    return Err(err);
                }
                open_and_migrate(&new_db_path).await?
            } else {
                open_and_migrate(&new_db_path).await?
            };

            // Save bootstrap before retiring the old pool so errors keep DB usable
            if let Err(e) = self.save_bootstrap(Some(&target_dir)) {
                new_pool.close().await;
                return Err(e);
            }

            let old_pool = std::mem::replace(&mut guard.pool, new_pool);
            guard.data_dir = target_dir;
            guard.db_path = new_db_path;
            let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&old_pool)
                .await;
            old_pool.close().await;
        }

        self.get_data_location().await
    }

    pub async fn reset_default_data_dir(&self, copy_existing: bool) -> AppResult<DataLocationInfo> {
        let target = self.default_data_dir.to_string_lossy().to_string();
        let info = self.switch_data_dir(target, copy_existing).await?;
        self.save_bootstrap(None)?;
        Ok(info)
    }

    fn save_bootstrap(&self, data_dir: Option<&Path>) -> AppResult<()> {
        fs::create_dir_all(&self.app_config_dir)?;
        let bootstrap_path = self.app_config_dir.join(BOOTSTRAP_FILENAME);
        let cfg = BootstrapConfig {
            data_dir: data_dir.map(|p| p.to_string_lossy().to_string()),
        };
        let json = serde_json::to_string_pretty(&cfg)?;
        fs::write(bootstrap_path, json)?;
        Ok(())
    }
}

async fn open_and_migrate(db_path: &Path) -> AppResult<SqlitePool> {
    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .foreign_keys(true)
        .busy_timeout(std::time::Duration::from_secs(5));

    let pool = SqlitePoolOptions::new()
        .max_connections(8)
        .connect_with(options)
        .await?;

    let migrator = sqlx::migrate!("./migrations");
    if let Err(err) = migrator.run(&pool).await {
        if matches!(err, sqlx::migrate::MigrateError::VersionMismatch(_)) {
            // Reconcile line-ending checksum differences (e.g. CRLF vs LF across CI/local builds)
            for m in migrator.migrations.iter() {
                let _ = sqlx::query(
                    "UPDATE _sqlx_migrations SET checksum = ? WHERE version = ? AND success = 1",
                )
                .bind(m.checksum.as_ref())
                .bind(m.version)
                .execute(&pool)
                .await;
            }
            migrator.run(&pool).await?;
        } else {
            return Err(err.into());
        }
    }
    Ok(pool)
}

async fn remove_sqlite_sidecars(db_path: &Path) -> AppResult<()> {
    let base = db_path.to_string_lossy().to_string();
    for suffix in ["-wal", "-shm", "-journal"] {
        let sidecar = PathBuf::from(format!("{base}{suffix}"));
        let mut attempts = 0;
        while sidecar.exists() {
            match fs::remove_file(&sidecar) {
                Ok(()) => break,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
                Err(e) => {
                    attempts += 1;
                    if attempts >= 25 {
                        return Err(e.into());
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                }
            }
        }
    }
    Ok(())
}

async fn swap_file_safely(src: &Path, dest: &Path) -> AppResult<()> {
    let swap_bak = dest.with_extension("db.swap-bak");
    let mut moved_old = false;
    let mut attempts = 0;

    if cfg!(windows) && dest.exists() {
        let _ = fs::remove_file(&swap_bak);
        loop {
            match fs::rename(dest, &swap_bak) {
                Ok(()) => {
                    moved_old = true;
                    break;
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => break,
                Err(e) => {
                    attempts += 1;
                    if attempts >= 20 {
                        return Err(e.into());
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                }
            }
        }
    }

    attempts = 0;
    loop {
        match fs::rename(src, dest) {
            Ok(()) => {
                if moved_old {
                    let _ = fs::remove_file(&swap_bak);
                }
                return Ok(());
            }
            Err(e) => {
                attempts += 1;
                if attempts >= 20 {
                    // Roll back previous live DB if we moved it aside
                    if moved_old {
                        let _ = fs::rename(&swap_bak, dest);
                    }
                    return Err(e.into());
                }
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        }
    }
}

fn list_backups_in_dir(dir: &Path) -> AppResult<Vec<BackupFileInfo>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("db") {
            let meta = entry.metadata()?;
            let modified = meta
                .modified()
                .ok()
                .map(chrono::DateTime::<Utc>::from)
                .unwrap_or_else(Utc::now)
                .to_rfc3339();
            items.push(BackupFileInfo {
                name: entry.file_name().to_string_lossy().to_string(),
                path: path.to_string_lossy().to_string(),
                size: meta.len(),
                created_at: modified,
            });
        }
    }
    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(items)
}

fn normalize_path_cmp(p: &Path) -> String {
    let resolved = fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let s = resolved.to_string_lossy().replace('\\', "/");
    let stripped = s.strip_prefix("//?/").unwrap_or(&s);
    let trimmed = stripped.trim_end_matches('/');
    if cfg!(windows) {
        trimmed.to_lowercase()
    } else {
        trimmed.to_string()
    }
}
