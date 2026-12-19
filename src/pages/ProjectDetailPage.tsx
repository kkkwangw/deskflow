import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CheckSquare,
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
  Layers,
  LayoutGrid,
  List,
  Lock,
  PackageCheck,
  Plus,
  RefreshCw,
  Save,
  Search,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type DeliveryWithFiles,
  type FolderStats,
  type FsEntry,
  type ProjectLocationRecord,
  type SearchHit,
  type VersionGroupWithMembers,
} from "@/lib/ipc";
import { collectRelativeFolderTree } from "@/lib/fsHelpers";
import {
  basename,
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  normalizePath,
  safeJsonParse,
} from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { FileTypeIcon } from "@/components/FileTypeIcon";
import { FileThumb } from "@/components/FileThumb";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { ProjectCanvas } from "@/features/canvas/ProjectCanvas";
import { TodoBoard } from "@/pages/TodosPage";

type DetailTab = "files" | "versions" | "deliveries" | "todos" | "timeline" | "canvas";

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
    types,
    stages,
    templates,
    updateProject,
    softDeleteProject,
    addLocation,
    removeLocation,
    setPrimaryLocation,
    saveTemplate,
  } = useProjectStore();

  const todos = useTodoStore((s) => s.todos);
  const kbDocs = useKnowledgeStore((s) => s.docs);

  const {
    showHidden,
    setShowHidden,
    openDocs,
    fsTick,
    refreshOpenDocs,
    bumpFsTick,
    isHiddenByRule,
  } = useFileStore();
  const { setPreviewTarget } = useUiStore();

  const project = projects.find((p) => p.id === id);
  const projectLocs = useMemo(
    () => locations.filter((l) => l.projectId === id),
    [locations, id]
  );
  const subprojects = useMemo(
    () => projects.filter((p) => p.parentId === id),
    [projects, id]
  );
  const parentProject = project?.parentId
    ? projects.find((p) => p.id === project.parentId)
    : undefined;

  const initialTabParam = searchParams.get("tab") as DetailTab | null;
  const validTabs: DetailTab[] = ["files", "versions", "deliveries", "todos", "timeline", "canvas"];
  const [tab, setTab] = useState<DetailTab>(
    initialTabParam && validTabs.includes(initialTabParam) ? initialTabParam : "files"
  );
  const [editOpen, setEditOpen] = useState(false);
  const [subCreateOpen, setSubCreateOpen] = useState(false);

  useEffect(() => {
    const t = searchParams.get("tab") as DetailTab | null;
    if (t && validTabs.includes(t)) setTab(t);
  }, [searchParams]);

  // File workbench state
  const [activeRoot, setActiveRoot] = useState<string>("");
  const [currentDir, setCurrentDir] = useState<string>("");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [fileViewMode, setFileViewMode] = useState<"list" | "grid">("list");
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [fileCtxMenu, setFileCtxMenu] = useState<{
    x: number;
    y: number;
    entry: FsEntry;
  } | null>(null);
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [saveTplName, setSaveTplName] = useState("");
  const [saveTplDesc, setSaveTplDesc] = useState("");
  const [saveTplPaths, setSaveTplPaths] = useState<string[]>([]);
  const [timelineStats, setTimelineStats] = useState<FolderStats | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<"all" | "file" | "delivery" | "doc" | "todo">("all");
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [treeDirs, setTreeDirs] = useState<Record<string, FsEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // In-project search
  const [fileQuery, setFileQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);
  const searchTicket = useRef(0);

  // File action dialogs
  const [promptModal, setPromptModal] = useState<{
    kind: "mkdir" | "mkfile" | "rename";
    targetPath?: string;
    initialValue: string;
    title: string;
  } | null>(null);
  const [promptVal, setPromptVal] = useState("");
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [selectedTplId, setSelectedTplId] = useState("");

  // Versions & Deliveries
  const [versionGroups, setVersionGroups] = useState<VersionGroupWithMembers[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryWithFiles[]>([]);
  const [newGroupModal, setNewGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupNote, setNewGroupNote] = useState("");

  const [addVersionModal, setAddVersionModal] = useState<{
    filePath: string;
  } | null>(null);
  const [verTargetGroupId, setVerTargetGroupId] = useState("");
  const [verLabel, setVerLabel] = useState("v1.0");

  // Delivery package state
  const [selectedForDelivery, setSelectedForDelivery] = useState<string[]>([]);
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);
  const [deliveryTitle, setDeliveryTitle] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [deliveryAsZip, setDeliveryAsZip] = useState(true);
  const [deliveryPackaging, setDeliveryPackaging] = useState(false);

  // Sync activeRoot when project or its locations change
  useEffect(() => {
    if (projectLocs.length === 0) {
      setActiveRoot("");
      setCurrentDir("");
      setEntries([]);
      return;
    }
    const stillValid = projectLocs.some((l) => l.path === activeRoot);
    if (!stillValid) {
      const primary = projectLocs.find((l) => l.isPrimary === 1) ?? projectLocs[0];
      setActiveRoot(primary.path);
      setCurrentDir(primary.path);
      setExpandedDirs(new Set([primary.path]));
    }
  }, [id, projectLocs, activeRoot]);

  // Watch project root folders via notify
  useEffect(() => {
    const roots = projectLocs.map((l) => l.path);
    ipc.fsWatch(roots).catch(() => {});
    return () => {
      ipc.fsUnwatch().catch(() => {});
    };
  }, [projectLocs]);

  const loadDirectory = useCallback(
    async (dir: string) => {
      if (!dir) return;
      setDirLoading(true);
      setDirError(null);
      try {
        const list = await ipc.fsListDir(dir, true);
        setEntries(list);
        setTreeDirs((prev) => ({ ...prev, [dir]: list.filter((e) => e.isDir) }));
        refreshOpenDocs([dir]);
      } catch (e) {
        setDirError(String(e));
        setEntries([]);
      } finally {
        setDirLoading(false);
      }
    },
    [refreshOpenDocs]
  );

  useEffect(() => {
    if (currentDir) {
      loadDirectory(currentDir);
    }
  }, [currentDir, fsTick, loadDirectory]);

  const loadVersionsAndDeliveries = useCallback(async () => {
    if (!id) return;
    try {
      const [vgs, dels] = await Promise.all([
        ipc.versionGroupsList(id),
        ipc.deliveriesList(id),
      ]);
      setVersionGroups(vgs);
      setDeliveries(dels);
    } catch {
      // ignore
    }
  }, [id]);

  useEffect(() => {
    loadVersionsAndDeliveries();
  }, [loadVersionsAndDeliveries]);

  // Load recent file edits when entering Timeline tab
  useEffect(() => {
    if (tab !== "timeline" || !activeRoot) return;
    let cancelled = false;
    ipc
      .fsFolderStats(activeRoot)
      .then((res) => !cancelled && setTimelineStats(res))
      .catch(() => !cancelled && setTimelineStats(null));
    return () => {
      cancelled = true;
    };
  }, [tab, activeRoot, fsTick]);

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

  // Ctrl/Cmd+Z undo shortcut inside File Workbench
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tab !== "files" || undoStack.length === 0) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, undoStack.length, handleUndo]);

  // Native OS file drag-and-drop into currentDir
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (tab !== "files" || !currentDir) return;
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
        unlisten = fn;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [tab, currentDir, bumpFsTick]);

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
    return () => clearTimeout(timer);
  }, [fileQuery, projectLocs]);

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--bg-surface)]">
        <p className="text-sm text-[var(--text-muted)]">未找到该项目，可能已被删除。</p>
        <Button onClick={() => navigate("/projects")}>返回项目列表</Button>
      </div>
    );
  }

  const projectType = types.find((t) => t.id === project.typeId);
  const typeStages = stages.filter((s) => s.typeId === project.typeId);
  const tags = safeJsonParse<string[]>(project.tagsJson, []);

  const visibleEntries = entries.filter(
    (e) => !isHiddenByRule(e.name, e.ext, e.isHidden)
  );

  // Version lookup map by normalized filePath
  const versionMap = new Map<string, { groupName: string; label: string; isFinal: boolean }>();
  for (const vg of versionGroups) {
    for (const m of vg.members) {
      versionMap.set(normalizePath(m.filePath), {
        groupName: vg.name,
        label: m.versionLabel,
        isFinal: m.isFinal === 1,
      });
    }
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
          const list = await ipc.fsListDir(dirPath, showHidden);
          setTreeDirs((prev) => ({ ...prev, [dirPath]: list.filter((e) => e.isDir) }));
        } catch {
          // ignore
        }
      }
    }
  };

  const openPrompt = (
    kind: "mkdir" | "mkfile" | "rename",
    title: string,
    initialValue = "",
    targetPath?: string
  ) => {
    setPromptVal(initialValue);
    setPromptModal({ kind, title, initialValue, targetPath });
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

  const handleCopyOrMove = async (entry: FsEntry, mode: "copy" | "move") => {
    const dest = await ipc.pickDirectory(
      mode === "copy" ? `复制「${entry.name}」到…` : `移动「${entry.name}」到…`
    );
    if (!dest) return;
    try {
      if (mode === "copy") {
        await ipc.fsCopy([entry.path], dest);
        toast.success("已复制到目标目录");
      } else {
        const originalDir = entry.path.replace(/[\\/][^\\/]+$/, "");
        const moved = await ipc.fsMove([entry.path], dest);
        setUndoStack((s) => [
          ...s.slice(-19),
          {
            kind: "move",
            movedPaths: moved,
            originalDir,
            label: `移动「${entry.name}」`,
          },
        ]);
        toast.success("已移动到目标目录（Ctrl+Z 可撤销）");
      }
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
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

  const handleApplyTemplate = async () => {
    if (!currentDir || !selectedTplId) return;
    try {
      const created = await ipc.folderTemplateApply(selectedTplId, currentDir);
      toast.success(`已套用模板，创建了 ${created.length} 个目录`);
      setTplModalOpen(false);
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const openSaveTemplateDialog = async () => {
    if (!currentDir) return;
    try {
      const paths = await collectRelativeFolderTree(currentDir);
      if (paths.length === 0) {
        toast.info("当前目录下没有子文件夹可保存为模板");
        return;
      }
      setSaveTplName(`${basename(currentDir)}-模板`);
      setSaveTplDesc(`提取自 ${basename(currentDir)} 的目录结构`);
      setSaveTplPaths(paths);
      setSaveTplOpen(true);
    } catch (e) {
      toast.error(`读取目录树失败: ${String(e)}`);
    }
  };

  const submitSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveTplName.trim() || saveTplPaths.length === 0) return;
    try {
      await saveTemplate({
        name: saveTplName.trim(),
        description: saveTplDesc.trim(),
        treeJson: JSON.stringify(saveTplPaths),
      });
      setSaveTplOpen(false);
      toast.success(`已保存文件夹模板「${saveTplName.trim()}」（${saveTplPaths.length} 个目录）`);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const buildFileMenuItems = (entry: FsEntry): ContextMenuItem[] => {
    const checked = selectedForDelivery.includes(entry.path);
    const items: ContextMenuItem[] = [
      {
        label: entry.isDir ? "进入文件夹" : "在右侧预览",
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
        onClick: () => handleCopyOrMove(entry, "move"),
      },
    ];
    if (!entry.isDir) {
      items.push({
        label: "加入版本组",
        icon: <GitBranch className="size-3.5" />,
        onClick: () => {
          if (versionGroups.length === 0) {
            setNewGroupModal(true);
            toast.info("请先创建一个版本组");
            return;
          }
          setVerTargetGroupId(versionGroups[0].id);
          setVerLabel(`v${versionGroups[0].members.length + 1}.0`);
          setAddVersionModal({ filePath: entry.path });
        },
      });
    }
    items.push(
      {
        label: checked ? "取消交付打包勾选" : "勾选加入交付打包",
        icon: <PackageCheck className="size-3.5" />,
        onClick: () => toggleDeliveryPick(entry.path),
      },
      {
        label: "复制完整路径",
        icon: <Copy className="size-3.5" />,
        dividerBefore: true,
        onClick: () => {
          navigator.clipboard.writeText(entry.path);
          toast.success("已复制路径");
        },
      },
      {
        label: "移入系统回收站",
        icon: <Trash2 className="size-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: () => handleTrashEntry(entry),
      }
    );
    return items;
  };

  const handleCreateVersionGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      const g = await ipc.versionGroupCreate(project.id, newGroupName.trim(), newGroupNote.trim());
      setNewGroupModal(false);
      setNewGroupName("");
      setNewGroupNote("");
      await loadVersionsAndDeliveries();
      toast.success(`已创建版本组「${g.name}」`);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleAddVersionMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addVersionModal || !verTargetGroupId) return;
    try {
      await ipc.versionMemberAdd(verTargetGroupId, addVersionModal.filePath, verLabel.trim());
      setAddVersionModal(null);
      await loadVersionsAndDeliveries();
      toast.success("已加入版本组");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleCreateDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryTitle.trim()) {
      toast.error("请填写交付名称");
      return;
    }
    if (selectedForDelivery.length === 0) {
      toast.error("请先勾选要交付的文件或文件夹");
      return;
    }
    const output = deliveryAsZip
      ? await ipc.pickSaveFile("保存交付压缩包", `${deliveryTitle.trim()}.zip`, [
          { name: "ZIP 压缩包", extensions: ["zip"] },
        ])
      : await ipc.pickDirectory("选择导出交付目录");
    if (!output) return;

    setDeliveryPackaging(true);
    try {
      await ipc.deliveryCreate({
        projectId: project.id,
        title: deliveryTitle.trim(),
        note: deliveryNote.trim(),
        sources: selectedForDelivery,
        outputPath: output,
        asZip: deliveryAsZip,
      });
      toast.success("交付打包完成");
      setDeliveryModalOpen(false);
      setDeliveryTitle("");
      setDeliveryNote("");
      setSelectedForDelivery([]);
      await loadVersionsAndDeliveries();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setDeliveryPackaging(false);
    }
  };

  const toggleDeliveryPick = (path: string) => {
    setSelectedForDelivery((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  const renderTreeNodes = (dirPath: string, depth = 0): React.ReactNode => {
    const children = (treeDirs[dirPath] ?? []).filter(
      (d) => !isHiddenByRule(d.name, "", d.isHidden)
    );
    return children.map((d) => {
      const expanded = expandedDirs.has(d.path);
      const selected = normalizePath(currentDir) === normalizePath(d.path);
      return (
        <div key={d.path}>
          <div
            onClick={() => setCurrentDir(d.path)}
            style={{ paddingLeft: 8 + depth * 14 }}
            className={`flex h-7 items-center gap-1 rounded-md pr-2 text-xs cursor-pointer ${
              selected
                ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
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
              <ChevronRight
                className={`size-3 transition-transform ${expanded ? "rotate-90" : ""}`}
              />
            </button>
            <FileTypeIcon isDir open={expanded} className="size-3.5" />
            <span className="truncate">{d.name}</span>
          </div>
          {expanded && renderTreeNodes(d.path, depth + 1)}
        </div>
      );
    });
  };

  // Breadcrumb segments inside activeRoot
  const folderBreadcrumbs = useMemo(() => {
    if (!activeRoot || !currentDir) return [];
    const rootNorm = normalizePath(activeRoot);
    const curNorm = normalizePath(currentDir);
    if (!curNorm.startsWith(rootNorm)) {
      return [{ label: basename(currentDir), path: currentDir }];
    }
    const rel = currentDir.slice(activeRoot.length).replace(/^[\\/]+/, "");
    const parts = rel ? rel.split(/[\\/]/) : [];
    const sep = activeRoot.includes("\\") ? "\\" : "/";
    const list = [{ label: basename(activeRoot) || activeRoot, path: activeRoot }];
    let acc = activeRoot.replace(/[\\/]+$/, "");
    for (const part of parts) {
      acc += `${sep}${part}`;
      list.push({ label: part, path: acc });
    }
    return list;
  }, [activeRoot, currentDir]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Top project header */}
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <button
              type="button"
              onClick={() => navigate("/projects")}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              项目列表
            </button>
            {parentProject && (
              <>
                <span>/</span>
                <button
                  type="button"
                  onClick={() => navigate(`/projects/${parentProject.id}`)}
                  className="hover:underline cursor-pointer"
                >
                  {parentProject.name}
                </button>
              </>
            )}
            <span>/</span>
            <span className="font-medium text-[var(--text-primary)]">{project.name}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/knowledge?project=${project.id}`)}
            >
              <BookOpen className="size-3.5" />
              项目文档
            </Button>
            <Button size="sm" variant="outline" onClick={() => setSubCreateOpen(true)}>
              <Plus className="size-3.5" />
              新建子项目
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
              <Edit3 className="size-3.5" />
              编辑信息
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await softDeleteProject(project.id);
                toast.success("已移入回收站");
                navigate("/projects");
              }}
              title="移入回收站"
            >
              <Trash2 className="size-3.5 text-[var(--danger)]" />
            </Button>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="size-3 rounded-full shrink-0"
                style={{ backgroundColor: projectType?.color ?? "#4f46e5" }}
              />
              <h1 className="text-lg font-semibold text-[var(--text-primary)]">{project.name}</h1>
              {project.code && (
                <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-xs font-mono text-[var(--text-secondary)]">
                  {project.code}
                </span>
              )}
              {tags.map((t) => (
                <span
                  key={t}
                  className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                >
                  #{t}
                </span>
              ))}
            </div>
            {project.summary && (
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{project.summary}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={project.stageId ?? ""}
              onChange={(e) =>
                updateProject({ id: project.id, stageId: e.target.value || null })
              }
              className="h-7 text-xs"
            >
              <option value="">无阶段</option>
              {typeStages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>

            <Select
              value={project.status}
              onChange={(e) => updateProject({ id: project.id, status: e.target.value })}
              className="h-7 text-xs"
            >
              <option value="active">进行中</option>
              <option value="paused">已搁置</option>
              <option value="done">已完成</option>
              <option value="archived">已归档</option>
            </Select>

            <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 h-7 text-xs">
              <span className="text-[var(--text-muted)]">进度</span>
              <input
                type="range"
                min={0}
                max={100}
                value={project.progress}
                onChange={(e) =>
                  updateProject({ id: project.id, progress: Number(e.target.value) })
                }
                className="w-20 accent-[var(--accent)] cursor-pointer"
              />
              <span className="w-8 text-right tabular-nums">{project.progress}%</span>
            </div>
          </div>
        </div>

        {/* Subprojects quick strip */}
        {subprojects.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-muted)]">子项目：</span>
            {subprojects.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => navigate(`/projects/${sp.id}`)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span>{sp.name}</span>
                <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                  {sp.progress}%
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div className="mt-3 flex items-center gap-1">
          {[
            { id: "files" as const, label: "文件工作台", icon: Folder },
            {
              id: "versions" as const,
              label: `版本组 (${versionGroups.length})`,
              icon: GitBranch,
            },
            {
              id: "deliveries" as const,
              label: `交付打包 (${deliveries.length})`,
              icon: PackageCheck,
            },
            { id: "todos" as const, label: "待办", icon: CheckSquare },
            { id: "timeline" as const, label: "动态时间线", icon: Clock },
            { id: "canvas" as const, label: "项目画布", icon: Layers },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                  tab === item.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                <Icon className="size-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: File Workbench */}
      {tab === "files" && (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* Location switcher bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {projectLocs.map((loc) => {
                const active = loc.path === activeRoot;
                return (
                  <div
                    key={loc.id}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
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
                      <Folder className="size-3.5 text-amber-500" />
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
                绑定本地文件夹
              </Button>
            </div>

            {projectLocs.length > 0 && (
              <div className="flex items-center gap-1.5">
                <div className="relative w-48">
                  <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
                  <Input
                    value={fileQuery}
                    onChange={(e) => setFileQuery(e.target.value)}
                    placeholder="检索项目文件…"
                    className="h-7 pl-8 text-xs"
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
              <FolderPlus className="size-11 text-[var(--text-muted)] opacity-50" />
              <div>
                <p className="text-sm font-medium">该项目尚未绑定本地文件夹</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  绑定电脑上的项目目录后，可直接在工作台浏览、预览、建目录模板、管理版本与打包交付。
                </p>
              </div>
              <Button variant="primary" onClick={handleBindLocation}>
                <FolderPlus className="size-4" />
                选择并绑定文件夹
              </Button>
            </div>
          ) : (
            <div className="flex flex-1 overflow-hidden">
              {/* Left Folder Tree */}
              {!treeCollapsed && !searchHits && (
                <div className="w-56 shrink-0 overflow-y-auto border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-2">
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
                    onClick={() => setCurrentDir(activeRoot)}
                    className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-xs cursor-pointer ${
                      normalizePath(currentDir) === normalizePath(activeRoot)
                        ? "bg-[var(--bg-active)] font-medium"
                        : "hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <FileTypeIcon isDir open className="size-3.5" />
                    <span className="truncate">{basename(activeRoot) || activeRoot}</span>
                  </div>
                  {renderTreeNodes(activeRoot, 1)}
                </div>
              )}

              {/* Main File Area */}
              <div className="flex flex-1 flex-col overflow-hidden">
                {/* Action Toolbar + Breadcrumbs */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2">
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {treeCollapsed && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setTreeCollapsed(false)}
                        title="展开目录树"
                      >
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
                            className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] cursor-pointer font-medium"
                          >
                            {seg.label}
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  {!searchHits && currentDir && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openPrompt("mkdir", "新建文件夹")}
                      >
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
                        variant="outline"
                        onClick={openSaveTemplateDialog}
                        title="将当前目录结构存为可复用模板"
                      >
                        <Save className="size-3.5" />
                        存为模板
                      </Button>
                      {templates.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedTplId(templates[0].id);
                            setTplModalOpen(true);
                          }}
                        >
                          <FolderTree className="size-3.5" />
                          套用模板
                        </Button>
                      )}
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
                      <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                        <button
                          type="button"
                          onClick={() => setFileViewMode("list")}
                          title="列表视图"
                          className={`rounded p-1 cursor-pointer ${
                            fileViewMode === "list"
                              ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          <List className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setFileViewMode("grid")}
                          title="缩略图网格视图"
                          className={`rounded p-1 cursor-pointer ${
                            fileViewMode === "grid"
                              ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          <LayoutGrid className="size-3.5" />
                        </button>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        title="打开当前目录"
                        onClick={() => ipc.fsReveal(currentDir).catch(() => {})}
                      >
                        <FolderSearch className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>

                {/* File Table */}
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
                      <Folder className="size-9 opacity-40" />
                      <p>当前文件夹为空，可将文件直接从系统拖放到此处</p>
                    </div>
                  ) : fileViewMode === "grid" ? (
                    <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {visibleEntries.map((entry) => {
                        const openInfo = openDocs[normalizePath(entry.path)];
                        const verInfo = versionMap.get(normalizePath(entry.path));
                        const checkedForDel = selectedForDelivery.includes(entry.path);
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
                            className={`group relative flex flex-col overflow-hidden rounded-xl border bg-[var(--bg-canvas)] transition-all hover:border-[var(--border-strong)] cursor-pointer ${
                              checkedForDel ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/40" : "border-[var(--border-subtle)]"
                            }`}
                          >
                            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-surface)]">
                              <FileThumb
                                path={entry.path}
                                ext={entry.ext}
                                isDir={entry.isDir}
                                className="h-full w-full"
                                iconClassName="size-10"
                              />
                              <input
                                type="checkbox"
                                checked={checkedForDel}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleDeliveryPick(entry.path)}
                                title="勾选加入交付打包"
                                className="absolute top-2 left-2 size-3.5 accent-[var(--accent)] cursor-pointer"
                              />
                              {openInfo && (
                                <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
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
                              {verInfo && (
                                <div className="mt-1 truncate rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                                  {verInfo.groupName} · {verInfo.label}
                                  {verInfo.isFinal ? " (定稿)" : ""}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    visibleEntries.map((entry) => {
                      const openInfo = openDocs[normalizePath(entry.path)];
                      const verInfo = versionMap.get(normalizePath(entry.path));
                      const checkedForDel = selectedForDelivery.includes(entry.path);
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
                          className="group flex h-9 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checkedForDel}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleDeliveryPick(entry.path)}
                            title="勾选加入交付打包"
                            className="size-3.5 accent-[var(--accent)] cursor-pointer"
                          />
                          <FileTypeIcon ext={entry.ext} isDir={entry.isDir} />
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                            {entry.name}
                          </span>

                          {openInfo && (
                            <span
                              className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] text-amber-700 dark:text-amber-300"
                              title={`本地打开中${openInfo.owner ? ` (${openInfo.owner})` : ""}`}
                            >
                              <Lock className="size-2.5" />
                              打开中
                            </span>
                          )}

                          {verInfo && (
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] ${
                                verInfo.isFinal
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {verInfo.groupName} · {verInfo.label}
                              {verInfo.isFinal ? " (定稿)" : ""}
                            </span>
                          )}

                          <span className="w-20 text-right text-xs tabular-nums text-[var(--text-muted)]">
                            {entry.isDir ? "文件夹" : formatBytes(entry.size)}
                          </span>
                          <span className="hidden w-24 text-right text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                            {formatRelativeTime(entry.modified)}
                          </span>

                          <div
                            className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button
                              size="icon"
                              variant="ghost"
                              title="用默认程序打开"
                              onClick={() =>
                                ipc.fsOpen(entry.path).catch((e) => toast.error(String(e)))
                              }
                            >
                              <ExternalLink className="size-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              title="重命名"
                              onClick={() =>
                                openPrompt("rename", "重命名", entry.name, entry.path)
                              }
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
                              onClick={() => handleCopyOrMove(entry, "move")}
                            >
                              <FolderInput className="size-3.5" />
                            </Button>
                            {!entry.isDir && (
                              <Button
                                size="icon"
                                variant="ghost"
                                title="加入版本组"
                                onClick={() => {
                                  if (versionGroups.length === 0) {
                                    setNewGroupModal(true);
                                    toast.info("请先创建一个版本组");
                                    return;
                                  }
                                  setVerTargetGroupId(versionGroups[0].id);
                                  setVerLabel(`v${versionGroups[0].members.length + 1}.0`);
                                  setAddVersionModal({ filePath: entry.path });
                                }}
                              >
                                <GitBranch className="size-3.5" />
                              </Button>
                            )}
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

                {/* Selected Delivery Bar */}
                {selectedForDelivery.length > 0 && (
                  <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-2 text-xs">
                    <span>已勾选 {selectedForDelivery.length} 个文件/文件夹用于交付打包</span>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedForDelivery([])}
                      >
                        清空勾选
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setDeliveryTitle(`${project.name}-交付`);
                          setDeliveryModalOpen(true);
                        }}
                      >
                        <PackageCheck className="size-3.5" />
                        立即打包交付…
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {dragOver && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[var(--accent)]/15 border-2 border-dashed border-[var(--accent)]">
              <div className="rounded-xl bg-[var(--bg-surface)] px-5 py-3 text-sm font-medium shadow-lg">
                松手即可复制到当前目录：{basename(currentDir)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Version Groups */}
      {tab === "versions" && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">文件版本组</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  把同一份成果的初稿、修改稿、定稿归为一组，清晰标记正式定稿。
                </p>
              </div>
              <Button size="sm" variant="primary" onClick={() => setNewGroupModal(true)}>
                <Plus className="size-3.5" />
                新建版本组
              </Button>
            </div>

            {versionGroups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-10 text-center text-xs text-[var(--text-muted)]">
                暂无版本组。可在「文件工作台」悬停任意文件点击分支图标快速加入，或先点击右上角新建版本组。
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {versionGroups.map((vg) => (
                  <div
                    key={vg.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{vg.name}</div>
                        {vg.note && (
                          <div className="text-xs text-[var(--text-muted)]">{vg.note}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const file = await ipc.pickFile("选择加入版本组的文件");
                            if (!file) return;
                            setVerTargetGroupId(vg.id);
                            setVerLabel(`v${vg.members.length + 1}.0`);
                            setAddVersionModal({ filePath: file });
                          }}
                        >
                          <Plus className="size-3.5" />
                          添加文件
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="删除版本组"
                          onClick={async () => {
                            await ipc.versionGroupDelete(vg.id);
                            loadVersionsAndDeliveries();
                          }}
                        >
                          <Trash2 className="size-3.5 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-col gap-1.5">
                      {vg.members.length === 0 ? (
                        <div className="text-xs text-[var(--text-muted)]">暂无成员文件</div>
                      ) : (
                        vg.members.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono font-medium">
                                {m.versionLabel}
                              </span>
                              <span
                                className="truncate font-medium hover:underline cursor-pointer"
                                onClick={() =>
                                  setPreviewTarget(
                                    {
                                      name: basename(m.filePath),
                                      path: m.filePath,
                                      isDir: false,
                                      size: 0,
                                      modified: null,
                                      ext: basename(m.filePath).split(".").pop() ?? "",
                                    },
                                    project.id
                                  )
                                }
                              >
                                {basename(m.filePath)}
                              </span>
                              {m.isFinal === 1 && (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="size-3" />
                                  定稿
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant={m.isFinal === 1 ? "subtle" : "outline"}
                                onClick={async () => {
                                  await ipc.versionMemberSetFinal(
                                    vg.id,
                                    m.id,
                                    m.isFinal !== 1
                                  );
                                  loadVersionsAndDeliveries();
                                }}
                              >
                                {m.isFinal === 1 ? "取消定稿" : "设为定稿"}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title="定位文件"
                                onClick={() => ipc.fsReveal(m.filePath).catch(() => {})}
                              >
                                <FolderSearch className="size-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                title="移除"
                                onClick={async () => {
                                  await ipc.versionMemberRemove(m.id);
                                  loadVersionsAndDeliveries();
                                }}
                              >
                                <Trash2 className="size-3.5 text-[var(--danger)]" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Deliveries */}
      {tab === "deliveries" && (
        <div className="flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">交付打包记录</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  在「文件工作台」勾选需要交付的文件后可一键打包为 ZIP 或导出到独立目录。
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setDeliveryTitle(`${project.name}-交付`);
                  setDeliveryModalOpen(true);
                }}
              >
                <PackageCheck className="size-3.5" />
                新建交付打包
              </Button>
            </div>

            {deliveries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-10 text-center text-xs text-[var(--text-muted)]">
                还没有交付打包记录
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {deliveries.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{d.title}</div>
                        <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                          输出：{d.outputPath} · {formatDateTime(d.sentAt)} · 共 {d.files.length}{" "}
                          个文件
                        </div>
                        {d.note && (
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">{d.note}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            ipc.fsReveal(d.outputPath).catch((e) => toast.error(String(e)))
                          }
                        >
                          <FolderSearch className="size-3.5" />
                          打开位置
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={async () => {
                            await ipc.deliveryDelete(d.id);
                            loadVersionsAndDeliveries();
                          }}
                        >
                          <Trash2 className="size-3.5 text-[var(--danger)]" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Project Canvas */}
      {tab === "canvas" && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ProjectCanvas
            projectId={project.id}
            locations={projectLocs}
            initialRoot={activeRoot}
            onBindLocation={handleBindLocation}
            onOpenFolderInWorkbench={(dir) => {
              setCurrentDir(dir);
              setTab("files");
            }}
          />
        </div>
      )}

      {/* Tab 5: Project Todos */}
      {tab === "todos" && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <TodoBoard projectId={project.id} compact />
        </div>
      )}

      {/* Tab 6: Activity Timeline */}
      {tab === "timeline" && (() => {
        const events: {
          id: string;
          kind: "file" | "delivery" | "doc" | "todo";
          title: string;
          detail: string;
          ts: number;
          onClick: () => void;
        }[] = [];

        if (timelineStats?.recentFiles) {
          for (const f of timelineStats.recentFiles) {
            events.push({
              id: `file:${f.path}`,
              kind: "file",
              title: f.name,
              detail: `${formatBytes(f.size)} · 文件改动`,
              ts: f.modified ?? 0,
              onClick: () => setPreviewTarget(f, project.id),
            });
          }
        }
        for (const d of deliveries) {
          events.push({
            id: `del:${d.id}`,
            kind: "delivery",
            title: `交付打包：${d.title}`,
            detail: `${d.files.length} 个文件 · ${d.outputPath}`,
            ts: new Date(d.sentAt).getTime() || 0,
            onClick: () => setTab("deliveries"),
          });
        }
        for (const doc of kbDocs.filter((x) => x.projectId === project.id)) {
          events.push({
            id: `doc:${doc.id}`,
            kind: "doc",
            title: `${doc.icon || "📄"} ${doc.title}`,
            detail: doc.plainText.slice(0, 60) || "知识库文档",
            ts: new Date(doc.updatedAt).getTime() || 0,
            onClick: () => navigate(`/knowledge?doc=${doc.id}`),
          });
        }
        for (const t of todos.filter((x) => x.projectId === project.id)) {
          events.push({
            id: `todo:${t.id}`,
            kind: "todo",
            title: `${t.done === 1 ? "已完成" : "待办"}：${t.title}`,
            detail: t.dueDate ? `截止 ${t.dueDate.slice(0, 10)}` : t.note || "项目待办",
            ts: new Date(t.updatedAt).getTime() || 0,
            onClick: () => setTab("todos"),
          });
        }

        const shown = events
          .filter((e) => timelineFilter === "all" || e.kind === timelineFilter)
          .sort((a, b) => b.ts - a.ts);

        const kindMeta = {
          file: { label: "文件改动", cls: "bg-blue-500/12 text-blue-600 dark:text-blue-400" },
          delivery: { label: "交付", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400" },
          doc: { label: "文档", cls: "bg-purple-500/12 text-purple-600 dark:text-purple-400" },
          todo: { label: "待办", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-400" },
        };

        return (
          <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] px-5 py-2.5">
              {(
                [
                  { id: "all", label: "全部动态" },
                  { id: "file", label: "文件改动" },
                  { id: "delivery", label: "交付" },
                  { id: "doc", label: "文档" },
                  { id: "todo", label: "待办" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTimelineFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 text-xs cursor-pointer ${
                    timelineFilter === f.id
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <span className="ml-auto text-xs tabular-nums text-[var(--text-muted)]">
                共 {shown.length} 条记录
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {shown.length === 0 ? (
                <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
                  <Clock className="size-9 opacity-35" />
                  <p className="text-xs">暂无相关动态记录</p>
                </div>
              ) : (
                <div className="mx-auto flex max-w-3xl flex-col gap-2">
                  {shown.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={ev.onClick}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5 text-left hover:border-[var(--border-strong)] cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${kindMeta[ev.kind].cls}`}>
                            {kindMeta[ev.kind].label}
                          </span>
                          <span className="truncate text-[13px] font-medium">{ev.title}</span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                          {ev.detail}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                        {ev.ts > 0 ? formatRelativeTime(new Date(ev.ts).toISOString()) : ""}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Dialogs */}
      <ProjectFormDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        editing={project}
      />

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
            <Button onClick={() => setPromptModal(null)}>取消</Button>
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

      <Dialog
        open={tplModalOpen}
        onClose={() => setTplModalOpen(false)}
        title="套用文件夹模板"
        description={`将在当前目录（${basename(currentDir)}）下生成模板定义的文件夹结构。`}
        footer={
          <>
            <Button onClick={() => setTplModalOpen(false)}>取消</Button>
            <Button variant="primary" onClick={handleApplyTemplate}>
              立即生成
            </Button>
          </>
        }
      >
        <Select
          className="w-full"
          value={selectedTplId}
          onChange={(e) => setSelectedTplId(e.target.value)}
        >
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} — {t.description}
            </option>
          ))}
        </Select>
      </Dialog>

      <Dialog
        open={newGroupModal}
        onClose={() => setNewGroupModal(false)}
        title="新建版本组"
        footer={
          <>
            <Button onClick={() => setNewGroupModal(false)}>取消</Button>
            <Button variant="primary" onClick={handleCreateVersionGroup}>
              创建
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateVersionGroup} className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium">版本组名称 *</label>
            <Input
              autoFocus
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="例如：项目方案书"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">备注</label>
            <Input
              value={newGroupNote}
              onChange={(e) => setNewGroupNote(e.target.value)}
              placeholder="可选说明"
            />
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!addVersionModal}
        onClose={() => setAddVersionModal(null)}
        title="加入版本组"
        footer={
          <>
            <Button onClick={() => setAddVersionModal(null)}>取消</Button>
            <Button variant="primary" onClick={handleAddVersionMember}>
              添加
            </Button>
          </>
        }
      >
        <form onSubmit={handleAddVersionMember} className="flex flex-col gap-3">
          <div className="rounded bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs break-all">
            文件：{addVersionModal?.filePath}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">选择版本组</label>
            <Select
              className="w-full"
              value={verTargetGroupId}
              onChange={(e) => setVerTargetGroupId(e.target.value)}
            >
              {versionGroups.map((vg) => (
                <option key={vg.id} value={vg.id}>
                  {vg.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">版本标签</label>
            <Input
              value={verLabel}
              onChange={(e) => setVerLabel(e.target.value)}
              placeholder="例如：v1.0、初稿、评审版"
            />
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deliveryModalOpen}
        onClose={() => setDeliveryModalOpen(false)}
        title="交付打包导出"
        footer={
          <>
            <Button onClick={() => setDeliveryModalOpen(false)}>取消</Button>
            <Button
              variant="primary"
              disabled={deliveryPackaging}
              onClick={handleCreateDelivery}
            >
              {deliveryPackaging ? "正在打包…" : "选择保存位置并打包"}
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateDelivery} className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium">交付标题 *</label>
            <Input
              value={deliveryTitle}
              onChange={(e) => setDeliveryTitle(e.target.value)}
              placeholder="例如：第一阶段成果交付"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">导出方式</label>
            <div className="flex gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={deliveryAsZip}
                  onChange={() => setDeliveryAsZip(true)}
                />
                打包为 ZIP 压缩文件
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={!deliveryAsZip}
                  onChange={() => setDeliveryAsZip(false)}
                />
                整理复制到文件夹
              </label>
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-medium">
              <span>已选条目 ({selectedForDelivery.length})</span>
              <button
                type="button"
                onClick={async () => {
                  const f = await ipc.pickFile("补充要打包的文件");
                  if (f && !selectedForDelivery.includes(f)) {
                    setSelectedForDelivery((prev) => [...prev, f]);
                  }
                }}
                className="text-[var(--accent)] hover:underline cursor-pointer"
              >
                + 补充文件
              </button>
            </div>
            <div className="max-h-32 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-xs">
              {selectedForDelivery.length === 0 ? (
                <span className="text-[var(--text-muted)]">
                  请先在文件工作台勾选或点击上方「+ 补充文件」
                </span>
              ) : (
                selectedForDelivery.map((p) => (
                  <div key={p} className="flex items-center justify-between py-0.5">
                    <span className="truncate">{basename(p)}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedForDelivery((prev) => prev.filter((x) => x !== p))
                      }
                      className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      移除
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">交付说明</label>
            <Textarea
              rows={2}
              value={deliveryNote}
              onChange={(e) => setDeliveryNote(e.target.value)}
              placeholder="备注说明（可选）"
            />
          </div>
        </form>
      </Dialog>

      <Dialog
        open={saveTplOpen}
        onClose={() => setSaveTplOpen(false)}
        title="保存当前目录结构为模板"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSaveTplOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={submitSaveTemplate}>
              保存模板
            </Button>
          </>
        }
      >
        <form onSubmit={submitSaveTemplate} className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium">模板名称 *</label>
            <Input
              value={saveTplName}
              onChange={(e) => setSaveTplName(e.target.value)}
              placeholder="例如：小红书内容标准目录"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">备注说明</label>
            <Input
              value={saveTplDesc}
              onChange={(e) => setSaveTplDesc(e.target.value)}
              placeholder="可选"
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-[var(--text-secondary)]">
              即将包含的子目录 ({saveTplPaths.length})
            </div>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {saveTplPaths.map((p) => (
                <div key={p}>{p}</div>
              ))}
            </div>
          </div>
        </form>
      </Dialog>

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
