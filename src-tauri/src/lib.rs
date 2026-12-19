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

use commands::desk::DeskLaunchState;
use commands::settings::DesktopState;
use db::DbState;
use fs_ops::SearchCancelState;
use watcher::{DeskWatcherState, WatcherState};

fn collect_desk_launch_args() -> Vec<String> {
    let mut out = Vec::new();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--desk" && i + 1 < args.len() {
            out.push(args[i + 1].clone());
            i += 2;
            continue;
        }
        i += 1;
    }
    out
}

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

            let launch_state = DeskLaunchState::default();
            let launch_paths = collect_desk_launch_args();
            if !launch_paths.is_empty() {
                if let Ok(mut g) = launch_state.pending_paths.lock() {
                    g.extend(launch_paths);
                }
            }

            app.manage(db_state);
            app.manage(desktop_state);
            app.manage(SearchCancelState::default());
            app.manage(WatcherState::default());
            app.manage(DeskWatcherState::default());
            app.manage(launch_state);

            let show_item = MenuItemBuilder::with_id("show", "显示 Deskflow").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出 Deskflow").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&show_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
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

            let _ = app.global_shortcut().register("CmdOrCtrl+Shift+Space");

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
            commands::settings::desktop_show,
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
            commands::projects::project_type_save,
            commands::projects::project_type_delete,
            commands::projects::stage_save,
            commands::projects::stage_delete,
            commands::projects::folder_templates_list,
            commands::projects::folder_template_save,
            commands::projects::folder_template_delete,
            commands::projects::folder_template_apply,
            commands::projects::version_groups_list,
            commands::projects::version_group_create,
            commands::projects::version_group_rename,
            commands::projects::version_group_delete,
            commands::projects::version_member_add,
            commands::projects::version_member_remove,
            commands::projects::version_member_set_final,
            commands::projects::deliveries_list,
            commands::projects::delivery_create,
            commands::projects::delivery_delete,
            commands::files::fs_list_dir,
            commands::files::fs_dir_exists,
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
            commands::notes::notes_list,
            commands::notes::note_create,
            commands::notes::note_update,
            commands::notes::note_soft_delete,
            commands::notes::note_restore,
            commands::notes::note_hard_delete,
            commands::library::library_list,
            commands::library::library_create,
            commands::library::library_update,
            commands::library::library_soft_delete,
            commands::library::library_restore,
            commands::library::library_hard_delete,
            commands::library::library_backlinks,
            commands::knowledge::kb_list,
            commands::knowledge::kb_get,
            commands::knowledge::kb_create,
            commands::knowledge::kb_update,
            commands::knowledge::kb_soft_delete,
            commands::knowledge::kb_restore,
            commands::knowledge::kb_hard_delete,
            commands::knowledge::kb_backlinks,
            commands::knowledge::kb_save_attachment,
            commands::canvas::canvas_load,
            commands::canvas::canvas_save,
            commands::desk::desk_detect_channels,
            commands::desk::desk_watch_channels,
            commands::desk::desk_scan_channel,
            commands::desk::desk_list,
            commands::desk::desk_add_items,
            commands::desk::desk_archive_item,
            commands::desk::desk_update_status,
            commands::desk::desk_delete_item,
            commands::desk::desk_clear_placed,
            commands::desk::desk_shell_status,
            commands::desk::desk_shell_set,
            commands::desk::desk_take_launch_paths,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Deskflow");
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
    fn search_and_zip_delivery_work() {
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
        let manifest = fs_ops::create_delivery_package(
            &[src_dir.to_string_lossy().to_string()],
            &zip_out,
            true,
        )
        .unwrap();
        assert_eq!(manifest.len(), 2);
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
    async fn phase2_and_phase3_tables_crud_and_backlinks_work() {
        let root = temp_dir("p23");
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

        // Quick note
        sqlx::query("INSERT INTO quick_notes (id, project_id, title, content, created_at, updated_at) VALUES ('n1', 'proj-1', '随手记', '内容测试', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();

        // Library items + replaced_by
        sqlx::query("INSERT INTO library_items (id, category, title, status, created_at, updated_at) VALUES ('lib-new', '规范', '新版标准', 'current', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO library_items (id, category, title, status, replaced_by, created_at, updated_at) VALUES ('lib-old', '规范', '旧版标准', 'replaced', 'lib-new', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();

        // Knowledge doc + backlink to library item
        sqlx::query("INSERT INTO knowledge_docs (id, project_id, title, content_json, plain_text, created_at, updated_at) VALUES ('kb1', 'proj-1', '设计说明', '{}', '引用新版标准', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO knowledge_links (id, source_doc_id, target_type, target_id) VALUES ('lk1', 'kb1', 'library', 'lib-new')")
            .execute(&pool).await.unwrap();
        let bl: Vec<(String,)> = sqlx::query_as(
            "SELECT d.title FROM knowledge_links l INNER JOIN knowledge_docs d ON d.id = l.source_doc_id WHERE l.target_type = 'library' AND l.target_id = 'lib-new' AND d.deleted_at IS NULL",
        ).fetch_all(&pool).await.unwrap();
        assert_eq!(bl, vec![("设计说明".to_string(),)]);

        // Canvas node & edge
        sqlx::query("INSERT INTO canvas_nodes (id, project_id, kind, x, y, data_json, updated_at) VALUES ('cn1', 'proj-1', 'note', 10.0, 20.0, '{\"title\":\"卡片A\"}', ?)")
            .bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO canvas_nodes (id, project_id, kind, x, y, data_json, updated_at) VALUES ('cn2', 'proj-1', 'note', 200.0, 20.0, '{\"title\":\"卡片B\"}', ?)")
            .bind(&now).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO canvas_edges (id, project_id, source_id, target_id, label) VALUES ('ce1', 'proj-1', 'cn1', 'cn2', '关联')")
            .execute(&pool).await.unwrap();
        let edge_cnt: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM canvas_edges WHERE project_id = 'proj-1'").fetch_one(&pool).await.unwrap();
        assert_eq!(edge_cnt.0, 1);

        // Desk item
        let incoming_file = root.join("inbox_doc.txt");
        fs::write(&incoming_file, "inbox content").unwrap();
        sqlx::query("INSERT INTO desk_items (id, path, name, size, source_kind, source_label, status, received_at) VALUES ('d1', ?, 'inbox_doc.txt', 13, 'download', '系统下载目录', 'new', ?)")
            .bind(incoming_file.to_string_lossy().to_string()).bind(&now).execute(&pool).await.unwrap();
        let dest_dir = root.join("archived");
        fs::create_dir_all(&dest_dir).unwrap();
        let moved = fs_ops::move_entries(&[incoming_file.to_string_lossy().to_string()], &dest_dir).unwrap();
        assert_eq!(moved.len(), 1);
        assert!(dest_dir.join("inbox_doc.txt").is_file());

        let _ = fs::remove_dir_all(&root);
    }
}
