pub mod commands;
pub mod db;
pub mod error;
pub mod fs_ops;
pub mod platform;
pub mod watcher;

use std::sync::atomic::Ordering;

use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use commands::settings::DesktopState;
use db::DbState;
use fs_ops::SearchCancelState;
use watcher::WatcherState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        if let Some(win) = app.get_webview_window("main") {
                            let visible = win.is_visible().unwrap_or(true);
                            let focused = win.is_focused().unwrap_or(false);
                            if visible && focused {
                                let _ = win.hide();
                            } else {
                                let _ = win.unminimize();
                                let _ = win.show();
                                let _ = win.set_focus();
                                let _ = app.emit("deskflow:quick-search", ());
                            }
                        }
                    }
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            let config_dir = handle
                .path()
                .app_config_dir()
                .expect("failed to resolve app config dir");
            let data_dir = handle
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir")
                .join("data");

            let db_state = tauri::async_runtime::block_on(DbState::init(config_dir, data_dir))
                .expect("failed to initialize Deskflow SQLite database");

            let close_to_tray = tauri::async_runtime::block_on(async {
                let pool = db_state.pool().await;
                let row: Option<(String,)> = sqlx::query_as(
                    "SELECT value_json FROM app_settings WHERE key = 'desktop.closeToTray'",
                )
                .fetch_optional(&pool)
                .await
                .ok()
                .flatten();
                row.and_then(|(s,)| serde_json::from_str::<bool>(&s).ok())
                    .unwrap_or(false)
            });

            let desktop_state = DesktopState::default();
            desktop_state
                .close_to_tray
                .store(close_to_tray, Ordering::Relaxed);

            app.manage(db_state);
            app.manage(desktop_state);
            app.manage(SearchCancelState::default());
            app.manage(WatcherState::default());

            let show_item = MenuItemBuilder::with_id("show", "显示 Deskflow").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出 Deskflow").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&show_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .tooltip("Deskflow")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            if let Err(err) = app.global_shortcut().register("CmdOrCtrl+Shift+Space") {
                eprintln!("deskflow: failed to register global shortcut: {err}");
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let desktop = window.app_handle().state::<DesktopState>();
                    if desktop.close_to_tray.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::settings::platform_info,
            commands::settings::settings_get_all,
            commands::settings::settings_set,
            commands::settings::data_location,
            commands::settings::data_backup,
            commands::settings::data_list_backups,
            commands::settings::data_restore,
            commands::settings::data_switch_dir,
            commands::settings::data_reset_default,
            commands::settings::desktop_get_autostart,
            commands::settings::desktop_set_autostart,
            commands::settings::desktop_set_close_to_tray,
            commands::settings::desktop_quit,
            commands::projects::projects_snapshot,
            commands::projects::project_create,
            commands::projects::project_update,
            commands::projects::project_soft_delete,
            commands::projects::project_restore,
            commands::projects::project_hard_delete,
            commands::projects::project_location_add,
            commands::projects::project_location_remove,
            commands::projects::project_location_set_primary,
            commands::projects::folder_template_save,
            commands::projects::folder_template_apply,
            commands::files::fs_list_dir,
            commands::files::fs_create_dir,
            commands::files::fs_create_file,
            commands::files::fs_rename,
            commands::files::fs_duplicate,
            commands::files::fs_copy,
            commands::files::fs_move,
            commands::files::fs_trash,
            commands::files::fs_open,
            commands::files::fs_reveal,
            commands::files::fs_search,
            commands::files::fs_cancel_search,
            commands::files::fs_folder_stats,
            commands::files::fs_read_text,
            commands::files::fs_read_bytes,
            commands::files::fs_write_bytes,
            commands::files::fs_list_archive,
            commands::files::fs_open_docs,
            commands::files::fs_watch,
            commands::files::fs_unwatch,
            commands::todos::todos_list,
            commands::todos::todo_create,
            commands::todos::todo_update,
            commands::todos::todo_toggle,
            commands::todos::todo_soft_delete,
            commands::todos::todo_restore,
            commands::todos::todo_hard_delete,
            commands::todos::todo_file_add,
            commands::todos::todo_file_remove,
            commands::archives::archives_list,
            commands::archives::archive_create,
            commands::archives::archive_update,
            commands::archives::archive_soft_delete,
            commands::archives::archive_restore,
            commands::archives::archive_hard_delete,
            commands::canvas::canvas_load,
            commands::canvas::canvas_save,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Deskflow")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;
    use std::sync::atomic::AtomicU64;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("deskflow-test-{label}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[tokio::test]
    async fn sqlite_migration_backup_and_restore_work() {
        let root = temp_dir("db");
        let cfg = root.join("cfg");
        let data = root.join("data");

        let db = DbState::init(cfg.clone(), data.clone()).await.unwrap();
        let pool = db.pool().await;

        let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM project_types")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert!(count.0 >= 3, "default project_types should be seeded");

        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO projects (id, type_id, name, created_at, updated_at) VALUES ('p1', 'type-general', '备份测试项目', ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .unwrap();

        let backup = db.backup_database(None).await.unwrap();
        assert!(std::path::Path::new(&backup.path).exists());
        assert!(backup.size > 0);

        sqlx::query("DELETE FROM projects WHERE id = 'p1'")
            .execute(&pool)
            .await
            .unwrap();
        db.restore_backup(backup.path).await.unwrap();

        let pool2 = db.pool().await;
        let restored: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM projects WHERE id = 'p1'")
            .fetch_one(&pool2)
            .await
            .unwrap();
        assert_eq!(restored.0, 1);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn folder_template_rejects_traversal_and_creates_dirs() {
        let root = temp_dir("tpl");
        let bad = fs_ops::apply_folder_template(&root, r#"["../escape"]"#);
        assert!(bad.is_err());

        let bad_abs = fs_ops::apply_folder_template(&root, r#"["C:/Windows/System32"]"#);
        assert!(bad_abs.is_err());

        let ok = fs_ops::apply_folder_template(&root, r#"["01_输入", "02_输出/定稿"]"#).unwrap();
        assert_eq!(ok.len(), 2);
        assert!(root.join("01_输入").is_dir());
        assert!(root.join("02_输出/定稿").is_dir());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn search_and_zip_archive_listing_work() {
        let root = temp_dir("zip");
        let src_dir = root.join("src");
        fs::create_dir_all(src_dir.join("sub")).unwrap();
        fs::write(src_dir.join("report.md"), "# Hello").unwrap();
        fs::write(src_dir.join("sub/notes.txt"), "world").unwrap();

        let ticket = AtomicU64::new(7);
        let hits = fs_ops::search_files(
            &[src_dir.to_string_lossy().to_string()],
            "notes",
            None,
            50,
            7,
            &ticket,
        );
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "notes.txt");

        let zip_out = root.join("delivery.zip");
        {
            let file = fs::File::create(&zip_out).unwrap();
            let mut zip = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            zip.start_file("src/report.md", opts).unwrap();
            zip.write_all(b"# Hello").unwrap();
            zip.start_file("src/sub/notes.txt", opts).unwrap();
            zip.write_all(b"world").unwrap();
            zip.finish().unwrap();
        }
        assert!(zip_out.is_file());
        assert!(fs::metadata(&zip_out).unwrap().len() > 0);

        // Verify archive reader reads the generated ZIP
        let listed = fs_ops::archive::list_archive(&zip_out).unwrap();
        assert_eq!(listed.format, "ZIP");
        assert_eq!(listed.total_entries, 2);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn archive_lists_tar_gz_and_write_bytes() {
        let root = temp_dir("targz");
        let tgz_path = root.join("sample.tar.gz");
        {
            let file = fs::File::create(&tgz_path).unwrap();
            let enc = flate2::write::GzEncoder::new(file, flate2::Compression::default());
            let mut builder = tar::Builder::new(enc);
            let data = b"hello tar gz";
            let mut header = tar::Header::new_gnu();
            header.set_size(data.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder.append_data(&mut header, "docs/readme.txt", &data[..]).unwrap();
            builder.into_inner().unwrap().finish().unwrap();
        }
        let res = fs_ops::archive::list_archive(&tgz_path).unwrap();
        assert_eq!(res.format, "TAR.GZ");
        assert_eq!(res.total_entries, 1);
        assert_eq!(res.entries[0].path, "docs/readme.txt");

        let b64_file = root.join("out.bin");
        let entry = fs_ops::write_bytes_base64(&b64_file, "aGVsbG8=").unwrap();
        assert_eq!(entry.size, 5);
        assert_eq!(fs_ops::read_bytes(&b64_file, 1024).unwrap(), b"hello");

        let mut f = fs::File::create(root.join("plain.txt")).unwrap();
        f.write_all(b"ok").unwrap();
        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn core_tables_and_canvas_crud_work() {
        let root = temp_dir("core");
        let db = DbState::init(root.join("cfg"), root.join("data")).await.unwrap();
        let pool = db.pool().await;
        let now = chrono::Utc::now().to_rfc3339();

        // Project
        sqlx::query("INSERT INTO projects (id, type_id, name, created_at, updated_at) VALUES ('proj-1', 'type-general', '综合测试', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();

        // Todo + file link
        sqlx::query("INSERT INTO todos (id, project_id, title, priority, created_at, updated_at) VALUES ('t1', 'proj-1', '完成预览器', 2, ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO todo_files (id, todo_id, file_path) VALUES ('tf1', 't1', 'C:/demo.pdf')")
            .execute(&pool).await.unwrap();
        let tf_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM todo_files WHERE todo_id = 't1'").fetch_one(&pool).await.unwrap();
        assert_eq!(tf_cnt.0, 1);

        // Canvas node & edge
        sqlx::query("INSERT INTO canvas_nodes (id, project_id, kind, x, y, data_json, updated_at) VALUES ('cn1', 'proj-1', 'note', 10.0, 20.0, '{\"title\":\"卡片A\"}', ?)")
            .bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO canvas_nodes (id, project_id, kind, x, y, data_json, updated_at) VALUES ('cn2', 'proj-1', 'note', 200.0, 20.0, '{\"title\":\"卡片B\"}', ?)")
            .bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO canvas_edges (id, project_id, source_id, target_id, label) VALUES ('ce1', 'proj-1', 'cn1', 'cn2', '关联')")
            .execute(&pool).await.unwrap();
        let edge_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM canvas_edges WHERE project_id = 'proj-1'").fetch_one(&pool).await.unwrap();
        assert_eq!(edge_cnt.0, 1);

        // File move
        let incoming_file = root.join("move_doc.txt");
        fs::write(&incoming_file, "move content").unwrap();
        let dest_dir = root.join("moved_dest");
        fs::create_dir_all(&dest_dir).unwrap();
        let moved = fs_ops::move_entries(&[incoming_file.to_string_lossy().to_string()], &dest_dir).unwrap();
        assert_eq!(moved.len(), 1);
        let dest_file = dest_dir.join("move_doc.txt");
        assert!(dest_file.is_file());
        // Moving into the same parent directory must be a no-op
        let same_dir_moved =
            fs_ops::move_entries(&[dest_file.to_string_lossy().to_string()], &dest_dir).unwrap();
        assert!(same_dir_moved.is_empty());
        assert!(dest_file.is_file());
        assert!(!dest_dir.join("move_doc (2).txt").exists());

        // folder_stats accurately reports hidden flag for dotfiles
        let stats_dir = root.join("stats_dir");
        fs::create_dir_all(&stats_dir).unwrap();
        fs::write(stats_dir.join("visible.txt"), b"abc").unwrap();
        fs::write(stats_dir.join(".env"), b"SECRET=1").unwrap();
        let stats = fs_ops::folder_stats(&stats_dir).unwrap();
        let vis_entry = stats.recent_files.iter().find(|e| e.name == "visible.txt").unwrap();
        let env_entry = stats.recent_files.iter().find(|e| e.name == ".env").unwrap();
        assert!(!vis_entry.is_hidden);
        assert!(env_entry.is_hidden);

        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn migration_recovers_from_crlf_checksum_mismatch() {
        let root = std::env::temp_dir().join(format!("deskflow-mig-{}", uuid::Uuid::new_v4()));
        let cfg = root.join("cfg");
        let data = root.join("data");
        let state = DbState::init(cfg.clone(), data.clone()).await.unwrap();
        let pool = state.pool().await;
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO projects (id, type_id, name, created_at, updated_at) VALUES ('p-keep', 'type-general', '保留项目', ?, ?)")
            .bind(&now)
            .bind(&now)
            .execute(&pool)
            .await
            .unwrap();
        // Simulate CRLF vs LF checksum mismatch recorded by a CI-built binary
        sqlx::query("UPDATE _sqlx_migrations SET checksum = ? WHERE version = 1")
            .bind(vec![0xAAu8; 48])
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;
        drop(state);

        // Re-initializing must auto-reconcile checksum and keep existing data intact
        let reopened = DbState::init(cfg, data).await.unwrap();
        let reopened_pool = reopened.pool().await;
        let name: (String,) = sqlx::query_as("SELECT name FROM projects WHERE id = 'p-keep'")
            .fetch_one(&reopened_pool)
            .await
            .unwrap();
        assert_eq!(name.0, "保留项目");
        reopened_pool.close().await;
        let _ = fs::remove_dir_all(&root);
    }

    #[tokio::test]
    async fn archive_index_and_crud_work() {
        let root = temp_dir("archives");
        let cfg = root.join("cfg");
        let data = root.join("data");
        let state = DbState::init(cfg, data.clone()).await.unwrap();
        let pool = state.pool().await;

        let src_dir = root.join("src_proj").join("定稿素材");
        fs::create_dir_all(src_dir.join("sub")).unwrap();
        fs::write(src_dir.join("readme.md"), b"hello archive").unwrap();
        fs::write(src_dir.join("sub").join("data.txt"), b"123456").unwrap();

        let rec = commands::archives::create_archive_index(
            &state,
            commands::archives::CreateArchiveInput {
                project_id: "proj-1".into(),
                project_name: Some("测试项目".into()),
                title: Some("定稿索引".into()),
                note: Some("第一版归档说明".into()),
                tags_json: Some("[\"定稿\"]".into()),
                source_path: src_dir.to_string_lossy().to_string(),
            },
        )
        .await
        .unwrap();

        // Must be pure index: no disk copy folder created
        assert!(!data.join("archives").exists());
        assert_eq!(rec.source_path, rec.archive_path);
        assert_eq!(rec.title, "定稿索引");
        assert_eq!(rec.note, "第一版归档说明");
        assert_eq!(rec.file_count, 2);
        assert_eq!(rec.dir_count, 1);
        assert_eq!(rec.total_bytes, 19);

        // Soft delete + restore
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query("UPDATE project_archives SET deleted_at = ? WHERE id = ?")
            .bind(&now)
            .bind(&rec.id)
            .execute(&pool)
            .await
            .unwrap();
        let active_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM project_archives WHERE deleted_at IS NULL")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(active_cnt.0, 0);

        sqlx::query("UPDATE project_archives SET deleted_at = NULL WHERE id = ?")
            .bind(&rec.id)
            .execute(&pool)
            .await
            .unwrap();
        let restored_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM project_archives WHERE deleted_at IS NULL")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(restored_cnt.0, 1);

        // Hard delete removes only DB record; original files remain intact
        commands::archives::hard_delete_archive_index(&state, &rec.id)
            .await
            .unwrap();
        let remaining_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM project_archives WHERE id = ?")
            .bind(&rec.id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(remaining_cnt.0, 0);
        assert!(src_dir.join("readme.md").is_file());
        assert!(src_dir.join("sub").join("data.txt").is_file());

        pool.close().await;
        let _ = fs::remove_dir_all(&root);
    }
}
