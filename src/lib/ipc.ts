import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface PlatformInfo {
  os: "windows" | "macos" | "linux" | string;
  arch: string;
}

export interface DataLocationInfo {
  dataDir: string;
  dbPath: string;
  dbSize: number;
  backupCount: number;
  isDefault: boolean;
  defaultDataDir: string;
}

export interface BackupFileInfo {
  name: string;
  path: string;
  size: number;
  createdAt: string;
}

export interface CustomFieldDef {
  key: string;
  label: string;
  type: "text" | "select" | "number" | "date";
  options?: string[];
}

export interface ProjectTypeRecord {
  id: string;
  name: string;
  icon: string;
  color: string;
  fieldsSchemaJson: string;
  sortOrder: number;
}

export interface StageRecord {
  id: string;
  typeId: string;
  name: string;
  color: string;
  sortOrder: number;
}

export interface ProjectRecord {
  id: string;
  parentId: string | null;
  typeId: string;
  stageId: string | null;
  name: string;
  code: string;
  summary: string;
  status: string;
  progress: number;
  pinned: number;
  tagsJson: string;
  extraJson: string;
  startDate: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ProjectLocationRecord {
  id: string;
  projectId: string;
  path: string;
  label: string;
  isPrimary: number;
  createdAt: string;
}

export interface FolderTemplateRecord {
  id: string;
  name: string;
  description: string;
  treeJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectsSnapshot {
  projects: ProjectRecord[];
  locations: ProjectLocationRecord[];
  types: ProjectTypeRecord[];
  stages: StageRecord[];
  templates: FolderTemplateRecord[];
}

export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number | null;
  ext: string;
  isHidden: boolean;
}

export interface SearchHit {
  name: string;
  path: string;
  root: string;
  rel: string;
  isDir: boolean;
  size: number;
  modified: number | null;
  ext: string;
}

export interface FolderStats {
  fileCount: number;
  dirCount: number;
  totalBytes: number;
  recentFiles: FsEntry[];
}

export interface TextPreviewResult {
  content: string;
  truncated: boolean;
  totalSize: number;
}

export interface ArchiveEntry {
  path: string;
  isDir: boolean;
  size: number;
  compressedSize: number | null;
}

export interface ArchiveListResult {
  format: string;
  totalEntries: number;
  totalSize: number;
  truncated: boolean;
  note: string | null;
  entries: ArchiveEntry[];
}

export interface TodoRecord {
  id: string;
  projectId: string | null;
  title: string;
  note: string;
  done: number;
  doneAt: string | null;
  priority: number;
  startDate: string | null;
  dueDate: string | null;
  remindAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TodoFileRecord {
  id: string;
  todoId: string;
  filePath: string;
}

export interface TodoWithFiles extends TodoRecord {
  files: TodoFileRecord[];
}

export interface CreateTodoInput {
  projectId?: string | null;
  title: string;
  note?: string;
  priority?: number;
  startDate?: string | null;
  dueDate?: string | null;
  remindAt?: string | null;
  files?: string[];
}

export interface UpdateTodoInput {
  id: string;
  projectId?: string | null;
  title?: string;
  note?: string;
  done?: boolean;
  priority?: number;
  startDate?: string | null;
  dueDate?: string | null;
  remindAt?: string | null;
}

export interface ArchiveRecord {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  note: string;
  tagsJson: string;
  sourcePath: string;
  archivePath: string;
  isDir: number;
  fileCount: number;
  dirCount: number;
  totalBytes: number;
  archivedAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateArchiveInput {
  projectId: string;
  projectName?: string;
  title?: string;
  note?: string;
  tagsJson?: string;
  sourcePath: string;
}

export interface UpdateArchiveInput {
  id: string;
  title?: string;
  note?: string;
  tagsJson?: string;
}

export interface CanvasNodeRecord {
  id: string;
  projectId: string;
  kind: string;
  x: number;
  y: number;
  width: number | null;
  height: number | null;
  dataJson: string;
  parentGroupId: string | null;
  zIndex: number;
  updatedAt: string;
}

export interface CanvasEdgeRecord {
  id: string;
  projectId: string;
  sourceId: string;
  targetId: string;
  label: string;
  styleJson: string;
}

export interface CanvasSnapshot {
  nodes: CanvasNodeRecord[];
  edges: CanvasEdgeRecord[];
}

export interface SaveCanvasNodeInput {
  id: string;
  kind: string;
  x: number;
  y: number;
  width?: number | null;
  height?: number | null;
  dataJson: string;
  parentGroupId?: string | null;
  zIndex?: number;
}

export interface SaveCanvasEdgeInput {
  id: string;
  sourceId: string;
  targetId: string;
  label?: string;
  styleJson?: string;
}

export interface OpenDocInfo {
  path: string;
  lockPath: string;
  owner: string | null;
}

export interface CreateProjectInput {
  parentId?: string | null;
  typeId: string;
  stageId?: string | null;
  name: string;
  code?: string;
  summary?: string;
  status?: string;
  progress?: number;
  pinned?: boolean;
  tagsJson?: string;
  extraJson?: string;
  startDate?: string | null;
  dueDate?: string | null;
  rootPath?: string;
  rootLabel?: string;
  templateId?: string;
}

export interface UpdateProjectInput {
  id: string;
  parentId?: string | null;
  typeId?: string;
  stageId?: string | null;
  name?: string;
  code?: string;
  summary?: string;
  status?: string;
  progress?: number;
  pinned?: boolean;
  tagsJson?: string;
  extraJson?: string;
  startDate?: string | null;
  dueDate?: string | null;
}

export const ipc = {
  platformInfo: () => invoke<PlatformInfo>("platform_info"),
  settingsGetAll: () => invoke<Record<string, unknown>>("settings_get_all"),
  settingsSet: (key: string, value: unknown) => invoke<void>("settings_set", { key, value }),

  dataLocation: () => invoke<DataLocationInfo>("data_location"),
  dataBackup: (destPath?: string) => invoke<BackupFileInfo>("data_backup", { destPath }),
  dataListBackups: () => invoke<BackupFileInfo[]>("data_list_backups"),
  dataRestore: (backupPath: string) => invoke<void>("data_restore", { backupPath }),
  dataSwitchDir: (newDir: string, copyExisting: boolean) =>
    invoke<DataLocationInfo>("data_switch_dir", { newDir, copyExisting }),
  dataResetDefault: (copyExisting: boolean) =>
    invoke<DataLocationInfo>("data_reset_default", { copyExisting }),

  desktopGetAutostart: () => invoke<boolean>("desktop_get_autostart"),
  desktopSetAutostart: (enabled: boolean) => invoke<boolean>("desktop_set_autostart", { enabled }),
  desktopSetCloseToTray: (enabled: boolean) =>
    invoke<boolean>("desktop_set_close_to_tray", { enabled }),
  desktopQuit: () => invoke<void>("desktop_quit"),

  projectsSnapshot: (includeDeleted = false) =>
    invoke<ProjectsSnapshot>("projects_snapshot", { includeDeleted }),
  projectCreate: (input: CreateProjectInput) => invoke<ProjectRecord>("project_create", { input }),
  projectUpdate: (input: UpdateProjectInput) => invoke<ProjectRecord>("project_update", { input }),
  projectSoftDelete: (id: string) => invoke<void>("project_soft_delete", { id }),
  projectRestore: (id: string) => invoke<void>("project_restore", { id }),
  projectHardDelete: (id: string) => invoke<void>("project_hard_delete", { id }),

  projectLocationAdd: (projectId: string, path: string, label?: string) =>
    invoke<ProjectLocationRecord>("project_location_add", { projectId, path, label }),
  projectLocationRemove: (id: string) => invoke<void>("project_location_remove", { id }),
  projectLocationSetPrimary: (projectId: string, locationId: string) =>
    invoke<void>("project_location_set_primary", { projectId, locationId }),

  folderTemplateSave: (input: {
    id?: string;
    name: string;
    description?: string;
    treeJson: string;
  }) => invoke<FolderTemplateRecord>("folder_template_save", { input }),
  folderTemplateApply: (templateId: string, targetDir: string) =>
    invoke<string[]>("folder_template_apply", { templateId, targetDir }),

  fsListDir: (path: string, includeHidden = false) =>
    invoke<FsEntry[]>("fs_list_dir", { path, includeHidden }),
  fsCreateDir: (parent: string, name: string) =>
    invoke<FsEntry>("fs_create_dir", { parent, name }),
  fsCreateFile: (parent: string, name: string, content = "") =>
    invoke<FsEntry>("fs_create_file", { parent, name, content }),
  fsRename: (path: string, newName: string) => invoke<FsEntry>("fs_rename", { path, newName }),
  fsDuplicate: (path: string) => invoke<FsEntry>("fs_duplicate", { path }),
  fsCopy: (sources: string[], destDir: string) => invoke<string[]>("fs_copy", { sources, destDir }),
  fsMove: (sources: string[], destDir: string) => invoke<string[]>("fs_move", { sources, destDir }),
  fsTrash: (paths: string[], permanent = false) =>
    invoke<void>("fs_trash", { paths, permanent }),
  fsOpen: (path: string) => invoke<void>("fs_open", { path }),
  fsReveal: (path: string) => invoke<void>("fs_reveal", { path }),
  fsSearch: (
    roots: string[],
    query: string,
    ticket: number,
    exts?: string[],
    limit = 300
  ) => invoke<SearchHit[]>("fs_search", { roots, query, exts, limit, ticket }),
  fsCancelSearch: (nextTicket: number) => invoke<void>("fs_cancel_search", { nextTicket }),
  fsFolderStats: (dir: string) => invoke<FolderStats>("fs_folder_stats", { dir }),
  fsReadText: (path: string, maxBytes = 512 * 1024) =>
    invoke<TextPreviewResult>("fs_read_text", { path, maxBytes }),
  fsReadBytes: (path: string, maxBytes = 64 * 1024 * 1024) =>
    invoke<ArrayBuffer>("fs_read_bytes", { path, maxBytes }),
  fsWriteBytes: (path: string, dataBase64: string) =>
    invoke<FsEntry>("fs_write_bytes", { path, dataBase64 }),
  fsListArchive: (path: string) => invoke<ArchiveListResult>("fs_list_archive", { path }),
  fsOpenDocs: (dirs: string[]) => invoke<OpenDocInfo[]>("fs_open_docs", { dirs }),
  fsWatch: (roots: string[]) => invoke<string[]>("fs_watch", { roots }),
  fsUnwatch: () => invoke<void>("fs_unwatch"),

  todosList: (includeDeleted = false, projectId?: string) =>
    invoke<TodoWithFiles[]>("todos_list", { includeDeleted, projectId }),
  todoCreate: (input: CreateTodoInput) => invoke<TodoWithFiles>("todo_create", { input }),
  todoUpdate: (input: UpdateTodoInput) => invoke<TodoWithFiles>("todo_update", { input }),
  todoToggle: (id: string, done: boolean) => invoke<void>("todo_toggle", { id, done }),
  todoSoftDelete: (id: string) => invoke<void>("todo_soft_delete", { id }),
  todoRestore: (id: string) => invoke<void>("todo_restore", { id }),
  todoHardDelete: (id: string) => invoke<void>("todo_hard_delete", { id }),
  todoFileAdd: (todoId: string, filePath: string) =>
    invoke<TodoFileRecord>("todo_file_add", { todoId, filePath }),
  todoFileRemove: (id: string) => invoke<void>("todo_file_remove", { id }),

  archivesList: (includeDeleted = false, projectId?: string) =>
    invoke<ArchiveRecord[]>("archives_list", { includeDeleted, projectId }),
  archiveCreate: (input: CreateArchiveInput) =>
    invoke<ArchiveRecord>("archive_create", { input }),
  archiveUpdate: (input: UpdateArchiveInput) =>
    invoke<ArchiveRecord>("archive_update", { input }),
  archiveSoftDelete: (id: string) => invoke<void>("archive_soft_delete", { id }),
  archiveRestore: (id: string) => invoke<void>("archive_restore", { id }),
  archiveHardDelete: (id: string) =>
    invoke<void>("archive_hard_delete", { id, deleteFiles: false }),

  canvasLoad: (projectId: string) => invoke<CanvasSnapshot>("canvas_load", { projectId }),
  canvasSave: (projectId: string, nodes: SaveCanvasNodeInput[], edges: SaveCanvasEdgeInput[]) =>
    invoke<void>("canvas_save", { projectId, nodes, edges }),

  pickDirectory: async (title = "选择文件夹") => {
    const res = await open({ directory: true, multiple: false, title });
    return typeof res === "string" ? res : null;
  },
  pickSaveFile: async (title = "保存文件", defaultPath?: string, filters?: { name: string; extensions: string[] }[]) => {
    const res = await save({ title, defaultPath, filters });
    return res ?? null;
  },
  pickFiles: async (title = "选择文件", filters?: { name: string; extensions: string[] }[]) => {
    const res = await open({ directory: false, multiple: true, title, filters });
    if (Array.isArray(res)) return res;
    if (typeof res === "string") return [res];
    return [];
  },

  onFsChanged: (handler: (dirs: string[]) => void): Promise<UnlistenFn> =>
    listen<string[]>("fs-changed", (e) => handler(e.payload)),
  onQuickSearch: (handler: () => void): Promise<UnlistenFn> =>
    listen("deskflow:quick-search", () => handler()),
};
