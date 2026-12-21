import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Archive,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus,
  Folder,
  FolderInput,
  FolderPlus,
  FolderSearch,
  FolderTree,
  GitBranch,
  LayoutGrid,
  List,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Star,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type FsEntry,
  type ProjectLocationRecord,
  type SearchHit,
} from "@/lib/ipc";
import { collectFilesRecursive, collectRelativeFolderTree } from "@/lib/fsHelpers";
import {
  basename,
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  normalizePath,
} from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select } from "@/components/ui/Input";
import { LiquidTabs } from "@/components/ui/LiquidGlass";
import { FileTypeIcon } from "@/components/FileTypeIcon";
import { FileThumb } from "@/components/FileThumb";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { ArchiveDialog, type ArchiveTarget } from "@/components/ArchiveDialog";
import { MoveToFolderDialog, type MoveTargetItem } from "@/components/MoveToFolderDialog";
import { ProjectCanvas } from "@/features/canvas/ProjectCanvas";

type ViewMode = "canvas" | "grid" | "list" | "timeline";

type UndoEntry =
  | { kind: "rename"; currentPath: string; oldName: string; label: string }
  | { kind: "move"; movedPaths: string[]; originalDir: string; label: string };

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const {
    projects,
    locations,
    templates,
    addLocation,
    removeLocation,
    setPrimaryLocation,
    saveTemplate,
  } = useProjectStore();

  const {
    showHidden,
    rules,
    setShowHidden,
    openDocs,
    fsTick,
    refreshOpenDocs,
    bumpFsTick,
    isHiddenByRule,
  } = useFileStore();
  const { setPreviewTarget } = useUiStore();
  const archives = useArchiveStore((s) => s.archives);
  const todos = useTodoStore((s) => s.todos);
  const projectArchiveCount = useMemo(
    () => archives.filter((a) => a.projectId === id).length,
    [archives, id]
  );
  const projectTodoCount = useMemo(
    () => todos.filter((t) => t.projectId === id && t.done === 0).length,
    [todos, id]
  );

  const project = projects.find((p) => p.id === id);
  const projectLocs = useMemo(
    () => locations.filter((l) => l.projectId === id),
    [locations, id]
  );
  const moveRoots = useMemo(
    () => projectLocs.map((l) => ({ path: l.path, label: l.label })),
    [projectLocs]
  );
  const parentProject = project?.parentId
    ? projects.find((p) => p.id === project.parentId)
    : undefined;

  const standardTemplate =
    templates.find((t) => t.id === "tpl-general") ?? templates[0] ?? null;

  const initialViewParam = searchParams.get("view") as ViewMode | null;
  const [viewMode, setViewMode] = useState<ViewMode>(
    initialViewParam === "grid" ||
      initialViewParam === "list" ||
      initialViewParam === "timeline"
      ? initialViewParam
      : "canvas"
  );

  useEffect(() => {
    const v = searchParams.get("view");
    if (v === "grid" || v === "list" || v === "timeline" || v === "canvas") {
      setViewMode(v);
    }
  }, [searchParams]);

  const [editOpen, setEditOpen] = useState(false);
  const [subCreateOpen, setSubCreateOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<MoveTargetItem | null>(null);

  // File workbench state
  const [activeRoot, setActiveRoot] = useState<string>("");
  const [currentDir, setCurrentDir] = useState<string>("");

  const effectiveActiveRoot = useMemo(() => {
    if (activeRoot && projectLocs.some((l) => l.path === activeRoot)) return activeRoot;
    const primary = projectLocs.find((l) => l.isPrimary === 1) ?? projectLocs[0];
    return primary?.path ?? "";
  }, [activeRoot, projectLocs]);
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [treeDirs, setTreeDirs] = useState<Record<string, FsEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [fileCtxMenu, setFileCtxMenu] = useState<{
    x: number;
    y: number;
    entry: FsEntry;
  } | null>(null);

  // In-project search
  const [fileQuery, setFileQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);
  const searchTicket = useRef(0);

  // File sorting for grid/list
  const [fileSortBy, setFileSortBy] = useState<"name" | "modified" | "size">("name");
  const [fileSortDesc, setFileSortDesc] = useState(false);

  // Recursive file timeline state
  const [timelineFiles, setTimelineFiles] = useState<FsEntry[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineQuery, setTimelineQuery] = useState("");

  // File prompt dialog
  const [promptModal, setPromptModal] = useState<{
    kind: "mkdir" | "mkfile" | "rename";
    targetPath?: string;
    title: string;
  } | null>(null);
  const [promptVal, setPromptVal] = useState("");

  // Sync activeRoot & reset per-project transient state when project changes
  const dirTicketRef = useRef(0);
  const timelineTicketRef = useRef(0);

  useEffect(() => {
    dirTicketRef.current++;
    searchTicket.current++;
    timelineTicketRef.current++;
    ipc.fsCancelSearch(searchTicket.current).catch(() => {});
    setFileQuery("");
    setSearchHits(null);
    setTimelineQuery("");
    setUndoStack([]);
    setTreeDirs({});
    setExpandedDirs(new Set());
    setEntries([]);
    setDirError(null);
    setDirLoading(false);
    setTimelineFiles([]);
    setTimelineLoading(false);
    setPromptModal(null);
    setArchiveTarget(null);
    setMoveTarget(null);
    setFileCtxMenu(null);
    const primary = projectLocs.find((l) => l.isPrimary === 1) ?? projectLocs[0];
    setActiveRoot(primary?.path ?? "");
    setCurrentDir(primary?.path ?? "");
    setExpandedDirs(primary?.path ? new Set([primary.path]) : new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!effectiveActiveRoot) {
      setActiveRoot("");
      setCurrentDir("");
      setEntries([]);
      return;
    }
    if (activeRoot !== effectiveActiveRoot) {
      setActiveRoot(effectiveActiveRoot);
      setCurrentDir(effectiveActiveRoot);
      setExpandedDirs(new Set([effectiveActiveRoot]));
    }
  }, [effectiveActiveRoot, activeRoot]);

  // Watch project root folders via notify (keyed on serialized paths to avoid needless restarts)
  const watchedRootsKey = useMemo(
    () => projectLocs.map((l) => l.path).join("\n"),
    [projectLocs]
  );
  useEffect(() => {
    const roots = watchedRootsKey ? watchedRootsKey.split("\n") : [];
    ipc.fsWatch(roots).catch(() => {});
    return () => {
      ipc.fsUnwatch().catch(() => {});
    };
  }, [watchedRootsKey]);

  const loadDirectory = useCallback(
    async (dir: string) => {
      if (!dir) return;
      const myTicket = ++dirTicketRef.current;
      setDirLoading(true);
      setDirError(null);
      try {
        const list = await ipc.fsListDir(dir, true);
        if (dirTicketRef.current !== myTicket) return;
        setEntries(list);
        setTreeDirs((prev) => ({ ...prev, [dir]: list.filter((e) => e.isDir) }));
        refreshOpenDocs([dir]);
      } catch (e) {
        if (dirTicketRef.current !== myTicket) return;
        setDirError(String(e));
        setEntries([]);
      } finally {
        if (dirTicketRef.current === myTicket) setDirLoading(false);
      }
    },
    [refreshOpenDocs]
  );

  useEffect(() => {
    if (!currentDir || !effectiveActiveRoot || (viewMode !== "grid" && viewMode !== "list")) return;
    const curNorm = normalizePath(currentDir);
    const rootNorm = normalizePath(effectiveActiveRoot);
    if (curNorm !== rootNorm && !curNorm.startsWith(`${rootNorm}/`)) return;
    loadDirectory(currentDir);
  }, [currentDir, effectiveActiveRoot, viewMode, fsTick, loadDirectory]);

  const loadTimelineFiles = useCallback(async () => {
    if (!effectiveActiveRoot) {
      setTimelineFiles([]);
      return;
    }
    const myTicket = ++timelineTicketRef.current;
    setTimelineLoading(true);
    try {
      const files = await collectFilesRecursive(effectiveActiveRoot, isHiddenByRule, 4, 300);
      if (timelineTicketRef.current !== myTicket) return;
      files.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
      setTimelineFiles(files);
    } finally {
      if (timelineTicketRef.current === myTicket) setTimelineLoading(false);
    }
  }, [effectiveActiveRoot, isHiddenByRule]);

  useEffect(() => {
    if (viewMode === "timeline" && effectiveActiveRoot) {
      loadTimelineFiles();
    }
  }, [viewMode, effectiveActiveRoot, fsTick, showHidden, rules, loadTimelineFiles]);

  const handleUndo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    try {
      if (last.kind === "rename") {
        await ipc.fsRename(last.currentPath, last.oldName);
        toast.success(`已撤销重命名：恢复为「${last.oldName}」`);
      } else {
        await ipc.fsMove(last.movedPaths, last.originalDir);
        toast.success(`已撤销移动：移回「${basename(last.originalDir)}」`);
      }
      setUndoStack((s) => s.slice(0, -1));
      bumpFsTick();
    } catch (e) {
      toast.error(`撤销失败: ${String(e)}`);
    }
  }, [undoStack, bumpFsTick]);

  // Ctrl/Cmd+Z undo shortcut in list/grid/timeline views
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((viewMode !== "grid" && viewMode !== "list" && viewMode !== "timeline") || undoStack.length === 0) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewMode, undoStack.length, handleUndo]);

  // OS drag-drop in list/grid views (strictly excluded from canvas)
  useEffect(() => {
    if (viewMode !== "grid" && viewMode !== "list") return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (disposed || !currentDir) return;
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setDragOver(true);
        } else if (event.payload.type === "leave") {
          setDragOver(false);
        } else if (event.payload.type === "drop") {
          setDragOver(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            try {
              const copied = await ipc.fsCopy(paths, currentDir);
              toast.success(`已将 ${copied.length} 个项目复制到当前文件夹`);
              bumpFsTick();
            } catch (err) {
              toast.error(`拖入复制失败: ${String(err)}`);
            }
          }
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [viewMode, currentDir, bumpFsTick]);

  // Debounced in-project search
  useEffect(() => {
    const q = fileQuery.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    const roots = projectLocs.map((l) => l.path);
    if (!roots.length) return;
    const myTicket = ++searchTicket.current;
    const timer = setTimeout(() => {
      ipc
        .fsSearch(roots, q, myTicket, undefined, 200)
        .then((res) => {
          if (searchTicket.current === myTicket) setSearchHits(res);
        })
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
      ipc.fsCancelSearch(myTicket + 1).catch(() => {});
    };
  }, [fileQuery, projectLocs]);

  const visibleEntries = useMemo(() => {
    void showHidden;
    void rules;
    const list = entries.filter((e) => !isHiddenByRule(e.name, e.ext, e.isHidden));
    return [...list].sort((a, b) => {
      if (fileSortBy === "modified") {
        const diff = (a.modified ?? 0) - (b.modified ?? 0);
        return fileSortDesc ? -diff : diff;
      }
      if (fileSortBy === "size") {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        const diff = (a.size ?? 0) - (b.size ?? 0);
        return fileSortDesc ? -diff : diff;
      }
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      const cmp = a.name.localeCompare(b.name, "zh-Hans-CN");
      return fileSortDesc ? -cmp : cmp;
    });
  }, [entries, showHidden, rules, isHiddenByRule, fileSortBy, fileSortDesc]);

  const timelineGroups = useMemo(() => {
    const q = timelineQuery.trim().toLowerCase();
    const list = q
      ? timelineFiles.filter((f) => f.path.toLowerCase().includes(q))
      : timelineFiles;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 86_400_000;
    const order: string[] = [];
    const map = new Map<string, FsEntry[]>();
    for (const f of list) {
      const ts = f.modified ?? 0;
      let label: string;
      if (!ts) label = "未知时间";
      else if (ts >= startOfToday) label = "今天";
      else if (ts >= startOfToday - dayMs) label = "昨天";
      else if (ts >= startOfToday - 6 * dayMs) label = "近 7 天";
      else if (ts >= startOfToday - 29 * dayMs) label = "近 30 天";
      else {
        const d = new Date(ts);
        label = `${d.getFullYear()}年${String(d.getMonth() + 1).padStart(2, "0")}月`;
      }
      if (!map.has(label)) {
        map.set(label, []);
        order.push(label);
      }
      map.get(label)!.push(f);
    }
    return order.map((label) => ({ label, files: map.get(label)! }));
  }, [timelineFiles, timelineQuery]);

  const folderBreadcrumbs = useMemo(() => {
    if (!effectiveActiveRoot || !currentDir) return [];
    const rootNorm = normalizePath(effectiveActiveRoot);
    const curNorm = normalizePath(currentDir);
    if (curNorm !== rootNorm && !curNorm.startsWith(`${rootNorm}/`)) {
      return [{ label: basename(currentDir), path: currentDir }];
    }
    const rel = currentDir.slice(effectiveActiveRoot.length).replace(/^[\\/]+/, "");
    const parts = rel ? rel.split(/[\\/]/) : [];
    const sep = effectiveActiveRoot.includes("\\") ? "\\" : "/";
    const list = [{ label: basename(effectiveActiveRoot) || effectiveActiveRoot, path: effectiveActiveRoot }];
    let acc = effectiveActiveRoot.replace(/[\\/]+$/, "");
    for (const part of parts) {
      acc += `${sep}${part}`;
      list.push({ label: part, path: acc });
    }
    return list;
  }, [effectiveActiveRoot, currentDir]);

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-sm text-[var(--text-muted)]">未找到该项目，可能已被删除。</p>
        <Button onClick={() => navigate("/projects")}>返回项目列表</Button>
      </div>
    );
  }

  const handleBindLocation = async () => {
    const dir = await ipc.pickDirectory("绑定本地文件夹到项目");
    if (!dir) return;
    try {
      const loc = await addLocation(project.id, dir);
      setActiveRoot(loc.path);
      setCurrentDir(loc.path);
      setExpandedDirs((prev) => new Set([...prev, loc.path]));
      toast.success(`已绑定目录「${loc.label}」`);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleRemoveLocation = async (loc: ProjectLocationRecord) => {
    if (!window.confirm(`确认解除目录「${loc.label}」的绑定吗？（不会删除本地文件）`)) return;
    await removeLocation(loc.id);
    toast.success("已解除绑定");
  };

  // One-click apply standard template (NO secondary selection dialog!)
  const handleApplyStandardTemplate = async () => {
    const targetDir =
      viewMode === "canvas" || viewMode === "timeline"
        ? effectiveActiveRoot
        : currentDir || effectiveActiveRoot;
    if (!targetDir) {
      toast.info("请先绑定一个本地项目文件夹");
      await handleBindLocation();
      return;
    }
    if (!standardTemplate) {
      toast.error("未找到标准目录模板，请前往设置页保存");
      return;
    }
    try {
      const created = await ipc.folderTemplateApply(standardTemplate.id, targetDir);
      toast.success(
        created.length > 0
          ? `已直接套用标准模板，创建了 ${created.length} 个目录`
          : "标准目录已全部存在"
      );
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleSaveAsStandardTemplate = async () => {
    if (!currentDir) return;
    try {
      const paths = await collectRelativeFolderTree(currentDir);
      if (paths.length === 0) {
        toast.info("当前目录下没有子文件夹可保存");
        return;
      }
      if (!window.confirm(`确认用当前目录的 ${paths.length} 个子目录覆盖「标准项目目录模板」吗？`)) {
        return;
      }
      await saveTemplate({
        id: standardTemplate?.id ?? "tpl-general",
        name: "标准项目目录",
        description: "项目内一键套用的标准目录结构",
        treeJson: JSON.stringify(paths),
      });
      toast.success(`已更新标准模板（共 ${paths.length} 个目录）`);
    } catch (e) {
      toast.error(`保存模板失败: ${String(e)}`);
    }
  };

  const toggleTreeExpand = async (dirPath: string) => {
    const next = new Set(expandedDirs);
    if (next.has(dirPath)) {
      next.delete(dirPath);
      setExpandedDirs(next);
    } else {
      next.add(dirPath);
      setExpandedDirs(next);
      if (!treeDirs[dirPath]) {
        try {
          const list = await ipc.fsListDir(dirPath, true);
          setTreeDirs((prev) => ({ ...prev, [dirPath]: list.filter((e) => e.isDir) }));
        } catch {
          // ignore
        }
      }
    }
  };

  const openPrompt = (kind: "mkdir" | "mkfile" | "rename", title: string, initialValue = "", targetPath?: string) => {
    setPromptVal(initialValue);
    setPromptModal({ kind, title, targetPath });
  };

  const submitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptModal || !promptVal.trim()) return;
    try {
      if (promptModal.kind === "mkdir" && currentDir) {
        await ipc.fsCreateDir(currentDir, promptVal.trim());
        toast.success("已新建文件夹");
      } else if (promptModal.kind === "mkfile" && currentDir) {
        await ipc.fsCreateFile(currentDir, promptVal.trim(), "");
        toast.success("已新建文件");
      } else if (promptModal.kind === "rename" && promptModal.targetPath) {
        const oldName = basename(promptModal.targetPath);
        const renamed = await ipc.fsRename(promptModal.targetPath, promptVal.trim());
        setUndoStack((s) => [
          ...s.slice(-19),
          {
            kind: "rename",
            currentPath: renamed.path,
            oldName,
            label: `重命名「${oldName}」→「${renamed.name}」`,
          },
        ]);
        toast.success("已重命名（Ctrl+Z 可撤销）");
      }
      setPromptModal(null);
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleDuplicate = async (entry: FsEntry) => {
    try {
      await ipc.fsDuplicate(entry.path);
      toast.success("已创建副本");
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleMove = (entry: FsEntry) => {
    setMoveTarget({ name: entry.name, path: entry.path, isDir: entry.isDir });
  };

  const handleTrashEntry = async (entry: FsEntry) => {
    if (!window.confirm(`确认将「${entry.name}」移入系统回收站吗？`)) return;
    try {
      await ipc.fsTrash([entry.path], false);
      toast.success("已移入系统回收站");
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const buildFileMenuItems = (entry: FsEntry): ContextMenuItem[] => [
    {
      label: entry.isDir ? "进入文件夹" : "预览",
      icon: <Eye className="size-3.5" />,
      onClick: () =>
        entry.isDir ? setCurrentDir(entry.path) : setPreviewTarget(entry, project.id),
    },
    {
      label: "用系统默认程序打开",
      icon: <ExternalLink className="size-3.5" />,
      onClick: () => ipc.fsOpen(entry.path).catch((e) => toast.error(String(e))),
    },
    {
      label: "在文件管理器中定位",
      icon: <FolderSearch className="size-3.5" />,
      onClick: () => ipc.fsReveal(entry.path).catch((e) => toast.error(String(e))),
    },
    {
      label: entry.isDir ? "归档此目录…" : "归档此文件…",
      icon: <Archive className="size-3.5 text-[var(--accent)]" />,
      onClick: () =>
        setArchiveTarget({
          projectId: project.id,
          projectName: project.name,
          sourcePath: entry.path,
          sourceName: entry.name,
          isDir: entry.isDir,
        }),
    },
    {
      label: "重命名",
      icon: <Edit3 className="size-3.5" />,
      dividerBefore: true,
      onClick: () => openPrompt("rename", "重命名", entry.name, entry.path),
    },
    {
      label: "创建副本",
      icon: <Copy className="size-3.5" />,
      onClick: () => handleDuplicate(entry),
    },
    {
      label: "移动到…",
      icon: <FolderInput className="size-3.5" />,
      onClick: () => handleMove(entry),
    },
    {
      label: "复制完整路径",
      icon: <Copy className="size-3.5" />,
      dividerBefore: true,
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(entry.path);
          toast.success("已复制路径");
        } catch (e) {
          toast.error(String(e));
        }
      },
    },
    {
      label: entry.isDir ? "删除目录（移入回收站）" : "删除文件（移入回收站）",
      icon: <Trash2 className="size-3.5" />,
      danger: true,
      dividerBefore: true,
      onClick: () => handleTrashEntry(entry),
    },
  ];

  const renderTreeNodes = (parentPath: string, depth: number) => {
    const dirs = treeDirs[parentPath] ?? [];
    return dirs.map((d) => {
      if (isHiddenByRule(d.name, d.ext, d.isHidden)) return null;
      const expanded = expandedDirs.has(d.path);
      const selected = normalizePath(currentDir) === normalizePath(d.path);
      return (
        <div key={d.path}>
          <div
            style={{ paddingLeft: 6 + depth * 14 }}
            onClick={() => setCurrentDir(d.path)}
            className={`flex h-7 items-center gap-1 rounded-lg pr-1.5 text-xs cursor-pointer transition-colors ${
              selected
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleTreeExpand(d.path);
              }}
              className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-active)] cursor-pointer"
            >
              <ChevronRight className={`size-3 transition-transform ${expanded ? "rotate-90" : ""}`} />
            </button>
            <FileTypeIcon isDir open={expanded} className="size-3.5" />
            <span className="truncate">{d.name}</span>
          </div>
          {expanded && renderTreeNodes(d.path, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Ultra-clean single-row Liquid Glass header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => navigate("/projects")}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            项目
          </button>
          {parentProject && (
            <>
              <span className="text-[var(--text-muted)]">›</span>
              <button
                type="button"
                onClick={() => navigate(`/projects/${parentProject.id}`)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {parentProject.name}
              </button>
            </>
          )}
          <span className="text-[var(--text-muted)]">›</span>
          <h1 className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
            {project.name}
          </h1>
          {projectLocs.length === 0 ? (
            <Button size="sm" variant="outline" className="ml-2 h-6 text-[11px]" onClick={handleBindLocation}>
              <FolderPlus className="size-3 text-amber-500" />
              绑定目录
            </Button>
          ) : (
            <span
              className="ml-1 hidden items-center gap-1 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] sm:inline-flex"
              title={effectiveActiveRoot}
            >
              <Folder className="size-3 text-amber-500" />
              {basename(effectiveActiveRoot)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <LiquidTabs<ViewMode>
            size="xs"
            value={viewMode}
            onChange={setViewMode}
            items={[
              {
                value: "canvas",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <GitBranch className="size-3" />
                    导图
                  </span>
                ),
              },
              {
                value: "grid",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <LayoutGrid className="size-3" />
                    缩略图
                  </span>
                ),
              },
              {
                value: "list",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <List className="size-3" />
                    列表
                  </span>
                ),
              },
              {
                value: "timeline",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3" />
                    时间
                  </span>
                ),
              },
            ]}
          />

          <Button
            size="sm"
            variant="outline"
            onClick={handleApplyStandardTemplate}
            title="一键直接创建标准项目目录结构"
          >
            <Wand2 className="size-3.5 text-[var(--accent)]" />
            套用模板
          </Button>
          <Button size="icon" variant="ghost" onClick={() => setEditOpen(true)} title="编辑项目">
            <Edit3 className="size-3.5" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => setSubCreateOpen(true)} title="新建子项目">
            <Plus className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Default View: Organic Mind-Map Canvas */}
      {viewMode === "canvas" && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ProjectCanvas
            key={project.id}
            project={project}
            projectArchiveCount={projectArchiveCount}
            projectTodoCount={projectTodoCount}
            locations={projectLocs}
            activeRoot={effectiveActiveRoot}
            onSelectRoot={(root) => {
              setActiveRoot(root);
              setCurrentDir(root);
            }}
            onBindLocation={handleBindLocation}
            onApplyStandardTemplate={handleApplyStandardTemplate}
            onOpenFolderInList={(dir) => {
              setCurrentDir(dir);
              setViewMode("list");
            }}
            onEditProject={() => setEditOpen(true)}
            onOpenArchives={() => navigate(`/archives?project=${encodeURIComponent(project.id)}`)}
            onOpenTodos={() => navigate(`/todos?project=${project.id}`)}
          />
        </div>
      )}

      {/* Project File Timeline View */}
      {viewMode === "timeline" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]/20 px-5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Clock className="size-3.5 text-[var(--accent)]" />
              <span>
                按文件修改时间倒序排列
                {effectiveActiveRoot ? ` · 共扫描 ${timelineFiles.length} 个文件` : ""}
              </span>
            </div>
            {effectiveActiveRoot && (
              <div className="flex flex-wrap items-center gap-2">
                {projectLocs.length > 1 && (
                  <Select
                    value={effectiveActiveRoot}
                    onChange={(e) => {
                      setActiveRoot(e.target.value);
                      setCurrentDir(e.target.value);
                    }}
                    className="h-7 rounded-full bg-white/65 text-xs dark:bg-white/5"
                  >
                    {projectLocs.map((l) => (
                      <option key={l.id} value={l.path}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                )}
                <div className="relative w-48">
                  <Search className="pointer-events-none absolute top-1.5 left-2.5 size-3.5 text-[var(--text-muted)]" />
                  <Input
                    value={timelineQuery}
                    onChange={(e) => setTimelineQuery(e.target.value)}
                    placeholder="筛选文件名或路径…"
                    className="h-7 rounded-full bg-white/65 pl-8 text-xs dark:bg-white/5"
                  />
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  title={showHidden ? "隐藏系统/点文件" : "显示隐藏文件"}
                  onClick={() => setShowHidden(!showHidden)}
                >
                  {showHidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="重新扫描"
                  onClick={loadTimelineFiles}
                >
                  <RefreshCw className={`size-3.5 ${timelineLoading ? "animate-spin" : ""}`} />
                </Button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {!effectiveActiveRoot ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
                <span className="lg-card flex size-14 items-center justify-center rounded-2xl">
                  <FolderPlus className="size-7 text-amber-500" />
                </span>
                <p className="text-sm font-medium">尚未绑定本地文件夹</p>
                <Button variant="primary" onClick={handleBindLocation}>
                  <FolderPlus className="size-4" />
                  选择并绑定文件夹
                </Button>
              </div>
            ) : timelineGroups.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Clock className="size-9 opacity-35" />
                <span>{timelineLoading ? "正在扫描项目文件…" : "暂无符合条件的文件记录"}</span>
              </div>
            ) : (
              <div className="mx-auto flex max-w-4xl flex-col gap-5">
                {timelineGroups.map((group) => (
                  <section key={group.label}>
                    <div className="mb-2 flex items-center gap-2">
                      <span className="size-2.5 rounded-full bg-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft)]" />
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        {group.label}
                      </h3>
                      <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                        {group.files.length} 个文件
                      </span>
                    </div>
                    <div className="ml-1 flex flex-col gap-1.5 border-l border-[var(--border-strong)]/60 pl-5">
                      {group.files.map((f) => {
                        const rootNorm = normalizePath(effectiveActiveRoot);
                        const fNorm = normalizePath(f.path);
                        const rel =
                          fNorm === rootNorm || fNorm.startsWith(`${rootNorm}/`)
                            ? f.path.slice(effectiveActiveRoot.length).replace(/^[\\/]+/, "")
                            : f.name;
                        return (
                          <div
                            key={f.path}
                            onClick={() => setPreviewTarget(f, project.id)}
                            onDoubleClick={() =>
                              ipc.fsOpen(f.path).catch((e) => toast.error(String(e)))
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setFileCtxMenu({ x: e.clientX, y: e.clientY, entry: f });
                            }}
                            className="lg-card flex items-center gap-3 rounded-2xl px-3.5 py-2.5 transition-transform hover:-translate-y-[0.5px] cursor-pointer"
                          >
                            <FileThumb
                              path={f.path}
                              ext={f.ext}
                              isDir={false}
                              className="size-8 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-muted)]/60"
                              iconClassName="size-4.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                                {f.name}
                              </div>
                              <div className="truncate text-[11px] text-[var(--text-muted)]">
                                {rel}
                              </div>
                            </div>
                            <span className="hidden shrink-0 text-[11px] tabular-nums text-[var(--text-muted)] sm:inline">
                              {formatBytes(f.size)}
                            </span>
                            <span
                              className="w-24 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-secondary)]"
                              title={formatDateTime(f.modified)}
                            >
                              {formatRelativeTime(f.modified)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Grid / List File Views */}
      {(viewMode === "grid" || viewMode === "list") && (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* Location switcher bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]/20 px-4 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {projectLocs.map((loc) => {
                const active = loc.path === effectiveActiveRoot;
                return (
                  <div
                    key={loc.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-white/55 text-[var(--text-secondary)] dark:bg-white/5"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRoot(loc.path);
                        setCurrentDir(loc.path);
                        setExpandedDirs(new Set([loc.path]));
                        setFileQuery("");
                      }}
                      title={loc.path}
                      className="inline-flex items-center gap-1.5 font-medium cursor-pointer"
                    >
                      <Folder className="size-3 text-amber-500" />
                      <span>{loc.label}</span>
                    </button>
                    {loc.isPrimary !== 1 && (
                      <button
                        type="button"
                        title="设为主目录"
                        onClick={() => setPrimaryLocation(project.id, loc.id)}
                        className="ml-0.5 text-[var(--text-muted)] hover:text-amber-500 cursor-pointer"
                      >
                        <Star className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="解绑该目录"
                      onClick={() => handleRemoveLocation(loc)}
                      className="ml-0.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                );
              })}

              <Button size="sm" variant="outline" onClick={handleBindLocation}>
                <FolderPlus className="size-3.5" />
                绑定目录
              </Button>
            </div>

            {projectLocs.length > 0 && (
              <div className="flex items-center gap-1.5">
                <div className="relative w-44">
                  <Search className="pointer-events-none absolute top-1.5 left-2.5 size-3.5 text-[var(--text-muted)]" />
                  <Input
                    value={fileQuery}
                    onChange={(e) => setFileQuery(e.target.value)}
                    placeholder="检索项目文件…"
                    className="h-7 rounded-full bg-white/65 pl-8 text-xs dark:bg-white/5"
                  />
                </div>
                <Select
                  value={fileSortBy}
                  onChange={(e) => {
                    const next = e.target.value as "name" | "modified" | "size";
                    setFileSortBy(next);
                    setFileSortDesc(next === "modified" || next === "size");
                  }}
                  className="h-7 rounded-full bg-white/65 text-xs dark:bg-white/5"
                  title="文件排序方式"
                >
                  <option value="name">按名称</option>
                  <option value="modified">按时间</option>
                  <option value="size">按大小</option>
                </Select>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setFileSortDesc((v) => !v)}
                  title={fileSortDesc ? "当前降序，点击切换升序" : "当前升序，点击切换降序"}
                >
                  {fileSortDesc ? "降序" : "升序"}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title={showHidden ? "隐藏系统/点文件" : "显示隐藏文件"}
                  onClick={() => setShowHidden(!showHidden)}
                >
                  {showHidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="刷新目录"
                  onClick={() => currentDir && loadDirectory(currentDir)}
                >
                  <RefreshCw className={`size-3.5 ${dirLoading ? "animate-spin" : ""}`} />
                </Button>
              </div>
            )}
          </div>

          {projectLocs.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <span className="lg-card flex size-14 items-center justify-center rounded-2xl">
                <FolderPlus className="size-7 text-amber-500" />
              </span>
              <p className="text-sm font-medium">尚未绑定本地文件夹</p>
              <Button variant="primary" onClick={handleBindLocation}>
                <FolderPlus className="size-4" />
                选择并绑定文件夹
              </Button>
            </div>
          ) : (
            <div className="flex flex-1 overflow-hidden">
              {/* Left Folder Tree */}
              {!treeCollapsed && !searchHits && (
                <div className="w-56 shrink-0 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-muted)]/15 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between px-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                    <span>目录结构</span>
                    <button
                      type="button"
                      onClick={() => setTreeCollapsed(true)}
                      className="hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      收起
                    </button>
                  </div>
                  <div
                    onClick={() => setCurrentDir(effectiveActiveRoot)}
                    className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs cursor-pointer ${
                      normalizePath(currentDir) === normalizePath(effectiveActiveRoot)
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <FileTypeIcon isDir open className="size-3.5" />
                    <span className="truncate">{basename(effectiveActiveRoot) || effectiveActiveRoot}</span>
                  </div>
                  {renderTreeNodes(effectiveActiveRoot, 1)}
                </div>
              )}

              {/* Main File Area */}
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2">
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {treeCollapsed && (
                      <Button size="sm" variant="ghost" onClick={() => setTreeCollapsed(false)}>
                        <FolderTree className="size-3.5" />
                      </Button>
                    )}
                    {searchHits ? (
                      <span className="font-medium text-[var(--text-secondary)]">
                        搜索「{fileQuery}」匹配 {searchHits.length} 项
                      </span>
                    ) : (
                      folderBreadcrumbs.map((seg, idx) => (
                        <span key={seg.path} className="inline-flex items-center gap-1">
                          {idx > 0 && <span className="text-[var(--text-muted)]">/</span>}
                          <button
                            type="button"
                            onClick={() => setCurrentDir(seg.path)}
                            className="rounded-md px-1.5 py-0.5 font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            {seg.label}
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {!searchHits && currentDir && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => openPrompt("mkdir", "新建文件夹")}>
                        <FolderPlus className="size-3.5" />
                        新建文件夹
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openPrompt("mkfile", "新建空白文件", "新建笔记.md")}
                      >
                        <FilePlus className="size-3.5" />
                        新建文件
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleSaveAsStandardTemplate}
                        title="用当前目录结构覆盖标准模板"
                      >
                        <Save className="size-3.5" />
                        存为标准模板
                      </Button>
                      {undoStack.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleUndo}
                          title={`撤销：${undoStack[undoStack.length - 1].label} (Ctrl+Z)`}
                        >
                          <Undo2 className="size-3.5" />
                          撤销
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        title="打开当前目录"
                        onClick={() => ipc.fsReveal(currentDir).catch(() => {})}
                      >
                        <FolderSearch className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto">
                  {dirError ? (
                    <div className="p-6 text-xs text-red-500">{dirError}</div>
                  ) : searchHits ? (
                    searchHits.length === 0 ? (
                      <div className="p-10 text-center text-xs text-[var(--text-muted)]">
                        未找到匹配的文件
                      </div>
                    ) : (
                      searchHits.map((hit) => (
                        <div
                          key={hit.path}
                          onClick={() => setPreviewTarget(hit, project.id)}
                          onDoubleClick={() =>
                            hit.isDir
                              ? (setFileQuery(""), setCurrentDir(hit.path))
                              : ipc.fsOpen(hit.path).catch(() => {})
                          }
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setFileCtxMenu({
                              x: e.clientX,
                              y: e.clientY,
                              entry: {
                                name: hit.name,
                                path: hit.path,
                                isDir: hit.isDir,
                                size: hit.size,
                                modified: hit.modified,
                                ext: hit.ext,
                                isHidden: false,
                              },
                            });
                          }}
                          className="flex h-9 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <FileTypeIcon ext={hit.ext} isDir={hit.isDir} />
                          <span className="min-w-0 flex-1 truncate text-[13px]">{hit.name}</span>
                          <span className="hidden max-w-xs truncate text-xs text-[var(--text-muted)] md:inline">
                            {hit.rel}
                          </span>
                          <span className="w-20 text-right text-xs tabular-nums text-[var(--text-muted)]">
                            {hit.isDir ? "-" : formatBytes(hit.size)}
                          </span>
                        </div>
                      ))
                    )
                  ) : visibleEntries.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-10 text-center text-xs text-[var(--text-muted)]">
                      <Folder className="size-9 opacity-35" />
                      <p>当前文件夹为空，可将文件直接从系统拖放到此处，或点击右上角「套用模板」</p>
                    </div>
                  ) : viewMode === "grid" ? (
                    <div className="grid grid-cols-2 gap-3.5 p-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {visibleEntries.map((entry) => {
                        const openInfo = openDocs[normalizePath(entry.path)];
                        return (
                          <div
                            key={entry.path}
                            onClick={() => setPreviewTarget(entry, project.id)}
                            onDoubleClick={() =>
                              entry.isDir
                                ? setCurrentDir(entry.path)
                                : ipc.fsOpen(entry.path).catch((e) => toast.error(String(e)))
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setFileCtxMenu({ x: e.clientX, y: e.clientY, entry });
                            }}
                            className="lg-card group relative flex flex-col overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
                          >
                            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-muted)]/50">
                              <FileThumb
                                path={entry.path}
                                ext={entry.ext}
                                isDir={entry.isDir}
                                className="h-full w-full"
                                iconClassName="size-10"
                              />
                              {openInfo && (
                                <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 rounded-full bg-amber-500/90 px-2 py-0.5 text-[10px] font-medium text-white">
                                  <Lock className="size-2.5" />
                                  打开中
                                </span>
                              )}
                            </div>
                            <div className="p-2.5">
                              <div className="truncate text-xs font-medium" title={entry.name}>
                                {entry.name}
                              </div>
                              <div className="mt-1 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                                <span>{entry.isDir ? "文件夹" : formatBytes(entry.size)}</span>
                                <span>{formatRelativeTime(entry.modified)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    visibleEntries.map((entry) => {
                      const openInfo = openDocs[normalizePath(entry.path)];
                      return (
                        <div
                          key={entry.path}
                          onClick={() => setPreviewTarget(entry, project.id)}
                          onDoubleClick={() =>
                            entry.isDir
                              ? setCurrentDir(entry.path)
                              : ipc.fsOpen(entry.path).catch((e) => toast.error(String(e)))
                          }
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setFileCtxMenu({ x: e.clientX, y: e.clientY, entry });
                          }}
                          className="group flex h-9.5 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <FileTypeIcon ext={entry.ext} isDir={entry.isDir} />
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                            {entry.name}
                          </span>
                          {openInfo && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] text-amber-700 dark:text-amber-300"
                              title={`本地打开中${openInfo.owner ? ` (${openInfo.owner})` : ""}`}
                            >
                              <Lock className="size-2.5" />
                              打开中
                            </span>
                          )}
                          <span className="w-20 text-right text-xs tabular-nums text-[var(--text-muted)]">
                            {entry.isDir ? "文件夹" : formatBytes(entry.size)}
                          </span>
                          <span className="hidden w-24 text-right text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                            {formatRelativeTime(entry.modified)}
                          </span>
                          <div
                            className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              size="icon"
                              variant="ghost"
                              title="用默认程序打开"
                              onClick={() => ipc.fsOpen(entry.path).catch((e) => toast.error(String(e)))}
                            >
                              <ExternalLink className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="重命名"
                              onClick={() => openPrompt("rename", "重命名", entry.name, entry.path)}
                            >
                              <Edit3 className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="创建副本"
                              onClick={() => handleDuplicate(entry)}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="移动到…"
                              onClick={() => handleMove(entry)}
                            >
                              <FolderInput className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="移入系统回收站"
                              onClick={() => handleTrashEntry(entry)}
                            >
                              <Trash2 className="size-3.5 text-[var(--danger)]" />
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {dragOver && currentDir && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--accent)]/12 backdrop-blur-[2px]">
              <div className="lg-card px-8 py-5 text-sm font-semibold text-[var(--accent)]">
                松开即可将文件复制到「{basename(currentDir)}」
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <ProjectFormDialog open={editOpen} onClose={() => setEditOpen(false)} editing={project} />

      <ProjectFormDialog
        open={subCreateOpen}
        onClose={() => setSubCreateOpen(false)}
        defaultParentId={project.id}
        onCreated={(p) => navigate(`/projects/${p.id}`)}
      />

      <Dialog
        open={!!promptModal}
        onClose={() => setPromptModal(null)}
        title={promptModal?.title ?? ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPromptModal(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={submitPrompt}>
              确认
            </Button>
          </>
        }
      >
        <form onSubmit={submitPrompt}>
          <Input
            autoFocus
            value={promptVal}
            onChange={(e) => setPromptVal(e.target.value)}
            placeholder="请输入名称…"
          />
        </form>
      </Dialog>

      <ArchiveDialog
        open={!!archiveTarget}
        target={archiveTarget}
        onClose={() => setArchiveTarget(null)}
      />

      <MoveToFolderDialog
        open={!!moveTarget}
        item={moveTarget}
        roots={moveRoots}
        onClose={() => setMoveTarget(null)}
        onMoved={(moved, originalDir) => {
          if (moved.length > 0) {
            setUndoStack((s) => [
              ...s.slice(-19),
              {
                kind: "move",
                movedPaths: moved,
                originalDir,
                label: `移动「${moveTarget?.name ?? ""}」`,
              },
            ]);
          }
          bumpFsTick();
        }}
      />

      <ContextMenu
        open={!!fileCtxMenu}
        x={fileCtxMenu?.x ?? 0}
        y={fileCtxMenu?.y ?? 0}
        items={fileCtxMenu ? buildFileMenuItems(fileCtxMenu.entry) : []}
        onClose={() => setFileCtxMenu(null)}
      />
    </div>
  );
}
