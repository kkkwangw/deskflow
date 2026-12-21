import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  addEdge,
  getBezierPath,
  getSmoothStepPath,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Archive,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  FoldVertical,
  GripHorizontal,
  Hand,
  Info,
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Palette,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
  UnfoldVertical,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type FsEntry,
  type ProjectLocationRecord,
  type ProjectRecord,
  type SaveCanvasEdgeInput,
  type SaveCanvasNodeInput,
} from "@/lib/ipc";
import { collectRelativeFolderTree } from "@/lib/fsHelpers";
import { basename, dirname, formatBytes, formatRelativeTime, normalizePath, safeJsonParse } from "@/lib/format";
import { useFileStore } from "@/stores/useFileStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { useUiStore, type CanvasEdgeStyle } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Textarea } from "@/components/ui/Input";
import { LiquidTabs } from "@/components/ui/LiquidGlass";
import { FileThumb, isPreviewableImageExt } from "@/components/FileThumb";
import { ArchiveDialog, type ArchiveTarget } from "@/components/ArchiveDialog";
import { MoveToFolderDialog, type MoveTargetItem } from "@/components/MoveToFolderDialog";

const CtrlDropTargetContext = createContext<string | null>(null);
const PlacingNoteContext = createContext(false);

const DND_MIME = "application/x-deskflow-path";
const RECENT_MS = 48 * 3600 * 1000;

// Soft Morandi-pastel glass tints (matching airy Apple / Image #4 feel)
const PASTEL_TINTS = [
  { id: "sand", dot: "#d4a359", bg: "rgba(254, 243, 215, 0.72)", border: "rgba(212, 163, 89, 0.32)", icon: "#c28836", darkBg: "rgba(180, 130, 50, 0.16)" },
  { id: "mist", dot: "#6096d6", bg: "rgba(224, 239, 255, 0.72)", border: "rgba(96, 150, 214, 0.32)", icon: "#3f7bc4", darkBg: "rgba(70, 130, 210, 0.16)" },
  { id: "sage", dot: "#52a882", bg: "rgba(220, 245, 234, 0.72)", border: "rgba(82, 168, 130, 0.32)", icon: "#348a64", darkBg: "rgba(60, 165, 120, 0.16)" },
  { id: "lilac", dot: "#907ad6", bg: "rgba(237, 232, 255, 0.72)", border: "rgba(144, 122, 214, 0.32)", icon: "#735cc4", darkBg: "rgba(130, 105, 210, 0.16)" },
  { id: "blush", dot: "#d67b8e", bg: "rgba(255, 230, 236, 0.72)", border: "rgba(214, 123, 142, 0.32)", icon: "#c05870", darkBg: "rgba(205, 95, 120, 0.16)" },
  { id: "slate", dot: "#7c8899", bg: "rgba(235, 239, 245, 0.72)", border: "rgba(124, 136, 153, 0.3)", icon: "#5e6a7b", darkBg: "rgba(120, 135, 155, 0.16)" },
];

const NOTE_COLORS = [
  "rgba(254, 248, 210, 0.9)",
  "rgba(226, 240, 255, 0.9)",
  "rgba(224, 246, 233, 0.9)",
  "rgba(252, 232, 241, 0.9)",
];

const STATUS_META: Record<string, { label: string; cls: string }> = {
  active: { label: "进行中", cls: "bg-indigo-500/14 text-indigo-600 dark:text-indigo-300" },
  paused: { label: "已搁置", cls: "bg-amber-500/14 text-amber-700 dark:text-amber-300" },
  done: { label: "已完成", cls: "bg-emerald-500/14 text-emerald-700 dark:text-emerald-300" },
  archived: { label: "已归档", cls: "bg-zinc-500/14 text-zinc-500 dark:text-zinc-400" },
};

const MAX_MANUAL_DEPTH = 20;
const PER_FOLDER_LIMIT = 60;

export interface ProjectCanvasProps {
  project: ProjectRecord;
  projectArchiveCount: number;
  projectTodoCount: number;
  locations: ProjectLocationRecord[];
  activeRoot: string;
  onSelectRoot: (root: string) => void;
  onBindLocation: () => void;
  onApplyStandardTemplate: () => void;
  onOpenFolderInList: (dirPath: string) => void;
  onEditProject: () => void;
  onOpenArchives: () => void;
  onOpenTodos: () => void;
}

type SavedNodeMeta = {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number | null;
  height: number | null;
  data: Record<string, unknown>;
  zIndex: number;
};

type CanvasNodeData = {
  title?: string;
  text?: string;
  color?: string;
  tintIdx?: number;
  filePath?: string;
  ext?: string;
  size?: number;
  modified?: number | null;
  progress?: number;
  childCount?: number;
  expanded?: boolean;
  previewItems?: FsEntry[];
  hasRecent?: boolean;
  childSummary?: string;
  pinned?: boolean;
  nodeNote?: string;
  autoFocus?: boolean;
  isDiskSynced?: boolean;
  projectId?: string;
  project?: ProjectRecord;
  projectArchiveCount?: number;
  projectTodoCount?: number;
  locationCount?: number;
  onPatch?: (id: string, patch: Record<string, unknown>) => void;
  onDelete?: (id: string) => void;
  onToggleExpand?: (dirPath: string) => void;
  onCreateFileInDir?: (dirPath: string) => void;
  onOpenInList?: (dirPath: string) => void;
  onArchiveEntry?: (entry: FsEntry) => void;
  onDeleteEntry?: (entry: FsEntry) => void;
  onAddNoteBesideNode?: (nodeId: string) => void;
  onDropFileToFolder?: (srcPath: string, targetDir: string) => void;
  onBindLocation?: () => void;
  onPreviewNode?: (entry: FsEntry) => void;
  onEditProject?: () => void;
  onOpenArchives?: () => void;
  onOpenTodos?: () => void;
};

function formatCompactTime(ms?: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

type CanvasEdgeData = {
  label?: string;
  onRename?: (id: string, label: string) => void;
};

function isRecentlyModified(ms?: number | null): boolean {
  if (!ms) return false;
  return Date.now() - ms <= RECENT_MS;
}

function extOf(p: string) {
  const name = basename(p);
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function legacyDiskId(isDir: boolean, rawPath: string): string {
  return `${isDir ? "dir" : "file"}:${normalizePath(rawPath)}`;
}

function scopedDiskId(projectId: string, isDir: boolean, rawPath: string): string {
  return `${isDir ? "dir" : "file"}:${projectId}::${normalizePath(rawPath)}`;
}

function nodeToFsEntry(node: Node<CanvasNodeData>): FsEntry | null {
  const path = node.data.filePath;
  if (!path || (node.type !== "folder" && node.type !== "file")) return null;
  return {
    name: node.data.title || basename(path),
    path,
    isDir: node.type === "folder",
    size: node.data.size ?? 0,
    modified: node.data.modified ?? null,
    ext: node.data.ext ?? extOf(path),
    isHidden: false,
  };
}

function filterTopLevelDiskNodes(diskNodes: Node<CanvasNodeData>[]): Node<CanvasNodeData>[] {
  const folderPrefixes = diskNodes
    .filter((n) => n.type === "folder" && n.data.filePath)
    .map((n) => `${normalizePath(n.data.filePath!)}/`);
  return diskNodes.filter((n) => {
    if (!n.data.filePath) return false;
    const norm = normalizePath(n.data.filePath);
    return !folderPrefixes.some((prefix) => norm.startsWith(prefix));
  });
}

/* ---------- Custom Mind-Map Nodes ---------- */

function ProjectRootNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const dropTargetId = useContext(CtrlDropTargetContext);
  const isDropActive = dropTargetId === id;
  return (
    <div
      className={`lg-card relative w-[228px] p-4 text-[var(--text-primary)] transition-all ${
        isDropActive
          ? "ring-2 ring-[var(--accent)] scale-[1.03] shadow-lg"
          : selected
          ? "ring-2 ring-[var(--accent)]/40"
          : ""
      }`}
    >
      {isDropActive && (
        <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10.5px] font-medium text-white shadow">
          松开移入项目根目录
        </div>
      )}
      <Handle type="source" position={Position.Left} id="l" />
      <Handle type="source" position={Position.Right} id="r" />
      <div className="flex items-center gap-2.5">
        <span className="lg-primary flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold">
          <Folder className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold tracking-tight">{data.title}</div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {data.childCount ?? 0} 个一级项目
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
          <div
            className="h-full rounded-full bg-[var(--accent)]"
            style={{ width: `${data.progress ?? 0}%` }}
          />
        </div>
        <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
          {data.progress ?? 0}%
        </span>
      </div>
    </div>
  );
}

function ProjectInfoNode({ data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const proj = data.project;
  if (!proj) return null;
  const status = STATUS_META[proj.status] ?? STATUS_META.active;
  const tags = safeJsonParse<string[]>(proj.tagsJson, []);
  const archiveCount = data.projectArchiveCount ?? 0;
  const todoCount = data.projectTodoCount ?? 0;
  const locCount = data.locationCount ?? 0;

  return (
    <div
      className={`lg-card relative w-[264px] p-3.5 text-[var(--text-primary)] transition-shadow ${
        selected ? "ring-2 ring-[var(--accent)]/40" : ""
      }`}
    >
      <Handle type="target" position={Position.Right} id="r" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Info className="size-3.5 text-[var(--accent)]" />
          <span>项目信息</span>
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${status.cls}`}>
            {status.label}
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onEditProject?.();
          }}
          className="nodrag inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--accent)] cursor-pointer"
          title="编辑项目信息"
        >
          <Edit3 className="size-2.5" />
          <span>编辑</span>
        </button>
      </div>

      <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
        {proj.summary?.trim() || "点击右上角「编辑」补充项目简介与备注…"}
      </p>

      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10.5px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-muted)]/80 px-2 py-0.5 tabular-nums">
          <Calendar className="size-2.5" />
          {proj.dueDate ? `截止 ${proj.dueDate.slice(0, 10)}` : "未设截止日"}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-muted)]/80 px-2 py-0.5 tabular-nums">
          <Folder className="size-2.5 text-amber-500" />
          {locCount} 目录
        </span>
        {proj.updatedAt && (
          <span className="rounded-full bg-[var(--bg-muted)]/80 px-2 py-0.5 tabular-nums">
            更新 {formatRelativeTime(proj.updatedAt)}
          </span>
        )}
      </div>

      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {tags.slice(0, 4).map((t) => (
            <span
              key={t}
              className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] text-[var(--accent)] dark:text-indigo-300"
            >
              #{t}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenArchives?.();
          }}
          className="nodrag flex flex-1 items-center justify-center gap-1 rounded-full bg-[var(--bg-muted)]/75 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
        >
          <Archive className="size-3 text-sky-500" />
          <span>归档</span>
          <span className="tabular-nums opacity-75">{archiveCount}</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenTodos?.();
          }}
          className="nodrag flex flex-1 items-center justify-center gap-1 rounded-full bg-[var(--bg-muted)]/75 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
        >
          <CheckSquare className="size-3 text-emerald-500" />
          <span>待办</span>
          <span className="tabular-nums opacity-75">{todoCount}</span>
        </button>
      </div>
    </div>
  );
}

function BindPromptNode({ data }: NodeProps<Node<CanvasNodeData>>) {
  return (
    <button
      type="button"
      onClick={() => data.onBindLocation?.()}
      className="nodrag flex w-[216px] flex-col items-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--glass-surface)] px-5 py-4 text-center backdrop-blur-md transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
    >
      <Handle type="target" position={Position.Left} />
      <span className="flex size-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
        <FolderPlus className="size-4" />
      </span>
      <div className="text-[13px] font-medium text-[var(--text-primary)]">关联项目文件夹</div>
      <div className="text-[11px] text-[var(--text-muted)]">
        绑定后自动生成目录导图
      </div>
    </button>
  );
}

function FolderTreeNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const [dropActive, setDropActive] = useState(false);
  const ctrlDropTargetId = useContext(CtrlDropTargetContext);
  const placingNote = useContext(PlacingNoteContext);
  const isDropHighlight = dropActive || ctrlDropTargetId === id;
  const tint = PASTEL_TINTS[(data.tintIdx ?? 0) % PASTEL_TINTS.length];
  const dirPath = data.filePath ?? "";
  const expanded = !!data.expanded;
  const previewItems = data.previewItems ?? [];
  const count = data.childCount ?? 0;

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(DND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (!dropActive) setDropActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) {
      setDropActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    setDropActive(false);
    const src = e.dataTransfer.getData(DND_MIME);
    if (!src || !dirPath) return;
    e.preventDefault();
    e.stopPropagation();
    data.onDropFileToFolder?.(src, dirPath);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onDoubleClick={() => dirPath && data.onToggleExpand?.(dirPath)}
      style={
        {
          "--folder-bg-light": tint.bg,
          "--folder-bg-dark": tint.darkBg,
          borderColor: isDropHighlight || selected ? "var(--accent)" : tint.border,
        } as CSSProperties
      }
      className={`df-folder-node group relative w-[240px] rounded-2xl border backdrop-blur-md transition-all ${
        isDropHighlight
          ? "ring-2 ring-[var(--accent)] scale-[1.02] shadow-lg"
          : selected
          ? "ring-2 ring-[var(--accent)]/35 shadow-md"
          : "shadow-[0_4px_16px_-8px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.65)] hover:shadow-[0_8px_22px_-8px_rgba(15,23,42,0.18)]"
      }`}
    >
      {ctrlDropTargetId === id && (
        <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10.5px] font-medium text-white shadow">
          松开移入此目录
        </div>
      )}
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />

      <div className="flex items-start gap-2 px-3 py-2">
        <Folder className="mt-0.5 size-4 shrink-0" style={{ color: tint.icon }} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]"
              title={dirPath}
            >
              {data.title || basename(dirPath)}
            </span>
            {data.pinned && (
              <Pin className="size-3 shrink-0 text-amber-500" aria-label="已置顶" />
            )}
            {data.hasRecent && (
              <span className="shrink-0 rounded-full bg-emerald-500/18 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-700 dark:text-emerald-300">
                新
              </span>
            )}
            <span className="shrink-0 rounded-full bg-black/5 px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-secondary)] dark:bg-white/10">
              {count}
            </span>
          </div>
          {(data.childSummary || data.modified) && (
            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] tabular-nums text-[var(--text-muted)]">
              <span className="truncate">{data.childSummary || "空目录"}</span>
              {data.modified && <span className="shrink-0">{formatCompactTime(data.modified)}</span>}
            </div>
          )}
          {data.nodeNote && (
            <div
              className="mt-1 truncate rounded-md bg-black/5 px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] dark:bg-white/8"
              title={data.nodeNote}
            >
              {data.nodeNote}
            </div>
          )}
        </div>
      </div>

      {/* Preview top 3 items when collapsed */}
      {!expanded && previewItems.length > 0 && (
        <div className="border-t border-black/5 px-2.5 py-1.5 dark:border-white/8">
          {previewItems.slice(0, 3).map((item) => (
            <button
              key={item.path}
              type="button"
              draggable={!item.isDir}
              onDragStart={(e) => {
                if (item.isDir) return;
                e.dataTransfer.setData(DND_MIME, item.path);
                e.dataTransfer.effectAllowed = "move";
              }}
              onClick={(e) => {
                if (placingNote) return;
                e.stopPropagation();
                data.onPreviewNode?.(item);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (item.isDir) data.onToggleExpand?.(dirPath);
                else ipc.fsOpen(item.path).catch((err) => toast.error(String(err)));
              }}
              className="nodrag flex w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-left text-[11px] text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/8 cursor-pointer"
            >
              <FileThumb
                path={item.path}
                ext={item.ext}
                isDir={item.isDir}
                className="size-3.5 shrink-0 overflow-hidden rounded-xs"
                iconClassName="size-3"
              />
              <span className="truncate">{item.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Subtle hover toolbar */}
      <div className="nodrag absolute -top-3.5 right-2 hidden items-center gap-0.5 rounded-full border border-[var(--glass-border)] bg-[var(--glass-surface-strong)] px-1.5 py-0.5 shadow-sm backdrop-blur-md group-hover:flex group-focus-within:flex">
        {PASTEL_TINTS.map((t, idx) => (
          <button
            key={t.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data.onPatch?.(id, { tintIdx: idx });
            }}
            style={{ backgroundColor: t.dot }}
            className="size-2.5 rounded-full opacity-75 hover:opacity-100 hover:scale-125 cursor-pointer"
            title="切换色调"
          />
        ))}
        <span className="mx-0.5 h-3 w-px bg-[var(--border-subtle)]" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (dirPath) data.onCreateFileInDir?.(dirPath);
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          title="在此目录新建文件"
        >
          <FilePlus className="size-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (dirPath) data.onOpenInList?.(dirPath);
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          title="在列表中打开"
        >
          <FolderSearch className="size-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onAddNoteBesideNode?.(id);
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-amber-500 cursor-pointer"
          title="在此目录旁添加便签（仅 Deskflow 展示）"
        >
          <StickyNote className="size-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (dirPath) {
              data.onArchiveEntry?.({
                name: data.title || basename(dirPath),
                path: dirPath,
                isDir: true,
                size: 0,
                modified: data.modified ?? null,
                ext: "",
                isHidden: false,
              });
            }
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
          title="归档此目录"
        >
          <Archive className="size-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (dirPath) {
              data.onDeleteEntry?.({
                name: data.title || basename(dirPath),
                path: dirPath,
                isDir: true,
                size: 0,
                modified: data.modified ?? null,
                ext: "",
                isHidden: false,
              });
            }
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
          title="删除目录（移入回收站）"
        >
          <Trash2 className="size-3" />
        </button>
      </div>

      {/* Expand/Collapse circular toggle on right edge */}
      {count > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (dirPath) data.onToggleExpand?.(dirPath);
          }}
          title={expanded ? "收起分支" : `展开 ${count} 个子项`}
          className="nodrag absolute top-1/2 -right-3 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--glass-surface-strong)] text-[var(--text-secondary)] shadow-xs backdrop-blur-md transition-transform hover:scale-110 hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
        >
          {expanded ? <Minus className="size-3" /> : <Plus className="size-3" />}
        </button>
      )}
    </div>
  );
}

function FileTreeNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const placingNote = useContext(PlacingNoteContext);
  const path = data.filePath ?? "";
  const name = data.title || basename(path);
  const ext = data.ext ?? extOf(path);
  const isImage = isPreviewableImageExt(ext);
  const recent = isRecentlyModified(data.modified);

  const entryObj: FsEntry = {
    name,
    path,
    isDir: false,
    size: data.size ?? 0,
    modified: data.modified ?? null,
    ext,
    isHidden: false,
  };

  return (
    <div
      onClick={(e) => {
        if (placingNote || e.shiftKey || e.metaKey || e.ctrlKey) return;
        data.onPreviewNode?.(entryObj);
      }}
      onDoubleClick={() => path && ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
      className={`lg-card group relative w-[196px] overflow-hidden text-[var(--text-primary)] transition-all cursor-pointer ${
        selected ? "ring-2 ring-[var(--accent)]/45 shadow-md" : "hover:shadow-md"
      }`}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />

      {isImage && (
        <div className="h-24 w-full overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]">
          <FileThumb path={path} ext={ext} className="h-full w-full" iconClassName="size-7" />
        </div>
      )}

      <div className="flex items-center gap-2 px-2.5 py-2">
        {!isImage && (
          <FileThumb path={path} ext={ext} className="size-6 shrink-0" iconClassName="size-5" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="truncate text-[12px] font-medium" title={path}>
              {name}
            </span>
            {data.pinned && (
              <Pin className="size-2.5 shrink-0 text-amber-500" aria-label="已置顶" />
            )}
            {recent && (
              <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" title="48 小时内改动" />
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums text-[var(--text-muted)]">
            <span>{data.size ? formatBytes(data.size) : "-"}</span>
            {data.modified && <span className="truncate">{formatCompactTime(data.modified)}</span>}
          </div>
          {data.nodeNote && (
            <div
              className="mt-1 truncate rounded bg-[var(--bg-muted)]/75 px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
              title={data.nodeNote}
            >
              {data.nodeNote}
            </div>
          )}
        </div>
      </div>

      {/* Subtle hover drag & actions */}
      <div className="nodrag absolute top-1.5 right-1.5 hidden items-center gap-0.5 rounded-full bg-[var(--glass-surface-strong)]/95 px-1 py-0.5 shadow-sm backdrop-blur-md group-hover:flex group-focus-within:flex">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onPreviewNode?.(entryObj);
          }}
          className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
          title="预览"
        >
          <Eye className="size-3" />
        </button>
        {data.isDiskSynced && path && (
          <span
            draggable
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData(DND_MIME, path);
              e.dataTransfer.effectAllowed = "move";
            }}
            className="cursor-grab rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] active:cursor-grabbing"
            title="拖动移入任意文件夹卡片"
          >
            <GripHorizontal className="size-3" />
          </span>
        )}
        {!data.isDiskSynced && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data.onDelete?.(id);
            }}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
            title="删除"
          >
            <Trash2 className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
}

function NoteCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const bg = data.color || NOTE_COLORS[0];
  return (
    <div
      style={{ backgroundColor: bg }}
      className={`group relative w-52 rounded-2xl border border-black/8 p-3 text-[#2d3139] shadow-[0_6px_20px_-8px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.7)] backdrop-blur-md ${
        selected ? "ring-2 ring-[var(--accent)]/45" : ""
      }`}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />

      <div className="mb-1 flex items-center justify-between gap-1">
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="便签标题"
          className="nodrag min-w-0 flex-1 bg-transparent text-xs font-semibold outline-none placeholder:text-black/55"
        />
        <button
          type="button"
          title="删除便签"
          aria-label="删除便签"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 focus-visible:opacity-100 rounded p-0.5 text-black/55 hover:text-red-600 cursor-pointer"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
      <textarea
        rows={3}
        autoFocus={!!data.autoFocus}
        value={data.text ?? ""}
        onChange={(e) => data.onPatch?.(id, { text: e.target.value })}
        placeholder="写下想法或备注…"
        className="nodrag nowheel w-full resize-none bg-transparent text-[11.5px] leading-relaxed outline-none placeholder:text-black/55"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label="切换便签颜色"
              onClick={() => data.onPatch?.(id, { color: c })}
              style={{ backgroundColor: c }}
              className="nodrag size-3 rounded-full border border-black/15 cursor-pointer"
            />
          ))}
        </div>
        <span className="text-[9.5px] text-black/60">仅 Deskflow 展示</span>
      </div>
    </div>
  );
}

function EditableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<Edge<CanvasEdgeData>>) {
  const edgeStyle = useUiStore((s) => s.canvasEdgeStyle);
  const [edgePath, labelX, labelY] =
    edgeStyle === "step"
      ? getSmoothStepPath({
          sourceX,
          sourceY,
          sourcePosition,
          targetX,
          targetY,
          targetPosition,
          borderRadius: 4,
          offset: 24,
        })
      : getBezierPath({
          sourceX,
          sourceY,
          sourcePosition,
          targetX,
          targetY,
          targetPosition,
        });
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(data?.label ?? ""));

  useEffect(() => {
    setVal(String(data?.label ?? ""));
  }, [data?.label]);

  const commit = () => {
    setEditing(false);
    data?.onRename?.(id, val.trim());
  };

  return (
    <>
      <BaseEdge id={id} path={edgePath} />
      {data?.onRename && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="nodrag nopan"
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditing(true);
            }}
          >
            {editing ? (
              <input
                autoFocus
                value={val}
                onChange={(e) => setVal(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit();
                  if (e.key === "Escape") setEditing(false);
                }}
                className="w-24 rounded-full border border-[var(--accent)] bg-[var(--glass-surface-strong)] px-2 py-0.5 text-center text-[10.5px] shadow outline-none"
              />
            ) : data?.label ? (
              <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--glass-surface-strong)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] shadow-xs cursor-text">
                {data.label}
              </div>
            ) : (
              <div
                title="双击添加连线标签"
                className="size-5 rounded-full bg-transparent transition-colors hover:bg-[var(--accent)]/15 cursor-pointer"
              />
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES: NodeTypes = {
  root: ProjectRootNode as unknown as NodeTypes[string],
  projectInfo: ProjectInfoNode as unknown as NodeTypes[string],
  bindPrompt: BindPromptNode as unknown as NodeTypes[string],
  folder: FolderTreeNode as unknown as NodeTypes[string],
  file: FileTreeNode as unknown as NodeTypes[string],
  note: NoteCardNode as unknown as NodeTypes[string],
};

const EDGE_TYPES: EdgeTypes = {
  mind: EditableEdge as unknown as EdgeTypes[string],
};

/* ---------- Mind-Map Auto Tree Layout ---------- */

type TreeItem = {
  id: string;
  height: number;
  node: Node<CanvasNodeData>;
  children: TreeItem[];
};

const GAP_X = 92;
const GAP_Y = 22;

function measureSubtree(item: TreeItem): number {
  if (item.children.length === 0) return item.height;
  const childrenTotal =
    item.children.reduce((acc, c) => acc + measureSubtree(c), 0) +
    GAP_Y * (item.children.length - 1);
  return Math.max(item.height, childrenTotal);
}

function assignTreePositions(item: TreeItem, x: number, topY: number, outPos: Map<string, { x: number; y: number }>) {
  const totalH = measureSubtree(item);
  outPos.set(item.id, { x, y: topY + totalH / 2 - item.height / 2 });
  if (item.children.length === 0) return;

  const nodeW = item.node.type === "root" ? 228 : item.node.type === "folder" ? 240 : 196;
  const childX = x + nodeW + GAP_X;
  const childrenSum =
    item.children.reduce((acc, c) => acc + measureSubtree(c), 0) +
    GAP_Y * (item.children.length - 1);
  let curY = topY + (totalH - childrenSum) / 2;

  for (const ch of item.children) {
    const chSpan = measureSubtree(ch);
    assignTreePositions(ch, childX, curY, outPos);
    curY += chSpan + GAP_Y;
  }
}

/* ---------- Main Canvas Inner ---------- */

function CanvasInner({
  project,
  projectArchiveCount,
  projectTodoCount,
  locations,
  activeRoot,
  onSelectRoot,
  onBindLocation,
  onApplyStandardTemplate,
  onOpenFolderInList,
  onEditProject,
  onOpenArchives,
  onOpenTodos,
}: ProjectCanvasProps) {
  const projectId = project.id;
  const projectName = project.name;
  const projectProgress = project.progress;
  const { fitView, setCenter, setViewport, zoomIn, zoomOut, screenToFlowPosition } = useReactFlow();
  const fsTick = useFileStore((s) => s.fsTick);
  const showHidden = useFileStore((s) => s.showHidden);
  const rules = useFileStore((s) => s.rules);
  const bumpFsTick = useFileStore((s) => s.bumpFsTick);
  const isHiddenByRule = useFileStore((s) => s.isHiddenByRule);
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const platformOs = useUiStore((s) => s.platformOs);
  const canvasEdgeStyle = useUiStore((s) => s.canvasEdgeStyle);
  const setCanvasEdgeStyle = useUiStore((s) => s.setCanvasEdgeStyle);
  const canvasMouseMode = useUiStore((s) => s.canvasMouseMode);
  const setCanvasMouseMode = useUiStore((s) => s.setCanvasMouseMode);
  const { templates, saveTemplate } = useProjectStore();
  const createTodo = useTodoStore((s) => s.createTodo);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CanvasNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<CanvasEdgeData>>([]);
  const [loaded, setLoaded] = useState(false);
  const [viewportReady, setViewportReady] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [showProjectInfo, setShowProjectInfo] = useState(true);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [dragOverOs, setDragOverOs] = useState(false);
  const [locateQuery, setLocateQuery] = useState("");
  const [locateOpen, setLocateOpen] = useState(false);
  const [sortMode, setSortMode] = useState<"name" | "time">("name");

  // Context menu & modals
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    kind: "folder" | "file" | "pane" | "batch";
    nodeId?: string;
    entry?: FsEntry;
    tintIdx?: number;
    pinned?: boolean;
    nodeNote?: string;
    expanded?: boolean;
    batchNodes?: Node<CanvasNodeData>[];
  } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
  const [batchArchiveTargets, setBatchArchiveTargets] = useState<FsEntry[]>([]);
  const [batchArchiveNote, setBatchArchiveNote] = useState("");
  const [batchArchiveTags, setBatchArchiveTags] = useState("");
  const [batchArchiveBusy, setBatchArchiveBusy] = useState(false);
  const [moveTargets, setMoveTargets] = useState<MoveTargetItem[]>([]);
  const [middlePanning, setMiddlePanning] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const [placingNote, setPlacingNote] = useState(false);
  const [ctrlDropTargetId, setCtrlDropTargetId] = useState<string | null>(null);
  const [ctrlDragLabel, setCtrlDragLabel] = useState<string | null>(null);
  const [renameModal, setRenameModal] = useState<{ path: string; currentName: string } | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [noteModal, setNoteModal] = useState<{ nodeId: string; title: string; value: string } | null>(null);
  const [noteVal, setNoteVal] = useState("");

  // Expanded folders state (persisted per session)
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [outlineEntries, setOutlineEntries] = useState<FsEntry[]>([]);
  const [dirChildrenMap, setDirChildrenMap] = useState<Map<string, FsEntry[]>>(new Map());

  const [diskPrompt, setDiskPrompt] = useState<{
    kind: "mkdir" | "mkfile";
    parentDir: string;
    title: string;
  } | null>(null);
  const [diskPromptVal, setDiskPromptVal] = useState("");
  const [relayoutTick, setRelayoutTick] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const prevWidthRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const hydratingRef = useRef(true);
  const didInitialFitRef = useRef("");
  const nodesRef = useRef<Node<CanvasNodeData>[]>([]);
  const edgesRef = useRef<Edge<CanvasEdgeData>[]>([]);
  const savedNodesMapRef = useRef<Map<string, SaveCanvasNodeInput>>(new Map());
  const savedEdgesMapRef = useRef<Map<string, SaveCanvasEdgeInput>>(new Map());
  const ctrlHeldRef = useRef(false);
  const middlePanningRef = useRef(false);
  const leftMouseDownRef = useRef(false);
  const spaceHeldRef = useRef(false);
  const spacePanningRef = useRef(false);
  const spaceDidPanRef = useRef(false);
  const ctrlDropTargetIdRef = useRef<string | null>(null);
  const dragMoveRef = useRef<{
    nodeId: string;
    srcPath: string;
    srcName: string;
    isDir: boolean;
    origPos: { x: number; y: number };
  } | null>(null);
  const addNoteBesideNodeByIdRef = useRef<(nodeId: string) => void>(() => {});
  const forceRelayoutNextRef = useRef(false);
  const lastSaveErrorAtRef = useRef(0);
  const expandSubtreeGenRef = useRef(0);
  const loadedRef = useRef(false);
  const projectRef = useRef(project);
  const projectArchiveCountRef = useRef(projectArchiveCount);
  const projectTodoCountRef = useRef(projectTodoCount);
  const locationCountRef = useRef(locations.length);
  const showProjectInfoRef = useRef(showProjectInfo);
  const pendingJumpNodeIdRef = useRef<string | null>(null);
  const rafReadyRef = useRef<number | null>(null);
  const revealFallbackRef = useRef<number | null>(null);
  const hydrateTimerRef = useRef<number | null>(null);
  const hydrateGenRef = useRef(0);
  const outlineOpenRef = useRef(outlineOpen);
  outlineOpenRef.current = outlineOpen;
  projectRef.current = project;
  projectArchiveCountRef.current = projectArchiveCount;
  projectTodoCountRef.current = projectTodoCount;
  locationCountRef.current = locations.length;
  showProjectInfoRef.current = showProjectInfo;
  const onBindLocationRef = useRef(onBindLocation);
  const onOpenFolderInListRef = useRef(onOpenFolderInList);
  const onEditProjectRef = useRef(onEditProject);
  const onOpenArchivesRef = useRef(onOpenArchives);
  const onOpenTodosRef = useRef(onOpenTodos);
  onBindLocationRef.current = onBindLocation;
  onOpenFolderInListRef.current = onOpenFolderInList;
  onEditProjectRef.current = onEditProject;
  onOpenArchivesRef.current = onOpenArchives;
  onOpenTodosRef.current = onOpenTodos;
  nodesRef.current = nodes;
  edgesRef.current = edges;
  loadedRef.current = loaded;

  const requestRelayout = useCallback(() => {
    forceRelayoutNextRef.current = true;
    setRelayoutTick((t) => t + 1);
  }, []);

  const persistCanvasNow = useCallback(() => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!loadedRef.current || hydratingRef.current) return;
    // Start from cached DB metadata so collapsing folders or switching roots never wipes saved fields
    const merged = new Map<string, SaveCanvasNodeInput>(savedNodesMapRef.current);
    const liveManualIds = new Set<string>();
    for (const n of nodesRef.current) {
      if (n.type === "root" || n.type === "bindPrompt" || n.type === "projectInfo") continue;
      if (n.id.startsWith("dir:")) {
        merged.set(n.id, {
          id: n.id,
          kind: "folder",
          x: n.position.x,
          y: n.position.y,
          dataJson: JSON.stringify({
            tintIdx: n.data.tintIdx,
            pinned: !!n.data.pinned,
            nodeNote: n.data.nodeNote || "",
          }),
          zIndex: 2,
        });
      } else if (n.id.startsWith("file:")) {
        if (n.data.pinned || n.data.nodeNote) {
          merged.set(n.id, {
            id: n.id,
            kind: "file",
            x: n.position.x,
            y: n.position.y,
            dataJson: JSON.stringify({
              pinned: !!n.data.pinned,
              nodeNote: n.data.nodeNote || "",
            }),
            zIndex: 2,
          });
        } else {
          merged.delete(n.id);
        }
      } else if (!n.data.isDiskSynced) {
        liveManualIds.add(n.id);
        merged.set(n.id, {
          id: n.id,
          kind: n.type ?? "note",
          x: n.position.x,
          y: n.position.y,
          dataJson: JSON.stringify({
            title: n.data.title,
            text: n.data.text,
            color: n.data.color,
          }),
          zIndex: 3,
        });
      }
    }
    // Prune deleted manual note cards while keeping hidden disk metadata intact
    const deletedManualIds = new Set<string>();
    for (const [key] of merged) {
      if (!key.startsWith("dir:") && !key.startsWith("file:") && !liveManualIds.has(key)) {
        deletedManualIds.add(key);
        merged.delete(key);
      }
    }
    savedNodesMapRef.current = merged;
    const saveNodes = Array.from(merged.values());

    // Preserve edges attached to collapsed folders/files while pruning edges for deleted manual notes
    const mergedEdges = new Map<string, SaveCanvasEdgeInput>(savedEdgesMapRef.current);
    for (const e of edgesRef.current) {
      if (e.id.startsWith("e:")) continue;
      mergedEdges.set(e.id, {
        id: e.id,
        sourceId: e.source,
        targetId: e.target,
        label: String(e.data?.label ?? e.label ?? ""),
        styleJson: JSON.stringify(e.style ?? {}),
      });
    }
    for (const [eid, e] of mergedEdges) {
      const srcManualDead =
        !e.sourceId.startsWith("dir:") &&
        !e.sourceId.startsWith("file:") &&
        !e.sourceId.startsWith("root:") &&
        !e.sourceId.startsWith("info:") &&
        !e.sourceId.startsWith("prompt:") &&
        (deletedManualIds.has(e.sourceId) || !liveManualIds.has(e.sourceId));
      const tgtManualDead =
        !e.targetId.startsWith("dir:") &&
        !e.targetId.startsWith("file:") &&
        !e.targetId.startsWith("root:") &&
        !e.targetId.startsWith("info:") &&
        !e.targetId.startsWith("prompt:") &&
        (deletedManualIds.has(e.targetId) || !liveManualIds.has(e.targetId));
      if (srcManualDead || tgtManualDead) {
        mergedEdges.delete(eid);
      }
    }
    savedEdgesMapRef.current = mergedEdges;
    const saveEdges = Array.from(mergedEdges.values());
    const p = ipc
      .canvasSave(projectId, saveNodes, saveEdges)
      .catch((err) => {
        console.error("canvas_save failed:", err);
        const now = Date.now();
        if (now - lastSaveErrorAtRef.current > 10_000) {
          lastSaveErrorAtRef.current = now;
          toast.error(`保存导图状态失败：${String(err)}`);
        }
      })
      .finally(() => {
        if (inFlightSaveRef.current === p) inFlightSaveRef.current = null;
      });
    inFlightSaveRef.current = p;
    return p;
  }, [projectId]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      await persistCanvasNow();
    } else if (inFlightSaveRef.current) {
      await inFlightSaveRef.current;
    }
  }, [persistCanvasNow]);

  const stableOpenInList = useCallback((dir: string) => {
    onOpenFolderInListRef.current(dir);
  }, []);

  const stableBindLocation = useCallback(() => {
    onBindLocationRef.current();
  }, []);

  const stableEditProject = useCallback(() => {
    onEditProjectRef.current();
  }, []);

  const stableOpenArchives = useCallback(() => {
    onOpenArchivesRef.current();
  }, []);

  const stableOpenTodos = useCallback(() => {
    onOpenTodosRef.current();
  }, []);

  const handlePreviewNode = useCallback(
    (entry: FsEntry) => setPreviewTarget(entry, projectId),
    [setPreviewTarget, projectId]
  );

  const patchNodeData = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      if (id.startsWith("dir:") || id.startsWith("file:")) {
        const existing = savedNodesMapRef.current.get(id);
        let prevData: Record<string, unknown> = {};
        if (existing) {
          try {
            prevData = JSON.parse(existing.dataJson);
          } catch {
            prevData = {};
          }
        }
        const nextData = { ...prevData, ...patch };
        if (id.startsWith("file:") && !nextData.pinned && !nextData.nodeNote) {
          savedNodesMapRef.current.delete(id);
        } else {
          savedNodesMapRef.current.set(id, {
            id,
            kind: id.startsWith("dir:") ? "folder" : "file",
            x: existing?.x ?? 0,
            y: existing?.y ?? 0,
            dataJson: JSON.stringify(
              id.startsWith("dir:")
                ? {
                    tintIdx: nextData.tintIdx,
                    pinned: !!nextData.pinned,
                    nodeNote: typeof nextData.nodeNote === "string" ? nextData.nodeNote : "",
                  }
                : {
                    pinned: !!nextData.pinned,
                    nodeNote: typeof nextData.nodeNote === "string" ? nextData.nodeNote : "",
                  }
            ),
            zIndex: 2,
          });
        }
      }
      const nextNodes = nodesRef.current.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...patch } } : n
      );
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
    },
    [setNodes]
  );

  const deleteNodeById = useCallback(
    (id: string) => {
      savedNodesMapRef.current.delete(id);
      for (const [eid, edge] of savedEdgesMapRef.current) {
        if (edge.sourceId === id || edge.targetId === id) {
          savedEdgesMapRef.current.delete(eid);
        }
      }
      const nextNodes = nodesRef.current.filter((n) => n.id !== id);
      const nextEdges = edgesRef.current.filter((e) => e.source !== id && e.target !== id);
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      setNodes(nextNodes);
      setEdges(nextEdges);
    },
    [setNodes, setEdges]
  );

  const renameEdgeById = useCallback(
    (id: string, label: string) => {
      setEdges((eds) =>
        eds.map((e) => (e.id === id ? { ...e, label, data: { ...e.data, label } } : e))
      );
    },
    [setEdges]
  );

  const handleToggleExpand = useCallback((dirPath: string) => {
    const key = normalizePath(dirPath);
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const moveRoots = useMemo(
    () => locations.map((l) => ({ path: l.path, label: l.label })),
    [locations]
  );

  const handleEdgesChange = useCallback(
    (changes: Parameters<typeof onEdgesChange>[0]) => {
      for (const ch of changes) {
        if (ch.type === "remove" && !ch.id.startsWith("e:")) {
          savedEdgesMapRef.current.delete(ch.id);
        }
      }
      onEdgesChange(changes);
    },
    [onEdgesChange]
  );

  const resetCtrlDragState = useCallback(
    (snapBack = false) => {
      const dragInfo = dragMoveRef.current;
      dragMoveRef.current = null;
      ctrlDropTargetIdRef.current = null;
      setCtrlDropTargetId(null);
      setCtrlDragLabel(null);
      if (snapBack && dragInfo) {
        setNodes((nds) =>
          nds.map((n) => (n.id === dragInfo.nodeId ? { ...n, position: dragInfo.origPos } : n))
        );
      }
    },
    [setNodes]
  );

  const remapDiskNodesMetadata = useCallback(
    async (moves: { isDir: boolean; oldPath: string; newPath: string }[]) => {
      const normalizedMoves = moves
        .map((m) => ({
          isDir: m.isDir,
          oldNorm: normalizePath(m.oldPath),
          newNorm: normalizePath(m.newPath),
          exactOldScoped: scopedDiskId(projectId, m.isDir, m.oldPath),
          exactOldLegacy: legacyDiskId(m.isDir, m.oldPath),
          exactNewScoped: scopedDiskId(projectId, m.isDir, m.newPath),
          scopedDirPrefix: `dir:${projectId}::${normalizePath(m.oldPath)}/`,
          scopedFilePrefix: `file:${projectId}::${normalizePath(m.oldPath)}/`,
          legacyDirPrefix: `dir:${normalizePath(m.oldPath)}/`,
          legacyFilePrefix: `file:${normalizePath(m.oldPath)}/`,
        }))
        .filter((m) => m.oldNorm && m.newNorm && m.oldNorm !== m.newNorm);

      if (normalizedMoves.length === 0) return;

      const remapId = (id: string): string => {
        for (const m of normalizedMoves) {
          if (id === m.exactOldScoped || id === m.exactOldLegacy) return m.exactNewScoped;
          if (m.isDir) {
            if (id.startsWith(m.scopedDirPrefix)) {
              return `dir:${projectId}::${m.newNorm}/${id.slice(m.scopedDirPrefix.length)}`;
            }
            if (id.startsWith(m.scopedFilePrefix)) {
              return `file:${projectId}::${m.newNorm}/${id.slice(m.scopedFilePrefix.length)}`;
            }
            if (id.startsWith(m.legacyDirPrefix)) {
              return `dir:${projectId}::${m.newNorm}/${id.slice(m.legacyDirPrefix.length)}`;
            }
            if (id.startsWith(m.legacyFilePrefix)) {
              return `file:${projectId}::${m.newNorm}/${id.slice(m.legacyFilePrefix.length)}`;
            }
          }
        }
        return id;
      };

      let changed = false;
      const nextNodesMap = new Map<string, SaveCanvasNodeInput>();
      for (const [key, val] of savedNodesMapRef.current) {
        const nextKey = remapId(key);
        if (nextKey !== key) changed = true;
        nextNodesMap.set(nextKey, nextKey === key ? val : { ...val, id: nextKey });
      }

      const nextEdgesMap = new Map<string, SaveCanvasEdgeInput>();
      for (const [eid, edge] of savedEdgesMapRef.current) {
        const nextSrc = remapId(edge.sourceId);
        const nextTgt = remapId(edge.targetId);
        if (nextSrc !== edge.sourceId || nextTgt !== edge.targetId) changed = true;
        nextEdgesMap.set(
          eid,
          nextSrc === edge.sourceId && nextTgt === edge.targetId
            ? edge
            : { ...edge, sourceId: nextSrc, targetId: nextTgt }
        );
      }

      if (!changed) return;
      savedNodesMapRef.current = nextNodesMap;
      savedEdgesMapRef.current = nextEdgesMap;
      const nextLiveNodes = nodesRef.current.map((n) => {
        const nextId = remapId(n.id);
        return nextId === n.id ? n : { ...n, id: nextId };
      });
      const nextLiveEdges = edgesRef.current.map((e) => {
        const nextSrc = remapId(e.source);
        const nextTgt = remapId(e.target);
        return nextSrc === e.source && nextTgt === e.target
          ? e
          : { ...e, source: nextSrc, target: nextTgt };
      });
      nodesRef.current = nextLiveNodes;
      edgesRef.current = nextLiveEdges;

      const dirMoves = normalizedMoves.filter((m) => m.isDir);
      if (dirMoves.length > 0) {
        setExpandedDirs((prev) => {
          let expChanged = false;
          const next = new Set<string>();
          for (const d of prev) {
            let mapped = d;
            for (const m of dirMoves) {
              if (d === m.oldNorm) {
                mapped = m.newNorm;
                break;
              }
              if (d.startsWith(`${m.oldNorm}/`)) {
                mapped = `${m.newNorm}/${d.slice(m.oldNorm.length + 1)}`;
                break;
              }
            }
            if (mapped !== d) expChanged = true;
            next.add(mapped);
          }
          return expChanged ? next : prev;
        });
      }

      await persistCanvasNow();
    },
    [projectId, persistCanvasNow]
  );

  const remapDiskNodeMetadata = useCallback(
    async (isDir: boolean, oldPath: string, newPath: string) => {
      await remapDiskNodesMetadata([{ isDir, oldPath, newPath }]);
    },
    [remapDiskNodesMetadata]
  );

  const handleDropFileToFolder = useCallback(
    async (srcPath: string, targetDir: string) => {
      const srcParent = dirname(srcPath);
      if (normalizePath(srcParent) === normalizePath(targetDir)) return;
      try {
        const moved = await ipc.fsMove([srcPath], targetDir);
        if (moved[0]) {
          const srcNode = nodesRef.current.find(
            (n) => n.data.filePath && normalizePath(n.data.filePath) === normalizePath(srcPath)
          );
          await remapDiskNodeMetadata(srcNode?.type === "folder", srcPath, moved[0]);
        }
        toast.success(`已将「${basename(srcPath)}」移入「${basename(targetDir)}」`);
        bumpFsTick();
      } catch (e) {
        toast.error(`移动失败: ${String(e)}`);
      }
    },
    [remapDiskNodeMetadata, bumpFsTick]
  );

  const handleCreateFileInDir = useCallback((dirPath: string) => {
    setDiskPromptVal("新建笔记.md");
    setDiskPrompt({ kind: "mkfile", parentDir: dirPath, title: `在「${basename(dirPath)}」新建文件` });
  }, []);

  const handleArchiveEntry = useCallback(
    (entry: FsEntry) => {
      setArchiveTarget({
        projectId,
        projectName,
        sourcePath: entry.path,
        sourceName: entry.name,
        isDir: entry.isDir,
      });
    },
    [projectId, projectName]
  );

  const handleBatchDelete = useCallback(
    async (diskNodes: Node<CanvasNodeData>[], noteNodes: Node<CanvasNodeData>[]) => {
      const topLevelDisk = filterTopLevelDiskNodes(diskNodes);
      const topLevelPaths = topLevelDisk
        .map((n) => n.data.filePath)
        .filter((p): p is string => !!p);
      const totalCount = topLevelPaths.length + noteNodes.length;
      if (totalCount === 0) return;

      let msg: string;
      if (topLevelPaths.length === 1 && noteNodes.length === 0) {
        const name = topLevelDisk[0].data.title || basename(topLevelPaths[0]);
        msg = `确认将「${name}」移入系统回收站吗？`;
      } else if (topLevelPaths.length > 0 && noteNodes.length > 0) {
        msg = `确认将选中的 ${topLevelPaths.length} 个目录/文件移入系统回收站，并删除 ${noteNodes.length} 张便签吗？`;
      } else if (topLevelPaths.length > 0) {
        msg = `确认将选中的 ${topLevelPaths.length} 个目录/文件移入系统回收站吗？`;
      } else {
        msg = `确认删除选中的 ${noteNodes.length} 张便签吗？（仅影响 Deskflow 展示）`;
      }

      if (!window.confirm(msg)) return;
      try {
        if (topLevelPaths.length > 0) {
          await ipc.fsTrash(topLevelPaths, false);
        }
        if (noteNodes.length > 0) {
          for (const n of noteNodes) deleteNodeById(n.id);
          await persistCanvasNow();
        }
        toast.success(
          topLevelPaths.length > 0
            ? noteNodes.length > 0
              ? `已将 ${topLevelPaths.length} 项移入回收站，并删除 ${noteNodes.length} 张便签`
              : topLevelPaths.length === 1
              ? "已移入系统回收站"
              : `已将 ${topLevelPaths.length} 项移入系统回收站`
            : `已删除 ${noteNodes.length} 张便签`
        );
        if (topLevelPaths.length > 0) bumpFsTick();
      } catch (e) {
        toast.error(String(e));
      }
    },
    [deleteNodeById, persistCanvasNow, bumpFsTick]
  );

  const handleDeleteEntry = useCallback(
    async (entry: FsEntry) => {
      if (!window.confirm(`确认将「${entry.name}」移入系统回收站吗？`)) return;
      try {
        await ipc.fsTrash([entry.path], false);
        toast.success("已移入系统回收站");
        bumpFsTick();
      } catch (e) {
        toast.error(String(e));
      }
    },
    [bumpFsTick]
  );

  // Build live Mind-Map tree whenever project / root / expandedDirs / fsTick change
  const buildMindMap = useCallback(
    async (isCancelled: () => boolean, forceRelayout = false) => {
      void showHidden;
      void rules;
      const myHydrateGen = ++hydrateGenRef.current;
      if (hydrateTimerRef.current !== null) {
        window.clearTimeout(hydrateTimerRef.current);
        hydrateTimerRef.current = null;
      }
      resetCtrlDragState(false);
      await flushPendingSave();
      if (isCancelled()) return;
      const fitKey = `${projectId}::${activeRoot}`;
      if (didInitialFitRef.current !== fitKey) {
        setViewportReady(false);
      }
      hydratingRef.current = true;
      try {
        const listDirSafe = async (dir: string): Promise<FsEntry[]> => {
          const raw = await ipc.fsListDir(dir, true).catch(() => [] as FsEntry[]);
          const filtered = raw.filter((e) => !isHiddenByRule(e.name, e.ext, e.isHidden));
          if (sortMode === "time") {
            return [...filtered].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0));
          }
          return [...filtered].sort((a, b) => {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return a.name.localeCompare(b.name, "zh-Hans-CN");
          });
        };

        const [snap, rootEntries] = await Promise.all([
          ipc.canvasLoad(projectId),
          activeRoot ? listDirSafe(activeRoot) : Promise.resolve([] as FsEntry[]),
        ]);
        if (isCancelled()) return;

        const savedMap = new Map<string, SavedNodeMeta>();
        const nextSavedNodes = new Map<string, SaveCanvasNodeInput>();
        for (const n of snap.nodes) {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(n.dataJson);
          } catch {
            parsed = {};
          }
          savedMap.set(n.id, {
            id: n.id,
            kind: n.kind,
            x: n.x,
            y: n.y,
            width: n.width,
            height: n.height,
            data: parsed,
            zIndex: n.zIndex,
          });
          if (!n.id.startsWith("root:") && !n.id.startsWith("info:") && !n.id.startsWith("prompt:")) {
            nextSavedNodes.set(n.id, {
              id: n.id,
              kind: n.kind,
              x: n.x,
              y: n.y,
              width: n.width ?? undefined,
              height: n.height ?? undefined,
              dataJson: n.dataJson,
              parentGroupId: n.parentGroupId ?? undefined,
              zIndex: n.zIndex,
            });
          }
        }
        savedNodesMapRef.current = nextSavedNodes;

        const nextSavedEdges = new Map<string, SaveCanvasEdgeInput>();
        for (const e of snap.edges) {
          if (!e.id.startsWith("e:")) {
            nextSavedEdges.set(e.id, {
              id: e.id,
              sourceId: e.sourceId,
              targetId: e.targetId,
              label: e.label,
              styleJson: e.styleJson || "{}",
            });
          }
        }
        savedEdgesMapRef.current = nextSavedEdges;

        const common = {
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
          onToggleExpand: handleToggleExpand,
          onCreateFileInDir: handleCreateFileInDir,
          onOpenInList: stableOpenInList,
          onArchiveEntry: handleArchiveEntry,
          onDeleteEntry: handleDeleteEntry,
          onAddNoteBesideNode: (nid: string) => addNoteBesideNodeByIdRef.current(nid),
          onDropFileToFolder: handleDropFileToFolder,
          onBindLocation: stableBindLocation,
          onPreviewNode: handlePreviewNode,
          onEditProject: stableEditProject,
          onOpenArchives: stableOpenArchives,
          onOpenTodos: stableOpenTodos,
        };

        const rootId = "root:project";
        const rootNode: Node<CanvasNodeData> = {
          id: rootId,
          type: "root",
          deletable: false,
          selectable: false,
          position: { x: 0, y: 0 },
          data: {
            title: projectRef.current.name,
            progress: projectRef.current.progress,
            childCount: 0,
            isDiskSynced: true,
            ...common,
          },
        };

        const collectedNodes: Node<CanvasNodeData>[] = [];
        const collectedEdges: Edge<CanvasEdgeData>[] = [];
        const nextDirMap = new Map<string, FsEntry[]>();
        const legacyRemap = new Map<string, string>();
        const estHeightMap = new Map<string, number>();

        const rootTree: TreeItem = {
          id: rootId,
          height: 92,
          node: rootNode,
          children: [],
        };
        estHeightMap.set(rootId, 92);

        if (!activeRoot) {
          const bindId = "prompt:bind";
          const bindNode: Node<CanvasNodeData> = {
            id: bindId,
            type: "bindPrompt",
            deletable: false,
            selectable: false,
            position: { x: 0, y: 0 },
            data: { isDiskSynced: true, ...common },
          };
          rootTree.children.push({ id: bindId, height: 112, node: bindNode, children: [] });
          estHeightMap.set(bindId, 112);
          collectedNodes.push(bindNode);
          collectedEdges.push({
            id: `e:${rootId}->${bindId}`,
            source: rootId,
            sourceHandle: "r",
            target: bindId,
            type: "mind",
          });
          setOutlineEntries([]);
        } else {
          const buildChildren = async (
            parentId: string,
            dirPath: string,
            depth: number,
            ancestors: Set<string>,
            preloaded?: FsEntry[]
          ): Promise<{
            items: TreeItem[];
            nodes: Node<CanvasNodeData>[];
            edges: Edge<CanvasEdgeData>[];
          }> => {
            if (depth > MAX_MANUAL_DEPTH) return { items: [], nodes: [], edges: [] };
            const normDir = normalizePath(dirPath);
            if (ancestors.has(normDir)) return { items: [], nodes: [], edges: [] };
            const nextAncestors = new Set(ancestors);
            nextAncestors.add(normDir);

            const rawItems = (preloaded ?? (await listDirSafe(dirPath))).slice(0, PER_FOLDER_LIMIT);
            // Always float pinned items to the top while preserving selected name/time order
            const items = [...rawItems].sort((a, b) => {
              const sa = savedMap.get(scopedDiskId(projectId, a.isDir, a.path)) ?? savedMap.get(legacyDiskId(a.isDir, a.path));
              const sb = savedMap.get(scopedDiskId(projectId, b.isDir, b.path)) ?? savedMap.get(legacyDiskId(b.isDir, b.path));
              const pa = sa?.data.pinned === true ? 1 : 0;
              const pb = sb?.data.pinned === true ? 1 : 0;
              return pb - pa;
            });
            nextDirMap.set(normDir, items);
            if (depth === 0 && !isCancelled()) setOutlineEntries(items);

            // Fetch all sibling subdirectories in parallel (bounded concurrency)
            const dirEntries = items.filter((e) => e.isDir);
            const subItemsMap = new Map<string, FsEntry[]>();
            let cursor = 0;
            const workers = Array.from({ length: Math.min(6, dirEntries.length) }, async () => {
              while (!isCancelled() && cursor < dirEntries.length) {
                const entry = dirEntries[cursor++];
                const normSub = normalizePath(entry.path);
                const subItems = (await listDirSafe(entry.path)).slice(0, PER_FOLDER_LIMIT);
                if (isCancelled()) return;
                subItemsMap.set(normSub, subItems);
                nextDirMap.set(normSub, subItems);
              }
            });
            await Promise.all(workers);
            if (isCancelled()) return { items: [], nodes: [], edges: [] };

            // Recurse into all expanded sibling subdirectories in parallel
            const expandedResults = new Map<
              string,
              { items: TreeItem[]; nodes: Node<CanvasNodeData>[]; edges: Edge<CanvasEdgeData>[] }
            >();
            await Promise.all(
              dirEntries
                .filter((e) => expandedDirs.has(normalizePath(e.path)))
                .map(async (entry) => {
                  const normSub = normalizePath(entry.path);
                  const nid = scopedDiskId(projectId, true, entry.path);
                  const childRes = await buildChildren(
                    nid,
                    entry.path,
                    depth + 1,
                    nextAncestors,
                    subItemsMap.get(normSub) ?? []
                  );
                  expandedResults.set(normSub, childRes);
                })
            );
            if (isCancelled()) return { items: [], nodes: [], edges: [] };

            // Assemble nodes, edges & tree items in deterministic sorted order
            const branchItems: TreeItem[] = [];
            const branchNodes: Node<CanvasNodeData>[] = [];
            const branchEdges: Edge<CanvasEdgeData>[] = [];
            for (let i = 0; i < items.length; i++) {
              const entry = items[i];
              if (entry.isDir) {
                const normSub = normalizePath(entry.path);
                const nid = scopedDiskId(projectId, true, entry.path);
                const legacyId = legacyDiskId(true, entry.path);
                const saved = savedMap.get(nid) ?? savedMap.get(legacyId);
                if (!savedMap.has(nid) && savedMap.has(legacyId)) {
                  legacyRemap.set(legacyId, nid);
                }
                const subItems = subItemsMap.get(normSub) ?? [];
                const isExp = expandedDirs.has(normSub);
                const tintIdx =
                  typeof saved?.data.tintIdx === "number"
                    ? saved.data.tintIdx
                    : (depth + i) % PASTEL_TINTS.length;
                const pinned = saved?.data.pinned === true;
                const nodeNote = typeof saved?.data.nodeNote === "string" ? saved.data.nodeNote : "";
                const hasRecent =
                  isRecentlyModified(entry.modified) ||
                  subItems.some((c) => isRecentlyModified(c.modified));
                const subDirsCount = subItems.filter((c) => c.isDir).length;
                const subFilesCount = subItems.length - subDirsCount;
                const childSummaryParts: string[] = [];
                if (subDirsCount > 0) childSummaryParts.push(`文件夹 ${subDirsCount}`);
                if (subFilesCount > 0) childSummaryParts.push(`文件 ${subFilesCount}`);

                const node: Node<CanvasNodeData> = {
                  id: nid,
                  type: "folder",
                  deletable: false,
                  position: { x: 0, y: 0 },
                  data: {
                    title: entry.name,
                    filePath: entry.path,
                    modified: entry.modified,
                    tintIdx,
                    pinned,
                    nodeNote,
                    childCount: subItems.length,
                    childSummary: childSummaryParts.join(" · "),
                    expanded: isExp,
                    previewItems: subItems.slice(0, 3),
                    hasRecent,
                    isDiskSynced: true,
                    ...common,
                  },
                };
                branchNodes.push(node);
                branchEdges.push({
                  id: `e:${parentId}->${nid}`,
                  source: parentId,
                  sourceHandle: parentId === rootId ? "r" : undefined,
                  target: nid,
                  type: "mind",
                });

                const subRes = isExp ? expandedResults.get(normSub) : undefined;
                if (subRes) {
                  branchNodes.push(...subRes.nodes);
                  branchEdges.push(...subRes.edges);
                }
                const estHeight =
                  (!isExp && subItems.length > 0 ? 58 + Math.min(subItems.length, 3) * 24 + 14 : 60) +
                  (nodeNote ? 22 : 0);
                estHeightMap.set(nid, estHeight);
                branchItems.push({
                  id: nid,
                  height: estHeight,
                  node,
                  children: subRes?.items ?? [],
                });
              } else {
                const nid = scopedDiskId(projectId, false, entry.path);
                const legacyId = legacyDiskId(false, entry.path);
                const saved = savedMap.get(nid) ?? savedMap.get(legacyId);
                if (!savedMap.has(nid) && savedMap.has(legacyId)) {
                  legacyRemap.set(legacyId, nid);
                }
                const pinned = saved?.data.pinned === true;
                const nodeNote = typeof saved?.data.nodeNote === "string" ? saved.data.nodeNote : "";
                const isImg = isPreviewableImageExt(entry.ext);
                const node: Node<CanvasNodeData> = {
                  id: nid,
                  type: "file",
                  deletable: false,
                  position: { x: 0, y: 0 },
                  data: {
                    title: entry.name,
                    filePath: entry.path,
                    ext: entry.ext,
                    size: entry.size,
                    modified: entry.modified,
                    pinned,
                    nodeNote,
                    isDiskSynced: true,
                    ...common,
                  },
                };
                branchNodes.push(node);
                branchEdges.push({
                  id: `e:${parentId}->${nid}`,
                  source: parentId,
                  sourceHandle: parentId === rootId ? "r" : undefined,
                  target: nid,
                  type: "mind",
                });
                const estHeight = (isImg ? 152 : 56) + (nodeNote ? 22 : 0);
                estHeightMap.set(nid, estHeight);
                branchItems.push({
                  id: nid,
                  height: estHeight,
                  node,
                  children: [],
                });
              }
            }
            return { items: branchItems, nodes: branchNodes, edges: branchEdges };
          };

          const builtRoot = await buildChildren(rootId, activeRoot, 0, new Set(), rootEntries);
          rootTree.children = builtRoot.items;
          collectedNodes.push(...builtRoot.nodes);
          collectedEdges.push(...builtRoot.edges);
          rootNode.data.childCount = rootTree.children.length;
        }

        if (isCancelled()) return;
        setDirChildrenMap(nextDirMap);

        const autoPos = new Map<string, { x: number; y: number }>();
        assignTreePositions(rootTree, 80, 60, autoPos);

        // Attach ProjectInfoNode vertically centered to the LEFT of ProjectRootNode
        const infoNodes: Node<CanvasNodeData>[] = [];
        const rootPos = autoPos.get(rootId) ?? { x: 80, y: 60 };
        const infoId = "info:project";
        const hasTags = safeJsonParse<string[]>(projectRef.current.tagsJson, []).length > 0;
        const estInfoH = hasTags ? 194 : 168;
        estHeightMap.set(infoId, estInfoH);
        infoNodes.push({
          id: infoId,
          type: "projectInfo",
          deletable: false,
          draggable: false,
          selectable: false,
          hidden: !showProjectInfoRef.current,
          position: { x: rootPos.x - 264 - GAP_X, y: rootPos.y + Math.round((92 - estInfoH) / 2) },
          data: {
            title: "项目信息",
            project: projectRef.current,
            projectArchiveCount: projectArchiveCountRef.current,
            projectTodoCount: projectTodoCountRef.current,
            locationCount: locationCountRef.current,
            isDiskSynced: true,
            ...common,
          },
        });
        collectedEdges.push({
          id: `e:${rootId}->${infoId}`,
          source: rootId,
          sourceHandle: "l",
          target: infoId,
          targetHandle: "r",
          hidden: !showProjectInfoRef.current,
          type: "mind",
        });

        const positionedDiskNodes = [...infoNodes, rootNode, ...collectedNodes].map((n) => ({
          ...n,
          position: autoPos.get(n.id) ?? n.position,
        }));

        // Preserve manual Deskflow-only notes (skip legacy link cards)
        const manualNodes: Node<CanvasNodeData>[] = [];
        for (const n of savedMap.values()) {
          if (
            n.id.startsWith("dir:") ||
            n.id.startsWith("file:") ||
            n.id.startsWith("root:") ||
            n.id.startsWith("info:") ||
            n.id.startsWith("prompt:") ||
            n.kind === "link"
          ) {
            continue;
          }
          manualNodes.push({
            id: n.id,
            type: "note",
            position: { x: n.x, y: n.y },
            zIndex: 3,
            data: { ...n.data, isDiskSynced: false, ...common },
          });
          estHeightMap.set(n.id, 152);
        }

        const didMigrate = legacyRemap.size > 0;
        if (didMigrate) {
          for (const [legacyId, newId] of legacyRemap) {
            const oldRec = savedNodesMapRef.current.get(legacyId);
            if (oldRec) {
              savedNodesMapRef.current.delete(legacyId);
              savedNodesMapRef.current.set(newId, { ...oldRec, id: newId });
            }
          }
          for (const [eid, edge] of savedEdgesMapRef.current) {
            const nextSrc = legacyRemap.get(edge.sourceId) ?? edge.sourceId;
            const nextTgt = legacyRemap.get(edge.targetId) ?? edge.targetId;
            if (nextSrc !== edge.sourceId || nextTgt !== edge.targetId) {
              savedEdgesMapRef.current.set(eid, { ...edge, sourceId: nextSrc, targetId: nextTgt });
            }
          }
        }

        const allNodes = [...positionedDiskNodes, ...manualNodes];
        const validIds = new Set(allNodes.map((n) => n.id));
        const manualEdges: Edge<CanvasEdgeData>[] = snap.edges
          .filter((e) => !e.id.startsWith("e:"))
          .map((e) => {
            const srcId = legacyRemap.get(e.sourceId) ?? e.sourceId;
            const tgtId = legacyRemap.get(e.targetId) ?? e.targetId;
            return { ...e, sourceId: srcId, targetId: tgtId };
          })
          .filter((e) => validIds.has(e.sourceId) && validIds.has(e.targetId))
          .map((e) => {
            const parsedStyle = safeJsonParse<CSSProperties>(e.styleJson || "{}", {});
            return {
              id: e.id,
              source: e.sourceId,
              sourceHandle: e.sourceId === "root:project" ? "r" : undefined,
              target: e.targetId,
              type: "mind",
              label: e.label,
              style: Object.keys(parsedStyle).length > 0 ? parsedStyle : undefined,
              data: { label: e.label, onRename: renameEdgeById },
            };
          });

        setNodes(allNodes);
        setEdges([...collectedEdges, ...manualEdges]);
        setLoaded(true);

        if (forceRelayout || didInitialFitRef.current !== fitKey) {
          didInitialFitRef.current = fitKey;
          if (rafReadyRef.current !== null) {
            window.cancelAnimationFrame(rafReadyRef.current);
            rafReadyRef.current = null;
          }
          const widthOf = (t?: string) =>
            t === "root"
              ? 228
              : t === "projectInfo"
              ? 264
              : t === "bindPrompt"
              ? 216
              : t === "folder"
              ? 240
              : t === "note"
              ? 189
              : 196;
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const n of allNodes) {
            if (n.hidden) continue;
            const w = widthOf(n.type);
            const h = estHeightMap.get(n.id) ?? 72;
            if (n.position.x < minX) minX = n.position.x;
            if (n.position.y < minY) minY = n.position.y;
            if (n.position.x + w > maxX) maxX = n.position.x + w;
            if (n.position.y + h > maxY) maxY = n.position.y + h;
          }
          const cw = containerRef.current?.clientWidth ?? 0;
          const ch = containerRef.current?.clientHeight ?? 0;
          if (revealFallbackRef.current !== null) {
            window.clearTimeout(revealFallbackRef.current);
            revealFallbackRef.current = null;
          }
          revealFallbackRef.current = window.setTimeout(() => {
            revealFallbackRef.current = null;
            if (!isCancelled()) setViewportReady(true);
          }, 450);
          if (cw >= 120 && ch >= 120 && Number.isFinite(minX)) {
            const outlineOffset = outlineOpenRef.current
              ? cw >= 860
                ? 240
                : cw >= 720
                ? 208
                : 176
              : 0;
            const availW = Math.max(cw - outlineOffset, 220);
            const bw = Math.max(maxX - minX, 1);
            const bh = Math.max(maxY - minY, 1);
            const zoom = Math.min(0.95, Math.max(0.25, Math.min((availW * 0.86) / bw, (ch * 0.78) / bh)));
            const x = outlineOffset + (availW - bw * zoom) / 2 - minX * zoom;
            const y = (ch - bh * zoom) / 2 - minY * zoom;
            setViewport({ x, y, zoom }, { duration: forceRelayout ? 240 : 0 });
            rafReadyRef.current = window.requestAnimationFrame(() => {
              rafReadyRef.current = null;
              if (revealFallbackRef.current !== null) {
                window.clearTimeout(revealFallbackRef.current);
                revealFallbackRef.current = null;
              }
              if (!isCancelled()) setViewportReady(true);
            });
          } else {
            rafReadyRef.current = window.requestAnimationFrame(() => {
              fitView({ padding: 0.24, maxZoom: 0.95, duration: 0 });
              rafReadyRef.current = window.requestAnimationFrame(() => {
                rafReadyRef.current = null;
                if (revealFallbackRef.current !== null) {
                  window.clearTimeout(revealFallbackRef.current);
                  revealFallbackRef.current = null;
                }
                if (!isCancelled()) setViewportReady(true);
              });
            });
          }
        } else {
          setViewportReady(true);
        }
        if (didMigrate && !isCancelled()) {
          nodesRef.current = allNodes;
          edgesRef.current = [...collectedEdges, ...manualEdges];
          loadedRef.current = true;
          hydratingRef.current = false;
          void persistCanvasNow();
        }
      } catch (err) {
        if (!isCancelled()) {
          toast.error(`加载项目导图失败：${String(err)}`);
          setLoaded(true);
          setViewportReady(true);
        }
      } finally {
        if (!isCancelled() && hydrateGenRef.current === myHydrateGen) {
          hydrateTimerRef.current = window.setTimeout(() => {
            hydrateTimerRef.current = null;
            if (hydrateGenRef.current === myHydrateGen) {
              hydratingRef.current = false;
            }
          }, 80);
        }
      }
    },
    [
      projectId,
      activeRoot,
      expandedDirs,
      sortMode,
      showHidden,
      rules,
      isHiddenByRule,
      resetCtrlDragState,
      flushPendingSave,
      persistCanvasNow,
      patchNodeData,
      deleteNodeById,
      handleToggleExpand,
      handleCreateFileInDir,
      stableOpenInList,
      handleArchiveEntry,
      handleDeleteEntry,
      handleDropFileToFolder,
      stableBindLocation,
      stableEditProject,
      stableOpenArchives,
      stableOpenTodos,
      handlePreviewNode,
      renameEdgeById,
      setNodes,
      setEdges,
      fitView,
      setViewport,
    ]
  );

  // Update ProjectRootNode & ProjectInfoNode in-place without triggering a full canvasLoad + fsListDir rebuild
  useEffect(() => {
    setNodes((nds) => {
      let changed = false;
      const next = nds.map((n) => {
        if (n.id === "info:project") {
          const nextHidden = !showProjectInfo;
          if (
            n.hidden === nextHidden &&
            n.data.project === project &&
            n.data.projectArchiveCount === projectArchiveCount &&
            n.data.projectTodoCount === projectTodoCount &&
            n.data.locationCount === locations.length
          ) {
            return n;
          }
          changed = true;
          return {
            ...n,
            hidden: nextHidden,
            data: {
              ...n.data,
              project,
              projectArchiveCount,
              projectTodoCount,
              locationCount: locations.length,
            },
          };
        }
        if (n.id === "root:project") {
          if (n.data.title === projectName && n.data.progress === projectProgress) {
            return n;
          }
          changed = true;
          return {
            ...n,
            data: { ...n.data, title: projectName, progress: projectProgress },
          };
        }
        return n;
      });
      return changed ? next : nds;
    });
    setEdges((eds) => {
      let changed = false;
      const next = eds.map((e) => {
        if (e.id === "e:root:project->info:project") {
          const nextHidden = !showProjectInfo;
          if (e.hidden === nextHidden) return e;
          changed = true;
          return { ...e, hidden: nextHidden };
        }
        return e;
      });
      return changed ? next : eds;
    });
  }, [project, projectName, projectProgress, projectArchiveCount, projectTodoCount, locations.length, showProjectInfo, setNodes, setEdges]);

  // Vertically center ProjectInfoNode against ProjectRootNode once measured heights arrive
  useEffect(() => {
    const rootNode = nodes.find((n) => n.id === "root:project");
    const infoNode = nodes.find((n) => n.id === "info:project");
    if (!rootNode || !infoNode || infoNode.hidden) return;
    const rootH = rootNode.measured?.height;
    const infoH = infoNode.measured?.height;
    if (!rootH || !infoH) return;
    const infoW = infoNode.measured?.width ?? 264;
    const targetX = Math.round(rootNode.position.x - infoW - GAP_X);
    const targetY = Math.round(rootNode.position.y + (rootH - infoH) / 2);
    if (Math.abs(infoNode.position.x - targetX) < 1 && Math.abs(infoNode.position.y - targetY) < 1) {
      return;
    }
    setNodes((nds) =>
      nds.map((n) =>
        n.id === "info:project" ? { ...n, position: { x: targetX, y: targetY } } : n
      )
    );
  }, [nodes, setNodes]);

  const clearSpacePan = useCallback(() => {
    spaceHeldRef.current = false;
    spacePanningRef.current = false;
    spaceDidPanRef.current = false;
    setSpacePanning(false);
  }, []);

  const clearMiddlePan = useCallback(() => {
    if (middlePanningRef.current) {
      middlePanningRef.current = false;
      setMiddlePanning(false);
    }
  }, []);

  // Track Ctrl/Meta modifier state, middle-click hand pan cleanup, and Escape cleanup
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") ctrlHeldRef.current = true;
      if (e.key === "Escape") {
        if (placingNote) {
          setPlacingNote(false);
          return;
        }
        if (dragMoveRef.current) {
          resetCtrlDragState(true);
          return;
        }
        if (
          !renameModal &&
          !noteModal &&
          !diskPrompt &&
          !archiveTarget &&
          batchArchiveTargets.length === 0 &&
          moveTargets.length === 0 &&
          !useUiStore.getState().commandPaletteOpen &&
          !useUiStore.getState().previewTarget &&
          !document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"], [data-preview-drawer="true"]')
        ) {
          setNodes((nds) =>
            nds.some((n) => n.selected) ? nds.map((n) => (n.selected ? { ...n, selected: false } : n)) : nds
          );
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") ctrlHeldRef.current = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) leftMouseDownRef.current = true;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 0) leftMouseDownRef.current = false;
      if (e.button === 1) clearMiddlePan();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (middlePanningRef.current && (e.buttons & 4) === 0) {
        clearMiddlePan();
      }
    };
    const onContextMenu = () => {
      clearMiddlePan();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        ctrlHeldRef.current = false;
        leftMouseDownRef.current = false;
        clearMiddlePan();
        clearSpacePan();
      }
    };
    const onBlur = () => {
      ctrlHeldRef.current = false;
      leftMouseDownRef.current = false;
      clearMiddlePan();
      clearSpacePan();
      if (dragMoveRef.current) resetCtrlDragState(true);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", clearMiddlePan);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", clearMiddlePan);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    placingNote,
    renameModal,
    noteModal,
    diskPrompt,
    archiveTarget,
    batchArchiveTargets.length,
    moveTargets.length,
    resetCtrlDragState,
    clearMiddlePan,
    clearSpacePan,
    setNodes,
  ]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w <= 0) return;
      const prev = prevWidthRef.current;
      prevWidthRef.current = w;
      if (w < 820 && (prev === null || prev >= 820)) {
        setOutlineOpen(false);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const force = forceRelayoutNextRef.current;
    forceRelayoutNextRef.current = false;
    buildMindMap(() => cancelled, force);
    return () => {
      cancelled = true;
      if (rafReadyRef.current !== null) {
        window.cancelAnimationFrame(rafReadyRef.current);
        rafReadyRef.current = null;
      }
      if (revealFallbackRef.current !== null) {
        window.clearTimeout(revealFallbackRef.current);
        revealFallbackRef.current = null;
      }
      if (hydrateTimerRef.current !== null) {
        window.clearTimeout(hydrateTimerRef.current);
        hydrateTimerRef.current = null;
      }
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        persistCanvasNow();
      }
    };
  }, [buildMindMap, fsTick, relayoutTick, persistCanvasNow]);

  // Execute deferred jump once the target node becomes visible in `nodes`
  useEffect(() => {
    const targetId = pendingJumpNodeIdRef.current;
    if (!targetId) return;
    const target = nodes.find((n) => n.id === targetId && !n.hidden);
    if (!target) return;
    pendingJumpNodeIdRef.current = null;
    setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id === targetId })));
    setCenter(target.position.x + 132, target.position.y + 60, { zoom: 1, duration: 350 });
  }, [nodes, setNodes, setCenter]);

  // Unified keyboard shortcuts for selected disk nodes + Space temporary hand pan / Quick Preview
  useEffect(() => {
    const isBlocked = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        tag === "button" ||
        tag === "a" ||
        el?.isContentEditable
      ) {
        return true;
      }
      if (placingNote) return true;
      if (el?.closest('[data-preview-drawer="true"]')) return true;
      if (el && el !== document.body && containerRef.current && !containerRef.current.contains(el)) {
        return true;
      }
      if (
        renameModal ||
        noteModal ||
        diskPrompt ||
        archiveTarget ||
        batchArchiveTargets.length > 0 ||
        moveTargets.length > 0 ||
        useUiStore.getState().commandPaletteOpen ||
        document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"]')
      ) {
        return true;
      }
      return false;
    };

    const onKeyDown = async (e: KeyboardEvent) => {
      if (isBlocked(e)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat && !leftMouseDownRef.current) {
          spaceHeldRef.current = true;
          spaceDidPanRef.current = false;
          if (canvasMouseMode === "select") {
            spacePanningRef.current = true;
            setSpacePanning(true);
          }
        }
        return;
      }

      const selectedDisk = nodesRef.current.filter(
        (n) => n.selected && (n.type === "folder" || n.type === "file") && n.data.filePath
      );
      const selectedNotes = nodesRef.current.filter((n) => n.selected && n.type === "note");
      if (selectedDisk.length === 0) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        await handleBatchDelete(selectedDisk, selectedNotes);
        return;
      }

      if (selectedDisk.length !== 1) return;
      const sel = selectedDisk[0];
      const filePath = sel.data.filePath!;
      const title = sel.data.title || basename(filePath);
      if (e.key === "F2") {
        e.preventDefault();
        setRenameVal(title);
        setRenameModal({ path: filePath, currentName: title });
      } else if (e.key.toLowerCase() === "e") {
        e.preventDefault();
        const curNote = sel.data.nodeNote ?? "";
        setNoteVal(curNote);
        setNoteModal({ nodeId: sel.id, title, value: curNote });
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (sel.type === "folder") handleToggleExpand(filePath);
        else ipc.fsOpen(filePath).catch((err) => toast.error(String(err)));
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !spaceHeldRef.current) return;
      const didPan = spaceDidPanRef.current;
      spaceHeldRef.current = false;
      spaceDidPanRef.current = false;
      spacePanningRef.current = false;
      setSpacePanning(false);

      if (!didPan && !isBlocked(e)) {
        const selectedDisk = nodesRef.current.filter(
          (n) => n.selected && (n.type === "folder" || n.type === "file") && n.data.filePath
        );
        if (selectedDisk.length === 1) {
          const entry = nodeToFsEntry(selectedDisk[0]);
          if (entry) handlePreviewNode(entry);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      if (spaceHeldRef.current || spacePanningRef.current) {
        clearSpacePan();
      }
    };
  }, [
    canvasMouseMode,
    placingNote,
    renameModal,
    noteModal,
    diskPrompt,
    archiveTarget,
    batchArchiveTargets.length,
    moveTargets.length,
    handlePreviewNode,
    handleToggleExpand,
    handleBatchDelete,
    clearSpacePan,
  ]);

  useEffect(() => {
    if (ctxMenu) clearSpacePan();
  }, [ctxMenu, clearSpacePan]);

  // OS Drag-and-drop into activeRoot
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (disposed || !activeRoot) return;
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setDragOverOs(true);
        } else if (event.payload.type === "leave") {
          setDragOverOs(false);
        } else if (event.payload.type === "drop") {
          setDragOverOs(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            try {
              const copied = await ipc.fsCopy(paths, activeRoot);
              toast.success(`已将 ${copied.length} 个文件复制到项目根目录`);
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
  }, [activeRoot, bumpFsTick]);

  // Debounced auto-save for folder tint colors + manual notes/links + manual edges
  useEffect(() => {
    if (!loaded || hydratingRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      persistCanvasNow();
    }, 600);
  }, [nodes, edges, loaded, persistCanvasNow]);

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            type: "mind",
            data: { label: "", onRename: renameEdgeById },
          },
          eds
        )
      );
    },
    [setEdges, renameEdgeById]
  );

  const createNoteAt = useCallback(
    (pos: { x: number; y: number }, anchorNodeId?: string, anchorLabel?: string) => {
      const id = `note-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newNode: Node<CanvasNodeData> = {
        id,
        type: "note",
        position: pos,
        zIndex: 3,
        data: {
          title: anchorLabel ? `${anchorLabel} · 便签` : "新便签",
          text: "",
          color: NOTE_COLORS[0],
          autoFocus: true,
          isDiskSynced: false,
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      };
      const nextNodes = [...nodesRef.current, newNode];
      nodesRef.current = nextNodes;
      setNodes(nextNodes);

      if (anchorNodeId) {
        const edgeId = `note-edge-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const style: CSSProperties = { strokeDasharray: "4 4" };
        const newEdge: Edge<CanvasEdgeData> = {
          id: edgeId,
          source: anchorNodeId,
          sourceHandle: anchorNodeId === "root:project" ? "r" : undefined,
          target: id,
          type: "mind",
          style,
          data: { label: "", onRename: renameEdgeById },
        };
        const nextEdges = [...edgesRef.current, newEdge];
        edgesRef.current = nextEdges;
        setEdges(nextEdges);
        savedEdgesMapRef.current.set(edgeId, {
          id: edgeId,
          sourceId: anchorNodeId,
          targetId: id,
          label: "",
          styleJson: JSON.stringify(style),
        });
      }
      toast.success("已添加便签（仅在 Deskflow 内展示）");
    },
    [projectId, patchNodeData, deleteNodeById, renameEdgeById, setNodes, setEdges]
  );

  const createNoteBesideNode = useCallback(
    (targetNode: Node<CanvasNodeData>) => {
      const nodeW = targetNode.measured?.width ?? (targetNode.type === "root" ? 228 : targetNode.type === "folder" ? 240 : 196);
      const nodeH = targetNode.measured?.height ?? 84;
      const existingAttachedCount = edgesRef.current.filter(
        (e) => e.source === targetNode.id && e.target.startsWith("note-")
      ).length;
      const offsetY = existingAttachedCount * 156;
      const placeBelow = targetNode.type === "root" || !!targetNode.data.expanded;
      const pos = placeBelow
        ? { x: targetNode.position.x + 12, y: targetNode.position.y + nodeH + 20 + offsetY }
        : { x: targetNode.position.x + nodeW + 36, y: targetNode.position.y + offsetY };
      const label = targetNode.data.title || (targetNode.data.filePath ? basename(targetNode.data.filePath) : undefined);
      createNoteAt(pos, targetNode.id, label);
    },
    [createNoteAt]
  );

  addNoteBesideNodeByIdRef.current = (nodeId: string) => {
    const target = nodesRef.current.find((n) => n.id === nodeId);
    if (target) createNoteBesideNode(target);
  };

  const activeRootRef = useRef(activeRoot);
  activeRootRef.current = activeRoot;

  const findCtrlDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      dragged: { nodeId: string; srcPath: string; isDir: boolean }
    ): { id: string; dirPath: string; label: string } | null => {
      const pt = screenToFlowPosition({ x: clientX, y: clientY });
      const normSrc = normalizePath(dragged.srcPath);
      const normSrcParent = normalizePath(dirname(dragged.srcPath));
      const candidates: { id: string; dirPath: string; label: string; x: number; y: number; w: number; h: number }[] = [];
      for (const n of nodesRef.current) {
        if (n.hidden || n.id === dragged.nodeId) continue;
        if (n.type === "folder" && n.data.filePath) {
          candidates.push({
            id: n.id,
            dirPath: n.data.filePath,
            label: n.data.title || basename(n.data.filePath),
            x: n.position.x,
            y: n.position.y,
            w: n.measured?.width ?? 240,
            h: n.measured?.height ?? 80,
          });
        } else if (n.type === "root" && activeRootRef.current) {
          candidates.push({
            id: n.id,
            dirPath: activeRootRef.current,
            label: "项目根目录",
            x: n.position.x,
            y: n.position.y,
            w: n.measured?.width ?? 228,
            h: n.measured?.height ?? 92,
          });
        }
      }
      for (const c of candidates) {
        if (pt.x < c.x || pt.x > c.x + c.w || pt.y < c.y || pt.y > c.y + c.h) continue;
        const normTarget = normalizePath(c.dirPath);
        if (dragged.isDir && (normTarget === normSrc || normTarget.startsWith(`${normSrc}/`))) {
          continue;
        }
        if (normTarget === normSrcParent) continue;
        return { id: c.id, dirPath: c.dirPath, label: c.label };
      }
      return null;
    },
    [screenToFlowPosition]
  );

  const handleNodeDragStart = useCallback(
    (event: React.MouseEvent | MouseEvent | TouchEvent, node: Node<CanvasNodeData>) => {
      const hasMod = ("ctrlKey" in event && (event.ctrlKey || event.metaKey)) || ctrlHeldRef.current;
      if (!hasMod || (node.type !== "folder" && node.type !== "file") || !node.data.filePath) {
        dragMoveRef.current = null;
        return;
      }
      const srcName = node.data.title || basename(node.data.filePath);
      dragMoveRef.current = {
        nodeId: node.id,
        srcPath: node.data.filePath,
        srcName,
        isDir: node.type === "folder",
        origPos: { x: node.position.x, y: node.position.y },
      };
      ctrlDropTargetIdRef.current = null;
      setCtrlDropTargetId(null);
      setCtrlDragLabel(`拖到目标文件夹以移动「${srcName}」`);
    },
    []
  );

  const handleNodeDrag = useCallback(
    (event: React.MouseEvent | MouseEvent | TouchEvent, node: Node<CanvasNodeData>) => {
      const dragInfo = dragMoveRef.current;
      if (!dragInfo || dragInfo.nodeId !== node.id) return;
      const clientX =
        "clientX" in event ? event.clientX : event.touches?.[0]?.clientX ?? 0;
      const clientY =
        "clientY" in event ? event.clientY : event.touches?.[0]?.clientY ?? 0;
      const hit = findCtrlDropTarget(clientX, clientY, dragInfo);
      const nextId = hit?.id ?? null;
      if (ctrlDropTargetIdRef.current !== nextId) {
        ctrlDropTargetIdRef.current = nextId;
        setCtrlDropTargetId(nextId);
      }
      setCtrlDragLabel(
        hit
          ? `松开移入「${hit.label}」`
          : `拖到目标文件夹以移动「${dragInfo.srcName}」`
      );
    },
    [findCtrlDropTarget]
  );

  const handleNodeDragStop = useCallback(
    async (_event: React.MouseEvent | MouseEvent | TouchEvent, node: Node<CanvasNodeData>) => {
      const dragInfo = dragMoveRef.current;
      if (!dragInfo || dragInfo.nodeId !== node.id) return;
      const targetId = ctrlDropTargetIdRef.current;
      dragMoveRef.current = null;
      ctrlDropTargetIdRef.current = null;
      setCtrlDropTargetId(null);
      setCtrlDragLabel(null);

      // Snap dragged node back to tree layout position immediately
      setNodes((nds) =>
        nds.map((n) => (n.id === node.id ? { ...n, position: dragInfo.origPos } : n))
      );

      if (!targetId) return;
      const targetNode = nodesRef.current.find((n) => n.id === targetId);
      const targetDir =
        targetNode?.type === "root" ? activeRootRef.current : targetNode?.data.filePath;
      const targetLabel =
        targetNode?.type === "root"
          ? "项目根目录"
          : targetNode?.data.title || (targetDir ? basename(targetDir) : "");
      if (!targetDir) return;
      try {
        const moved = await ipc.fsMove([dragInfo.srcPath], targetDir);
        if (moved[0]) {
          await remapDiskNodeMetadata(dragInfo.isDir, dragInfo.srcPath, moved[0]);
        }
        toast.success(`已将「${dragInfo.srcName}」移入「${targetLabel}」`);
        bumpFsTick();
      } catch (e) {
        toast.error(`移动失败：${String(e)}`);
      }
    },
    [setNodes, remapDiskNodeMetadata, bumpFsTick]
  );

  const expandAll = async () => {
    const startRoot = activeRoot;
    if (!startRoot) return;
    const maxFolders = 60;
    const allDirs = new Set<string>();
    const visited = new Set<string>();
    let truncated = false;
    const walk = async (dir: string, depth: number) => {
      if (depth > 5 || allDirs.size >= maxFolders || activeRootRef.current !== startRoot) {
        if (allDirs.size >= maxFolders) truncated = true;
        return;
      }
      const norm = normalizePath(dir);
      if (visited.has(norm)) return;
      visited.add(norm);
      const raw = await ipc.fsListDir(dir, true).catch(() => [] as FsEntry[]);
      const dirs = raw.filter((e) => e.isDir && !isHiddenByRule(e.name, e.ext, e.isHidden));
      for (const d of dirs) {
        if (allDirs.size >= maxFolders) {
          truncated = true;
          return;
        }
        allDirs.add(normalizePath(d.path));
        if (depth < 5) await walk(d.path, depth + 1);
      }
    };
    await walk(startRoot, 0);
    if (activeRootRef.current !== startRoot) return;
    setExpandedDirs(allDirs);
    if (truncated) {
      toast.info(`已自动展开前 ${maxFolders} 个文件夹，更深或更多目录可手动点「+」继续展开`);
    }
  };

  const collapseAll = () => setExpandedDirs(new Set());

  const submitDiskPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diskPrompt || !diskPromptVal.trim()) return;
    try {
      if (diskPrompt.kind === "mkdir") {
        await ipc.fsCreateDir(diskPrompt.parentDir, diskPromptVal.trim());
        toast.success(`已新建文件夹「${diskPromptVal.trim()}」`);
      } else {
        await ipc.fsCreateFile(diskPrompt.parentDir, diskPromptVal.trim(), "");
        toast.success(`已新建文件「${diskPromptVal.trim()}」`);
      }
      setDiskPrompt(null);
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const locateMatches = useMemo(() => {
    const q = locateQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => String(n.data.title ?? "").toLowerCase().includes(q))
      .slice(0, 8);
  }, [nodes, locateQuery]);

  const jumpToNode = (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId);
    if (!target) return;
    setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id === nodeId })));
    setCenter(target.position.x + 120, target.position.y + 40, { zoom: 1, duration: 350 });
    setLocateOpen(false);
    setLocateQuery("");
  };

  const renderOutlineTree = (
    entries: FsEntry[],
    depth = 0,
    ancestors: Set<string> = new Set()
  ): React.ReactNode =>
    entries.map((entry) => {
      const norm = normalizePath(entry.path);
      const nid = scopedDiskId(projectId, entry.isDir, entry.path);
      const isExp = entry.isDir && expandedDirs.has(norm) && !ancestors.has(norm);
      const children = entry.isDir ? dirChildrenMap.get(norm) ?? [] : [];
      const nextAnc = isExp ? new Set([...ancestors, norm]) : ancestors;
      return (
        <div key={entry.path}>
          <div
            style={{ paddingLeft: 6 + depth * 12 }}
            className="flex items-center gap-1 rounded-lg pr-1.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {entry.isDir ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleExpand(entry.path);
                }}
                className="flex size-4 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] cursor-pointer"
                title={isExp ? "收起" : "展开"}
              >
                {isExp ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              </button>
            ) : (
              <span className="size-4 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => jumpToNode(nid)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
            >
              <FileThumb
                path={entry.path}
                ext={entry.ext}
                isDir={entry.isDir}
                className="size-3.5 shrink-0 overflow-hidden rounded-xs"
                iconClassName="size-3"
              />
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              {entry.isDir && children.length > 0 && (
                <span className="shrink-0 tabular-nums text-[10px] text-[var(--text-muted)]">
                  {children.length}
                </span>
              )}
            </button>
          </div>
          {isExp && children.length > 0 && renderOutlineTree(children, depth + 1, nextAnc)}
        </div>
      );
    });

  const expandSubtree = async (rootDir: string) => {
    const startRoot = activeRootRef.current;
    const myGen = ++expandSubtreeGenRef.current;
    const maxFolders = 40;
    const toAdd = new Set<string>([normalizePath(rootDir)]);
    const visited = new Set<string>();
    let truncated = false;
    const walk = async (dir: string, depth: number) => {
      if (
        depth > 4 ||
        toAdd.size >= maxFolders ||
        expandSubtreeGenRef.current !== myGen ||
        activeRootRef.current !== startRoot
      ) {
        if (toAdd.size >= maxFolders) truncated = true;
        return;
      }
      const norm = normalizePath(dir);
      if (visited.has(norm)) return;
      visited.add(norm);
      const raw = await ipc.fsListDir(dir, true).catch(() => [] as FsEntry[]);
      if (expandSubtreeGenRef.current !== myGen || activeRootRef.current !== startRoot) return;
      const dirs = raw.filter((e) => e.isDir && !isHiddenByRule(e.name, e.ext, e.isHidden));
      for (const d of dirs) {
        if (toAdd.size >= maxFolders) {
          truncated = true;
          return;
        }
        toAdd.add(normalizePath(d.path));
        if (depth < 4) await walk(d.path, depth + 1);
      }
    };
    await walk(rootDir, 0);
    if (expandSubtreeGenRef.current !== myGen || activeRootRef.current !== startRoot) return;
    setExpandedDirs((prev) => new Set([...prev, ...toAdd]));
    if (truncated) {
      toast.info(`已展开前 ${maxFolders} 个子目录，更深分支可继续手动点「+」展开`);
    }
  };

  const handleNodeContextMenu = (event: React.MouseEvent, node: Node<CanvasNodeData>) => {
    if (node.selected) {
      const selectedActionable = nodesRef.current.filter(
        (n) => n.selected && (n.type === "folder" || n.type === "file" || n.type === "note")
      );
      if (selectedActionable.length >= 2) {
        event.preventDefault();
        event.stopPropagation();
        setCtxMenu({
          x: event.clientX,
          y: event.clientY,
          kind: "batch",
          batchNodes: selectedActionable,
        });
        return;
      }
    }

    if (node.type !== "folder" && node.type !== "file") {
      if (
        (node.type === "root" || node.type === "projectInfo" || node.type === "note") &&
        !(event.target as HTMLElement | null)?.closest("input, textarea")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const entry = nodeToFsEntry(node);
    if (!entry) return;
    if (!node.selected) {
      setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id === node.id })));
    }
    setCtxMenu({
      x: event.clientX,
      y: event.clientY,
      kind: node.type,
      nodeId: node.id,
      entry,
      tintIdx: node.data.tintIdx ?? 0,
      pinned: !!node.data.pinned,
      nodeNote: node.data.nodeNote ?? "",
      expanded: !!node.data.expanded,
    });
  };

  const handleSelectionContextMenu = (
    event: React.MouseEvent,
    selectedNodes: Node<CanvasNodeData>[]
  ) => {
    const actionable = selectedNodes.filter(
      (n) => n.type === "folder" || n.type === "file" || n.type === "note"
    );
    if (actionable.length >= 2) {
      event.preventDefault();
      event.stopPropagation();
      setCtxMenu({
        x: event.clientX,
        y: event.clientY,
        kind: "batch",
        batchNodes: actionable,
      });
    } else if (actionable.length === 1 && (actionable[0].type === "folder" || actionable[0].type === "file")) {
      event.preventDefault();
      event.stopPropagation();
      handleNodeContextMenu(event, actionable[0]);
    }
  };

  const handlePaneContextMenu = (event: React.MouseEvent | MouseEvent) => {
    event.preventDefault();
    setCtxMenu({
      x: event.clientX,
      y: event.clientY,
      kind: "pane",
    });
  };

  const submitRenameModal = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!renameModal || !renameVal.trim()) return;
    if (renameVal.trim() === renameModal.currentName) {
      setRenameModal(null);
      return;
    }
    try {
      const renamed = await ipc.fsRename(renameModal.path, renameVal.trim());
      await remapDiskNodeMetadata(renamed.isDir, renameModal.path, renamed.path);
      toast.success(`已重命名为「${renameVal.trim()}」`);
      setRenameModal(null);
      bumpFsTick();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const submitNoteModal = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!noteModal) return;
    patchNodeData(noteModal.nodeId, { nodeNote: noteVal.trim() });
    setNoteModal(null);
    toast.success("节点备注已保存");
  };

  const buildCanvasMenuItems = (): ContextMenuItem[] => {
    if (!ctxMenu) return [];
    if (ctxMenu.kind === "batch") {
      const batchNodes = ctxMenu.batchNodes ?? [];
      const folderNodes = batchNodes.filter((n) => n.type === "folder" && n.data.filePath);
      const diskNodes = batchNodes.filter(
        (n) => (n.type === "folder" || n.type === "file") && n.data.filePath
      );
      const noteNodes = batchNodes.filter((n) => n.type === "note");
      const topLevelDisk = filterTopLevelDiskNodes(diskNodes);
      const fileNodes = diskNodes.filter((n) => n.type === "file");

      const parts: string[] = [];
      if (folderNodes.length > 0) parts.push(`${folderNodes.length} 目录`);
      if (fileNodes.length > 0) parts.push(`${fileNodes.length} 文件`);
      if (noteNodes.length > 0) parts.push(`${noteNodes.length} 便签`);

      const items: ContextMenuItem[] = [
        {
          label: `已框选 ${batchNodes.length} 项${parts.length ? `（${parts.join(" · ")}）` : ""}`,
          disabled: true,
          onClick: () => {},
        },
      ];

      if (folderNodes.length > 0) {
        items.push(
          {
            label: `展开选中的 ${folderNodes.length} 个目录`,
            icon: <UnfoldVertical className="size-3.5" />,
            dividerBefore: true,
            onClick: () => {
              setExpandedDirs((prev) => {
                const next = new Set(prev);
                for (const fn of folderNodes) {
                  if (fn.data.filePath) next.add(normalizePath(fn.data.filePath));
                }
                return next;
              });
            },
          },
          {
            label: `收起选中的 ${folderNodes.length} 个目录`,
            icon: <FoldVertical className="size-3.5" />,
            onClick: () => {
              setExpandedDirs((prev) => {
                const next = new Set(prev);
                for (const fn of folderNodes) {
                  if (fn.data.filePath) next.delete(normalizePath(fn.data.filePath));
                }
                return next;
              });
            },
          }
        );
      }

      if (diskNodes.length > 0) {
        const allPinned = diskNodes.every((n) => !!n.data.pinned);
        items.push({
          label: allPinned ? `批量取消置顶（${diskNodes.length} 项）` : `批量置顶（${diskNodes.length} 项）`,
          icon: <Pin className="size-3.5" />,
          dividerBefore: true,
          onClick: async () => {
            const nextPinned = !allPinned;
            for (const dn of diskNodes) patchNodeData(dn.id, { pinned: nextPinned });
            toast.success(nextPinned ? `已置顶 ${diskNodes.length} 个节点` : `已取消置顶 ${diskNodes.length} 个节点`);
            await persistCanvasNow();
            setRelayoutTick((t) => t + 1);
          },
        });

        if (folderNodes.length > 0) {
          items.push({
            label: `批量切换色调（${folderNodes.length} 个目录）`,
            icon: <Palette className="size-3.5" />,
            onClick: async () => {
              const nextTint = ((folderNodes[0].data.tintIdx ?? 0) + 1) % PASTEL_TINTS.length;
              for (const fn of folderNodes) patchNodeData(fn.id, { tintIdx: nextTint });
              await persistCanvasNow();
            },
          });
        }

        const diskEntries = diskNodes
          .map((n) => nodeToFsEntry(n))
          .filter((e): e is FsEntry => e !== null);

        items.push(
          {
            label: `批量归档索引（${diskEntries.length} 项）…`,
            icon: <Archive className="size-3.5 text-[var(--accent)]" />,
            onClick: () => {
              setBatchArchiveNote("");
              setBatchArchiveTags("");
              setBatchArchiveTargets(diskEntries);
            },
          },
          {
            label: `创建关联待办（含 ${diskEntries.length} 项）`,
            icon: <CheckSquare className="size-3.5 text-emerald-500" />,
            onClick: async () => {
              try {
                const filePaths = diskEntries.filter((e) => !e.isDir).map((e) => e.path);
                const dirNames = diskEntries.filter((e) => e.isDir).map((e) => e.name);
                const note =
                  dirNames.length > 0 ? `关联目录：${dirNames.join("、")}` : undefined;
                await createTodo({
                  title: `批量跟进 ${diskEntries.length} 项（${diskEntries[0].name} 等）`,
                  projectId,
                  note,
                  files: filePaths.length > 0 ? filePaths : undefined,
                });
                toast.success("已创建关联待办");
              } catch (e) {
                toast.error(String(e));
              }
            },
          },
          {
            label: `批量创建副本（${topLevelDisk.length} 项）`,
            icon: <Copy className="size-3.5" />,
            dividerBefore: true,
            onClick: async () => {
              const paths = topLevelDisk
                .map((n) => n.data.filePath)
                .filter((p): p is string => !!p);
              let ok = 0;
              let fail = 0;
              for (const p of paths) {
                try {
                  await ipc.fsDuplicate(p);
                  ok++;
                } catch {
                  fail++;
                }
              }
              if (ok > 0) bumpFsTick();
              if (fail > 0) toast.error(`已创建 ${ok} 个副本，${fail} 项失败`);
              else toast.success(`已为 ${ok} 个项目创建副本`);
            },
          },
          {
            label: `批量移动到…（${topLevelDisk.length} 项）`,
            icon: <FolderInput className="size-3.5" />,
            onClick: () =>
              setMoveTargets(
                topLevelDisk
                  .map((n) => nodeToFsEntry(n))
                  .filter((e): e is FsEntry => e !== null)
                  .map((e) => ({ name: e.name, path: e.path, isDir: e.isDir }))
              ),
          },
          {
            label: `批量复制路径（${diskEntries.length} 条）`,
            icon: <Copy className="size-3.5" />,
            onClick: async () => {
              try {
                await navigator.clipboard.writeText(diskEntries.map((e) => e.path).join("\n"));
                toast.success(`已复制 ${diskEntries.length} 条路径`);
              } catch (e) {
                toast.error(String(e));
              }
            },
          }
        );
      }

      const deleteLabel =
        topLevelDisk.length > 0 && noteNodes.length > 0
          ? `批量删除（${topLevelDisk.length} 项回收站 · ${noteNodes.length} 张便签）`
          : topLevelDisk.length > 0
          ? `批量移入回收站（${topLevelDisk.length} 项）`
          : `批量删除便签（${noteNodes.length} 张）`;

      items.push({
        label: deleteLabel,
        icon: <Trash2 className="size-3.5" />,
        shortcut: "Del",
        danger: true,
        dividerBefore: true,
        onClick: () => handleBatchDelete(diskNodes, noteNodes),
      });

      return items;
    }

    if (ctxMenu.kind === "pane") {
      return [
        {
          label: "新建目录",
          icon: <FolderPlus className="size-3.5 text-amber-500" />,
          disabled: !activeRoot,
          onClick: () => {
            if (!activeRoot) return;
            setDiskPromptVal("新建文件夹");
            setDiskPrompt({ kind: "mkdir", parentDir: activeRoot, title: "在项目根目录新建目录" });
          },
        },
        {
          label: "新建文件",
          icon: <FilePlus className="size-3.5" />,
          disabled: !activeRoot,
          onClick: () => activeRoot && handleCreateFileInDir(activeRoot),
        },
        {
          label: "在此处添加便签",
          icon: <StickyNote className="size-3.5 text-amber-500" />,
          onClick: () => {
            const pos = screenToFlowPosition({ x: ctxMenu.x, y: ctxMenu.y });
            createNoteAt(pos);
          },
        },
        {
          label: "展开全部目录",
          icon: <UnfoldVertical className="size-3.5" />,
          dividerBefore: true,
          disabled: !activeRoot,
          onClick: expandAll,
        },
        {
          label: "折叠全部目录",
          icon: <FoldVertical className="size-3.5" />,
          disabled: !activeRoot,
          onClick: collapseAll,
        },
        {
          label: "整齐重排",
          icon: <LayoutGrid className="size-3.5" />,
          onClick: requestRelayout,
        },
        {
          label: "适应视图",
          icon: <Maximize2 className="size-3.5" />,
          onClick: () => fitView({ padding: 0.28, maxZoom: 0.95, duration: 240 }),
        },
      ];
    }

    const entry = ctxMenu.entry;
    const nodeId = ctxMenu.nodeId;
    if (!entry || !nodeId) return [];
    const isFolder = ctxMenu.kind === "folder";

    const items: ContextMenuItem[] = [];
    if (isFolder) {
      items.push(
        {
          label: ctxMenu.expanded ? "收起分支" : "展开分支",
          icon: ctxMenu.expanded ? <Minus className="size-3.5" /> : <Plus className="size-3.5" />,
          shortcut: "Enter",
          onClick: () => handleToggleExpand(entry.path),
        },
        {
          label: "全部展开此分支",
          icon: <UnfoldVertical className="size-3.5" />,
          onClick: () => expandSubtree(entry.path),
        },
        {
          label: "聚焦此文件夹",
          icon: <Search className="size-3.5" />,
          onClick: () => jumpToNode(nodeId),
        },
        {
          label: "预览文件夹概览",
          icon: <Eye className="size-3.5" />,
          shortcut: "空格",
          onClick: () => handlePreviewNode(entry),
        },
        {
          label: "在列表中打开",
          icon: <FolderSearch className="size-3.5" />,
          onClick: () => stableOpenInList(entry.path),
        }
      );
    } else {
      items.push(
        {
          label: "预览",
          icon: <Eye className="size-3.5" />,
          shortcut: "空格",
          onClick: () => handlePreviewNode(entry),
        },
        {
          label: "用系统默认程序打开",
          icon: <ExternalLink className="size-3.5" />,
          shortcut: "Enter",
          onClick: () => ipc.fsOpen(entry.path).catch((e) => toast.error(String(e))),
        }
      );
    }

    items.push({
      label: "在资源管理器中显示",
      icon: <FolderTree className="size-3.5" />,
      onClick: () => ipc.fsReveal(entry.path).catch((e) => toast.error(String(e))),
    });

    if (isFolder) {
      items.push(
        {
          label: "新建子文件夹",
          icon: <FolderPlus className="size-3.5 text-amber-500" />,
          dividerBefore: true,
          onClick: () => {
            setDiskPromptVal("新建文件夹");
            setDiskPrompt({ kind: "mkdir", parentDir: entry.path, title: `在「${entry.name}」新建子文件夹` });
          },
        },
        {
          label: "新建文件",
          icon: <FilePlus className="size-3.5" />,
          onClick: () => handleCreateFileInDir(entry.path),
        }
      );
    }

    items.push(
      {
        label: "重命名",
        icon: <Edit3 className="size-3.5" />,
        shortcut: "F2",
        dividerBefore: !isFolder,
        onClick: () => {
          setRenameVal(entry.name);
          setRenameModal({ path: entry.path, currentName: entry.name });
        },
      },
      {
        label: ctxMenu.pinned ? "取消置顶" : "置顶",
        icon: <Pin className="size-3.5" />,
        onClick: async () => {
          const nextPinned = !ctxMenu.pinned;
          patchNodeData(nodeId, { pinned: nextPinned });
          toast.success(nextPinned ? "已置顶该节点" : "已取消置顶");
          await persistCanvasNow();
          setRelayoutTick((t) => t + 1);
        },
      },
      {
        label: ctxMenu.nodeNote ? "编辑备注…" : "添加备注…",
        icon: <StickyNote className="size-3.5 text-amber-500" />,
        shortcut: "E",
        onClick: () => {
          const cur = ctxMenu.nodeNote ?? "";
          setNoteVal(cur);
          setNoteModal({ nodeId, title: entry.name, value: cur });
        },
      },
      {
        label: "在旁边添加便签",
        icon: <StickyNote className="size-3.5 text-amber-500" />,
        onClick: () => addNoteBesideNodeByIdRef.current(nodeId),
      }
    );

    if (isFolder) {
      items.push({
        label: "切换色调",
        icon: <Palette className="size-3.5" />,
        onClick: () => {
          const nextTint = ((ctxMenu.tintIdx ?? 0) + 1) % PASTEL_TINTS.length;
          patchNodeData(nodeId, { tintIdx: nextTint });
        },
      });
    }

    items.push({
      label: isFolder ? "归档此目录…" : "归档此文件…",
      icon: <Archive className="size-3.5 text-[var(--accent)]" />,
      onClick: () => handleArchiveEntry(entry),
    });

    items.push({
      label: sortMode === "time" ? "改为按名称排序" : "按时间排序",
      icon: <LayoutGrid className="size-3.5" />,
      dividerBefore: true,
      onClick: () => setSortMode((m) => (m === "time" ? "name" : "time")),
    });

    if (isFolder) {
      items.push({
        label: "存为标准目录模板",
        icon: <FolderTree className="size-3.5" />,
        onClick: async () => {
          try {
            const rels = await collectRelativeFolderTree(entry.path, 3, 200);
            if (rels.length === 0) {
              toast.info("当前文件夹下没有子目录");
              return;
            }
            const stdTpl = templates.find((t) => t.id === "tpl-general") ?? templates[0];
            await saveTemplate({
              id: stdTpl?.id ?? "tpl-general",
              name: "标准项目目录",
              description: "项目内一键套用的标准目录结构",
              treeJson: JSON.stringify(rels),
            });
            toast.success(`已用「${entry.name}」的 ${rels.length} 个子目录更新标准模板`);
          } catch (e) {
            toast.error(String(e));
          }
        },
      });
    }

    items.push(
      {
        label: "创建关联待办",
        icon: <CheckSquare className="size-3.5 text-emerald-500" />,
        onClick: async () => {
          try {
            await createTodo({
              title: isFolder ? `处理目录：${entry.name}` : `跟进文件：${entry.name}`,
              projectId,
              files: isFolder ? undefined : [entry.path],
            });
            toast.success("已创建关联待办");
          } catch (e) {
            toast.error(String(e));
          }
        },
      },
      {
        label: "创建副本",
        icon: <Copy className="size-3.5" />,
        dividerBefore: true,
        onClick: async () => {
          try {
            await ipc.fsDuplicate(entry.path);
            toast.success("已创建副本");
            bumpFsTick();
          } catch (e) {
            toast.error(String(e));
          }
        },
      },
      {
        label: "移动到…",
        icon: <FolderInput className="size-3.5" />,
        onClick: () =>
          setMoveTargets([
            {
              name: entry.name,
              path: entry.path,
              isDir: entry.isDir,
            },
          ]),
      },
      {
        label: "复制路径",
        icon: <Copy className="size-3.5" />,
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
        label: isFolder ? "删除目录（移入回收站）" : "删除文件（移入回收站）",
        icon: <Trash2 className="size-3.5" />,
        shortcut: "Del",
        danger: true,
        dividerBefore: true,
        onClick: () => handleDeleteEntry(entry),
      }
    );

    return items;
  };

  const nodeTypes = useMemo(() => NODE_TYPES, []);
  const edgeTypes = useMemo(() => EDGE_TYPES, []);
  const selectedActionableNodes = useMemo(
    () =>
      nodes.filter(
        (n) => n.selected && (n.type === "folder" || n.type === "file" || n.type === "note")
      ),
    [nodes]
  );
  const selectedDiskNodes = useMemo(
    () => selectedActionableNodes.filter((n) => n.type === "folder" || n.type === "file"),
    [selectedActionableNodes]
  );
  const selectedNoteNodes = useMemo(
    () => selectedActionableNodes.filter((n) => n.type === "note"),
    [selectedActionableNodes]
  );
  const isPanMode = canvasMouseMode === "pan" || spacePanning;

  const submitBatchArchive = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (batchArchiveTargets.length === 0 || batchArchiveBusy) return;
    setBatchArchiveBusy(true);
    const parsedTags = batchArchiveTags
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const tagsJson = JSON.stringify(parsedTags);
    const createArchive = useArchiveStore.getState().createArchive;
    let ok = 0;
    let fail = 0;
    for (const target of batchArchiveTargets) {
      try {
        await createArchive({
          projectId,
          projectName,
          title: target.name,
          note: batchArchiveNote.trim(),
          tagsJson,
          sourcePath: target.path,
        });
        ok++;
      } catch {
        fail++;
      }
    }
    setBatchArchiveBusy(false);
    setBatchArchiveTargets([]);
    if (fail > 0) toast.error(`已建立 ${ok} 条归档索引，${fail} 条失败`);
    else toast.success(`已为 ${ok} 个项目建立归档索引（未改动原文件）`);
  };

  return (
    <CtrlDropTargetContext.Provider value={ctrlDropTargetId}>
      <div
        ref={containerRef}
        onMouseDownCapture={(e) => {
          if (e.button !== 1) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest(".react-flow__panel, input, textarea, select, button, a")) {
            return;
          }
          e.preventDefault();
          middlePanningRef.current = true;
          setMiddlePanning(true);
        }}
        className={`relative h-full w-full @container ${placingNote ? "cursor-crosshair" : ""} ${
          middlePanning ? "df-canvas-panning" : ""
        } ${spacePanning ? "df-canvas-space-hand" : ""} ${
          canvasMouseMode === "select" && !placingNote && !spacePanning && !middlePanning
            ? "df-canvas-select"
            : ""
        } ${!viewportReady ? "df-canvas-pending" : ""}`}
      >
        <PlacingNoteContext.Provider value={placingNote}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={handleEdgesChange}
          onConnect={onConnect}
          onNodeContextMenu={handleNodeContextMenu}
          onSelectionContextMenu={(e, selNodes) =>
            handleSelectionContextMenu(e, selNodes as Node<CanvasNodeData>[])
          }
          onPaneContextMenu={handlePaneContextMenu}
          onNodeClick={(_event, node) => {
            if (placingNote && (node.type === "folder" || node.type === "file" || node.type === "root")) {
              createNoteBesideNode(node);
              setPlacingNote(false);
            }
          }}
          onPaneClick={(event) => {
            if (placingNote) {
              const pos = screenToFlowPosition({ x: event.clientX, y: event.clientY });
              createNoteAt(pos);
              setPlacingNote(false);
              return;
            }
            setCtxMenu(null);
            setPreviewTarget(null);
          }}
          onNodeDragStart={handleNodeDragStart}
          onNodeDrag={handleNodeDrag}
          onNodeDragStop={handleNodeDragStop}
          onMoveStart={() => {
            setCtxMenu(null);
            if (spacePanningRef.current) spaceDidPanRef.current = true;
          }}
          panOnDrag={isPanMode ? [0, 1] : [1]}
          selectionOnDrag={!isPanMode && !placingNote}
          nodesDraggable={!spacePanning}
          elementsSelectable={!spacePanning}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode="Shift"
          deleteKeyCode={selectedDiskNodes.length > 0 ? null : ["Delete", "Backspace"]}
          minZoom={0.25}
          maxZoom={2}
        >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--border-strong)" />

        {showMiniMap && nodes.length > 0 && (
          <MiniMap
            position="bottom-right"
            zoomable
            pannable
            className="!m-4 !overflow-hidden !rounded-xl !border !border-[var(--glass-border)] !bg-[var(--glass-surface-strong)] !shadow-lg !backdrop-blur-md"
          />
        )}

        {/* Top-Left Collapsible Directory Outline (like Image #4) */}
        <Panel position="top-left" className="!m-4">
          {outlineOpen ? (
            <div className="lg-card flex max-h-[60vh] w-40 flex-col overflow-hidden @[720px]:w-48 @[860px]:w-56">
              <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] px-3 py-2">
                <span className="text-xs font-semibold">
                  目录{" "}
                  <span className="ml-1 font-normal tabular-nums text-[var(--text-muted)]">
                    {outlineEntries.length}
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSortMode((m) => (m === "name" ? "time" : "name"))}
                    className="rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--accent)] cursor-pointer"
                    title={sortMode === "time" ? "当前按修改时间排序，点击切换按名称" : "当前按名称排序，点击切换按修改时间"}
                  >
                    {sortMode === "time" ? "时间" : "名称"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutlineOpen(false)}
                    className="flex size-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    title="收起目录"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                </div>
              </div>
              {locations.length > 1 && (
                <div className="border-b border-[var(--border-subtle)] px-2 py-1.5">
                  <select
                    value={activeRoot}
                    onChange={(e) => onSelectRoot(e.target.value)}
                    className="h-7 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 px-2 text-xs outline-none"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.path}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="overflow-y-auto p-1.5">
                {/* Project info & quick-links section (matching Image #1) */}
                <div className="mb-2 border-b border-[var(--border-subtle)] pb-2">
                  <div className="mb-1 flex items-center justify-between px-2">
                    <span className="text-[10.5px] font-medium text-[var(--text-muted)]">项目</span>
                    <button
                      type="button"
                      onClick={() => setShowProjectInfo((v) => !v)}
                      title={showProjectInfo ? "隐藏画布上的项目信息卡" : "显示画布上的项目信息卡"}
                      className="flex size-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {showProjectInfo ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!showProjectInfo) {
                        pendingJumpNodeIdRef.current = "info:project";
                        setShowProjectInfo(true);
                      } else {
                        jumpToNode("info:project");
                      }
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Info className="size-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="min-w-0 flex-1 truncate">项目信息</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenArchives}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Archive className="size-3.5 shrink-0 text-sky-500" />
                    <span className="min-w-0 flex-1 truncate">项目归档</span>
                    <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--text-muted)]">
                      {projectArchiveCount}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenTodos}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <CheckSquare className="size-3.5 shrink-0 text-emerald-500" />
                    <span className="min-w-0 flex-1 truncate">关联待办</span>
                    <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--text-muted)]">
                      {projectTodoCount}
                    </span>
                  </button>
                </div>

                {/* Files nested tree section */}
                <div className="mb-1 flex items-center justify-between px-2">
                  <span className="text-[10.5px] font-medium text-[var(--text-muted)]">文件</span>
                  {activeRoot && (
                    <button
                      type="button"
                      onClick={() => jumpToNode("root:project")}
                      className="text-[10px] text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      回到根
                    </button>
                  )}
                </div>

                {!activeRoot ? (
                  <button
                    type="button"
                    onClick={onBindLocation}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-xs text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    <FolderPlus className="size-3.5" />
                    <span>关联项目文件夹…</span>
                  </button>
                ) : outlineEntries.length === 0 ? (
                  <button
                    type="button"
                    onClick={onApplyStandardTemplate}
                    className="w-full rounded-lg px-2 py-4 text-center text-[11px] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    目录为空，点击一键套用标准模板
                  </button>
                ) : (
                  renderOutlineTree(outlineEntries, 0)
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setOutlineOpen(true)}
              className="lg-pill inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              <span>目录</span>
              <ChevronRight className="size-3.5" />
            </button>
          )}
        </Panel>

        {/* Top-Right Compact Liquid Glass Action Capsule */}
        <Panel position="top-right" className="!m-4">
          <div className="lg-card flex flex-nowrap items-center gap-0.5 rounded-full px-1.5 py-0.5 @[960px]:gap-1 @[960px]:px-2 @[960px]:py-1">
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={locateQuery}
                onFocus={() => setLocateOpen(true)}
                onBlur={() => window.setTimeout(() => setLocateOpen(false), 180)}
                onChange={(e) => {
                  setLocateQuery(e.target.value);
                  setLocateOpen(true);
                }}
                placeholder="定位节点…"
                className="h-7 w-14 rounded-full bg-transparent pr-1 pl-6.5 text-xs outline-none placeholder:text-[var(--text-muted)] focus:w-24 transition-all @[980px]:w-28 @[980px]:pl-7 @[980px]:focus:w-40"
              />
              {locateOpen && locateMatches.length > 0 && (
                <div className="lg-card absolute right-0 z-30 mt-2 w-56 overflow-hidden p-1">
                  {locateMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        jumpToNode(m.id);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="truncate">{String(m.data.title || "未命名")}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <span className="h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

            {activeRoot && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 shrink-0 px-1.5 text-xs whitespace-nowrap @[960px]:px-2"
                onClick={() => {
                  setDiskPromptVal("新建文件夹");
                  setDiskPrompt({ kind: "mkdir", parentDir: activeRoot, title: "在项目根目录新建目录" });
                }}
                title="在项目根目录新建目录"
              >
                <FolderPlus className="size-3.5 text-amber-500" />
                <span className="hidden @[960px]:inline">新建目录</span>
              </Button>
            )}

            <LiquidTabs<"name" | "time">
              size="xs"
              className="shrink-0 whitespace-nowrap"
              value={sortMode}
              onChange={setSortMode}
              items={[
                { value: "name", label: "名称" },
                { value: "time", label: "时间" },
              ]}
            />

            <LiquidTabs<CanvasEdgeStyle>
              size="xs"
              className="shrink-0 whitespace-nowrap"
              value={canvasEdgeStyle}
              onChange={setCanvasEdgeStyle}
              items={[
                { value: "bezier", label: "曲线" },
                { value: "step", label: "直线" },
              ]}
            />

            <Button
              size="icon"
              variant={placingNote ? "subtle" : "ghost"}
              className="shrink-0"
              title={placingNote ? "取消放置便签 (Esc)" : "点击目录或空白处添加便签（仅 Deskflow 展示）"}
              onClick={() => setPlacingNote((v) => !v)}
            >
              <StickyNote className="size-3.5 text-amber-500" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="shrink-0"
              title="整齐重排"
              onClick={requestRelayout}
            >
              <LayoutGrid className="size-3.5" />
            </Button>
          </div>
        </Panel>

        {/* Bottom-Left Horizontal Liquid Glass Control Capsule (like Image #4) */}
        <Panel position="bottom-left" className="!m-4">
          <div className="lg-card flex items-center gap-0.5 rounded-full px-1.5 py-1">
            <div role="group" aria-label="画布鼠标操作模式" className="flex items-center gap-0.5">
              <Button
                size="icon"
                variant="ghost"
                title="框选模式：左键拉框多选，按住中键或空格拖动画布"
                aria-label="框选模式"
                aria-pressed={canvasMouseMode === "select"}
                className={
                  canvasMouseMode === "select"
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/35 hover:bg-[var(--accent-soft)] dark:text-indigo-300"
                    : ""
                }
                onClick={() => setCanvasMouseMode("select")}
              >
                <MousePointer2 className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="抓手模式：左键或中键拖动画布，按住 Shift 拉框多选"
                aria-label="抓手拖动模式"
                aria-pressed={canvasMouseMode === "pan"}
                className={
                  canvasMouseMode === "pan"
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/35 hover:bg-[var(--accent-soft)] dark:text-indigo-300"
                    : ""
                }
                onClick={() => setCanvasMouseMode("pan")}
              >
                <Hand className="size-3.5" />
              </Button>
            </div>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />
            <Button size="icon" variant="ghost" title="缩小" onClick={() => zoomOut({ duration: 180 })}>
              <ZoomOut className="size-3.5" />
            </Button>
            <Button size="icon" variant="ghost" title="放大" onClick={() => zoomIn({ duration: 180 })}>
              <ZoomIn className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="适应视图"
              onClick={() => fitView({ padding: 0.22, maxZoom: 1, duration: 240 })}
            >
              <Maximize2 className="size-3.5" />
            </Button>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />
            <Button size="icon" variant="ghost" title="展开所有目录" onClick={expandAll}>
              <UnfoldVertical className="size-3.5" />
            </Button>
            <Button size="icon" variant="ghost" title="折叠所有目录" onClick={collapseAll}>
              <FoldVertical className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant={showMiniMap ? "subtle" : "ghost"}
              title={showMiniMap ? "隐藏缩略图" : "显示缩略图"}
              onClick={() => setShowMiniMap((v) => !v)}
            >
              <MapIcon className="size-3.5" />
            </Button>
          </div>
        </Panel>

        {/* Top-Center Active Mode Pills (Note placement / Ctrl+Drag move) */}
        {(placingNote || ctrlDragLabel) && (
          <Panel position="top-center" className="!mt-4">
            <div className="lg-card flex items-center gap-2 rounded-full border border-[var(--accent)]/35 bg-[var(--glass-surface-strong)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-md backdrop-blur-xl">
              {placingNote ? (
                <>
                  <StickyNote className="size-3.5 text-amber-500" />
                  <span>点击任意目录或画布空白处添加便签（仅 Deskflow 内展示 · Esc 取消）</span>
                  <button
                    type="button"
                    onClick={() => setPlacingNote(false)}
                    className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] hover:bg-[var(--bg-active)] cursor-pointer"
                  >
                    取消
                  </button>
                </>
              ) : (
                <>
                  <FolderInput className="size-3.5 text-[var(--accent)]" />
                  <span>{ctrlDragLabel}</span>
                </>
              )}
            </div>
          </Panel>
        )}

        {/* Bottom-Center Batch Selection Bar or Subtle Hint Pill */}
        {selectedActionableNodes.length >= 2 ? (
          <Panel position="bottom-center" className="!mb-16 @[820px]:!mb-4">
            <div
              role="toolbar"
              aria-label="批量操作"
              className="lg-card flex items-center gap-2 rounded-full bg-[var(--glass-surface-strong)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] ring-1 ring-[var(--accent)]/35 shadow-md backdrop-blur-xl"
            >
              <span aria-live="polite" className="tabular-nums text-[var(--accent)] dark:text-indigo-300">
                已选 {selectedActionableNodes.length} 项
              </span>
              <span className="hidden text-[11px] font-normal text-[var(--text-muted)] @[960px]:inline">
                · 右键打开全部批量功能
              </span>
              <span className="h-3.5 w-px bg-[var(--border-subtle)]" />
              {selectedDiskNodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const topLevel = filterTopLevelDiskNodes(selectedDiskNodes);
                    setMoveTargets(
                      topLevel
                        .map((n) => nodeToFsEntry(n))
                        .filter((e): e is FsEntry => e !== null)
                        .map((e) => ({ name: e.name, path: e.path, isDir: e.isDir }))
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-muted)] px-2.5 py-0.5 text-[11px] text-[var(--text-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                >
                  <FolderInput className="size-3" />
                  移动到…
                </button>
              )}
              <button
                type="button"
                onClick={() => handleBatchDelete(selectedDiskNodes, selectedNoteNodes)}
                className="inline-flex items-center gap-1 rounded-full bg-red-500/12 px-2.5 py-0.5 text-[11px] text-red-700 hover:bg-red-500/20 dark:text-red-400 cursor-pointer"
              >
                <Trash2 className="size-3" />
                删除
              </button>
              <button
                type="button"
                title="取消选择 (Esc)"
                aria-label="取消选择"
                onClick={() =>
                  setNodes((nds) => nds.map((n) => (n.selected ? { ...n, selected: false } : n)))
                }
                className="flex size-5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </Panel>
        ) : (
          <Panel position="bottom-center" className="!mb-4 hidden @[1120px]:block">
            <div className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-surface)] px-3.5 py-1 text-[10.5px] text-[var(--text-muted)] shadow-xs backdrop-blur-md">
              {canvasMouseMode === "select"
                ? `左键框选 · 按住中键/空格小手拖动 · ${platformOs === "macos" ? "⌘" : "Ctrl"}+拖拽移入目录 · 右键批量操作`
                : `左键/中键拖动 · Shift+左键框选 · ${platformOs === "macos" ? "⌘" : "Ctrl"}+拖拽移入目录 · 右键更多操作`}
            </div>
          </Panel>
        )}
        </ReactFlow>
        </PlacingNoteContext.Provider>

      {/* OS Drag-Drop overlay */}
      {dragOverOs && activeRoot && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--accent)]/12 backdrop-blur-[2px]">
          <div className="lg-card px-8 py-5 text-sm font-semibold text-[var(--accent)]">
            松开即可将文件复制到「{basename(activeRoot)}」
          </div>
        </div>
      )}

      {/* Create folder / file prompt */}
      <Dialog
        open={!!diskPrompt}
        onClose={() => setDiskPrompt(null)}
        title={diskPrompt?.title ?? ""}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDiskPrompt(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={submitDiskPrompt}>
              创建
            </Button>
          </>
        }
      >
        <form onSubmit={submitDiskPrompt}>
          <Input
            autoFocus
            value={diskPromptVal}
            onChange={(e) => setDiskPromptVal(e.target.value)}
            placeholder="请输入名称…"
          />
        </form>
      </Dialog>

      {/* Rename modal */}
      <Dialog
        open={!!renameModal}
        onClose={() => setRenameModal(null)}
        title="重命名"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameModal(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={() => submitRenameModal()}>
              确认
            </Button>
          </>
        }
      >
        <form onSubmit={submitRenameModal}>
          <Input
            autoFocus
            value={renameVal}
            onChange={(e) => setRenameVal(e.target.value)}
            placeholder="请输入新名称…"
          />
        </form>
      </Dialog>

      {/* Node note modal */}
      <Dialog
        open={!!noteModal}
        onClose={() => setNoteModal(null)}
        title={`节点备注 · ${noteModal?.title ?? ""}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setNoteModal(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={() => submitNoteModal()}>
              保存备注
            </Button>
          </>
        }
      >
        <form onSubmit={submitNoteModal}>
          <Textarea
            autoFocus
            rows={4}
            value={noteVal}
            onChange={(e) => setNoteVal(e.target.value)}
            placeholder="添加备注信息（清空可移除）…"
          />
        </form>
      </Dialog>

      {/* In-app Move dialog (single & batch, never opens OS directory picker) */}
      <MoveToFolderDialog
        open={moveTargets.length > 0}
        items={moveTargets}
        roots={moveRoots}
        onClose={() => setMoveTargets([])}
        onMoved={async (movedPaths, _origDir, _destDir, movedSources) => {
          const moves = movedSources
            .map((src, idx) =>
              movedPaths[idx]
                ? { isDir: src.isDir, oldPath: src.path, newPath: movedPaths[idx] }
                : null
            )
            .filter((m): m is { isDir: boolean; oldPath: string; newPath: string } => m !== null);
          if (moves.length > 0) {
            await remapDiskNodesMetadata(moves);
          }
          bumpFsTick();
        }}
      />

      {/* Batch Archive Index dialog (pure index, never copies or moves files) */}
      <Dialog
        open={batchArchiveTargets.length > 0}
        onClose={batchArchiveBusy ? () => {} : () => setBatchArchiveTargets([])}
        title={`批量归档索引（${batchArchiveTargets.length} 项）`}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={batchArchiveBusy}
              onClick={() => setBatchArchiveTargets([])}
            >
              取消
            </Button>
            <Button
              variant="primary"
              disabled={batchArchiveBusy}
              onClick={() => submitBatchArchive()}
            >
              {batchArchiveBusy ? "正在建立…" : "建立归档索引"}
            </Button>
          </>
        }
      >
        <form onSubmit={submitBatchArchive} className="flex flex-col gap-3 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/35 px-3 py-2 text-[var(--text-secondary)]">
            <div className="font-medium text-[var(--text-primary)]">
              仅创建索引记录，不会复制、移动或隐藏磁盘原文件
            </div>
            <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
              包含：{batchArchiveTargets.slice(0, 5).map((t) => t.name).join("、")}
              {batchArchiveTargets.length > 5 ? ` 等 ${batchArchiveTargets.length} 项` : ""}
            </div>
          </div>
          <div>
            <label htmlFor="batch-archive-note" className="mb-1 block font-medium text-[var(--text-secondary)]">
              统一归档说明（可选）
            </label>
            <Textarea
              id="batch-archive-note"
              rows={3}
              value={batchArchiveNote}
              onChange={(e) => setBatchArchiveNote(e.target.value)}
              placeholder="填写本次批量归档的说明信息…"
            />
          </div>
          <div>
            <label htmlFor="batch-archive-tags" className="mb-1 block font-medium text-[var(--text-secondary)]">
              标签（可选，逗号或空格分隔）
            </label>
            <Input
              id="batch-archive-tags"
              value={batchArchiveTags}
              onChange={(e) => setBatchArchiveTags(e.target.value)}
              placeholder="例如：定稿, 2026Q4"
            />
          </div>
        </form>
      </Dialog>

      {/* Archive dialog (creates index record without copying or hiding files) */}
      <ArchiveDialog
        open={!!archiveTarget}
        target={archiveTarget}
        onClose={() => setArchiveTarget(null)}
      />

      {/* Right-click context menu */}
      <ContextMenu
        open={!!ctxMenu}
        x={ctxMenu?.x ?? 0}
        y={ctxMenu?.y ?? 0}
        items={buildCanvasMenuItems()}
        onClose={() => setCtxMenu(null)}
      />
      </div>
    </CtrlDropTargetContext.Provider>
  );
}

export function ProjectCanvas(props: ProjectCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
