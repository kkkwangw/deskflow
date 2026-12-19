-- Deskflow SQLite Schema v1

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_types (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'folder',
    color TEXT NOT NULL DEFAULT '#6366f1',
    fields_schema_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stages (
    id TEXT PRIMARY KEY,
    type_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#64748b',
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (type_id) REFERENCES project_types(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    parent_id TEXT,
    type_id TEXT NOT NULL,
    stage_id TEXT,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    progress INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    extra_json TEXT NOT NULL DEFAULT '{}',
    start_date TEXT,
    due_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS project_locations (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    path TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    is_primary INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS folder_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tree_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS version_groups (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS version_members (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    version_label TEXT NOT NULL DEFAULT '',
    is_final INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES version_groups(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS deliveries (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    output_path TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS delivery_files (
    id TEXT PRIMARY KEY,
    delivery_id TEXT NOT NULL,
    source_path TEXT NOT NULL,
    rel_path TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (delivery_id) REFERENCES deliveries(id) ON DELETE CASCADE
);

-- Phase 2 & 3 tables (pre-created cleanly so migrations stay forward-compatible)
CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    priority INTEGER NOT NULL DEFAULT 1,
    start_date TEXT,
    due_date TEXT,
    remind_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS todo_files (
    id TEXT PRIMARY KEY,
    todo_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    FOREIGN KEY (todo_id) REFERENCES todos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS quick_notes (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_docs (
    id TEXT PRIMARY KEY,
    project_id TEXT,
    parent_id TEXT,
    title TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'file-text',
    content_json TEXT NOT NULL DEFAULT '{}',
    plain_text TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS knowledge_links (
    id TEXT PRIMARY KEY,
    source_doc_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    FOREIGN KEY (source_doc_id) REFERENCES knowledge_docs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS library_items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL DEFAULT '通用资料',
    title TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    file_path TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'current',
    replaced_by TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS canvas_nodes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    width REAL,
    height REAL,
    data_json TEXT NOT NULL DEFAULT '{}',
    parent_group_id TEXT,
    z_index INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS canvas_edges (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    style_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS desk_items (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    is_dir INTEGER NOT NULL DEFAULT 0,
    source_kind TEXT NOT NULL DEFAULT 'folder',
    source_label TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    target_project_id TEXT,
    received_at TEXT NOT NULL,
    placed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_projects_parent ON projects(parent_id);
CREATE INDEX IF NOT EXISTS idx_projects_deleted ON projects(deleted_at);
CREATE INDEX IF NOT EXISTS idx_locations_project ON project_locations(project_id);
CREATE INDEX IF NOT EXISTS idx_todos_project ON todos(project_id);
CREATE INDEX IF NOT EXISTS idx_notes_project ON quick_notes(project_id);
CREATE INDEX IF NOT EXISTS idx_kb_project ON knowledge_docs(project_id);

-- Default project types
INSERT OR IGNORE INTO project_types (id, name, icon, color, fields_schema_json, sort_order) VALUES
('type-general', '通用项目', 'folder-kanban', '#4f46e5', '[{"key":"client","label":"客户 / 委托方","type":"text"},{"key":"owner","label":"负责人","type":"text"},{"key":"priority","label":"优先级","type":"select","options":["高","中","低"]}]', 1),
('type-dev', '软件研发', 'code-2', '#0d9488', '[{"key":"repo","label":"代码仓库","type":"text"},{"key":"stack","label":"技术栈","type":"text"},{"key":"env","label":"部署环境","type":"text"}]', 2),
('type-doc', '文档编写', 'file-text', '#d97706', '[{"key":"audience","label":"面向读者","type":"text"},{"key":"reviewer","label":"审核人","type":"text"}]', 3);

-- Default stages
INSERT OR IGNORE INTO stages (id, type_id, name, color, sort_order) VALUES
('stage-gen-1', 'type-general', '筹备中', '#64748b', 1),
('stage-gen-2', 'type-general', '进行中', '#2563eb', 2),
('stage-gen-3', 'type-general', '待验收', '#d97706', 3),
('stage-gen-4', 'type-general', '已完成', '#16a34a', 4),
('stage-dev-1', 'type-dev', '需求设计', '#64748b', 1),
('stage-dev-2', 'type-dev', '开发中', '#2563eb', 2),
('stage-dev-3', 'type-dev', '测试联调', '#d97706', 3),
('stage-dev-4', 'type-dev', '已发布', '#16a34a', 4),
('stage-doc-1', 'type-doc', '大纲拟定', '#64748b', 1),
('stage-doc-2', 'type-doc', '撰写中', '#2563eb', 2),
('stage-doc-3', 'type-doc', '校对定稿', '#16a34a', 3);

-- Default folder templates
INSERT OR IGNORE INTO folder_templates (id, name, description, tree_json, created_at, updated_at) VALUES
('tpl-general', '标准项目目录', '适合日常通用项目的收资、过程稿与成果交付结构', '["01_参考资料","02_过程文件","03_沟通记录","04_交付成果","04_交付成果/正式版"]', '2026-12-18T00:00:00Z', '2026-12-18T00:00:00Z'),
('tpl-dev', '软件项目目录', '适合本地工程文档、设计稿、安装包与归档管理', '["docs","designs","releases","assets","archive"]', '2026-12-18T00:00:00Z', '2026-12-18T00:00:00Z');
