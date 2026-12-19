import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  NodeResizer,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  getBezierPath,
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
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FilePlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Globe,
  GripHorizontal,
  LayoutGrid,
  Link2,
  Maximize2,
  RefreshCw,
  Search,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type FsEntry,
  type ProjectLocationRecord,
  type SaveCanvasEdgeInput,
  type SaveCanvasNodeInput,
} from "@/lib/ipc";
import { basename, formatBytes, formatRelativeTime, normalizePath } from "@/lib/format";
import { useFileStore } from "@/stores/useFileStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { FileThumb, isPreviewableImageExt } from "@/components/FileThumb";

const DND_MIME = "application/x-deskflow-path";
const RECENT_MS = 48 * 3600 * 1000;
const FOLDER_COLORS = ["#f59e0b", "#3b82f6", "#10b981", "#8b5cf6", "#f43f5e", "#64748b"];
const NOTE_COLORS = ["#fef9c3", "#dbeafe", "#dcfce7", "#fce7f3", "#f3f4f6"];

export interface ProjectCanvasProps {
  projectId: string;
  locations: ProjectLocationRecord[];
  initialRoot?: string;
  onBindLocation?: () => void;
  onOpenFolderInWorkbench?: (dirPath: string) => void;
}

type SavedNodeMeta = {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number | null;
  height: number | null;
  data: Record<string, unknown>;
  parentGroupId: string | null;
  zIndex: number;
};

type CanvasNodeData = {
  title?: string;
  text?: string;
  url?: string;
  color?: string;
  filePath?: string;
  ext?: string;
  size?: number;
  modified?: number | null;
  isDiskSynced?: boolean;
  collapsed?: boolean;
  children?: FsEntry[];
  projectId?: string;
  onPatch?: (id: string, patch: Record<string, unknown>) => void;
  onDelete?: (id: string) => void;
  onDrillDir?: (dirPath: string) => void;
  onCreateFileInDir?: (dirPath: string) => void;
  onOpenInWorkbench?: (dirPath: string) => void;
  onDropFileToFolder?: (srcPath: string, targetDir: string) => void;
};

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

function FolderCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const [dropActive, setDropActive] = useState(false);

  const dirPath = data.filePath ?? "";
  const accent = data.color || FOLDER_COLORS[0];
  const children = data.children ?? [];
  const collapsed = !!data.collapsed;
  const hasRecent = children.some((c) => isRecentlyModified(c.modified)) || isRecentlyModified(data.modified);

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
      className={`group relative w-[280px] overflow-hidden rounded-xl border bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm transition-all ${
        dropActive
          ? "border-[var(--accent)] ring-2 ring-[var(--accent)] scale-[1.01]"
          : selected
          ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/25 shadow-md"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      {/* Colored top accent bar */}
      <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

      {/* Header */}
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <button
          type="button"
          onClick={() => data.onPatch?.(id, { collapsed: !collapsed })}
          className="nodrag flex size-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          title={collapsed ? "展开目录" : "折叠目录"}
        >
          {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
        <Folder className="size-4 shrink-0" style={{ color: accent }} />
        <button
          type="button"
          onDoubleClick={() => dirPath && data.onDrillDir?.(dirPath)}
          onClick={() =>
            dirPath &&
            setPreviewTarget(
              {
                name: data.title || basename(dirPath),
                path: dirPath,
                isDir: true,
                size: 0,
                modified: data.modified ?? null,
                ext: "",
              },
              data.projectId
            )
          }
          className="nodrag min-w-0 flex-1 truncate text-left text-[12.5px] font-semibold hover:text-[var(--accent)] cursor-pointer"
          title={`${data.title || basename(dirPath)}\n单击预览概览 · 双击进入子目录`}
        >
          {data.title || basename(dirPath)}
        </button>
        {hasRecent && (
          <span
            title="48 小时内有改动"
            className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-600 dark:text-emerald-400"
          >
            新
          </span>
        )}
        <span className="shrink-0 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-muted)]">
          {children.length}
        </span>
      </div>

      {/* Action mini bar */}
      <div className="nodrag flex items-center justify-between gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-2.5 py-1">
        <div className="flex items-center gap-1">
          {FOLDER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => data.onPatch?.(id, { color: c })}
              style={{ backgroundColor: c }}
              className={`size-2.5 rounded-full cursor-pointer transition-transform ${
                accent === c ? "scale-125 ring-1 ring-black/40" : "opacity-65 hover:opacity-100"
              }`}
              title="切换卡片配色"
            />
          ))}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => dirPath && data.onDrillDir?.(dirPath)}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title="进入此文件夹"
          >
            <FolderOpen className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => dirPath && data.onCreateFileInDir?.(dirPath)}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title="在此文件夹新建文件"
          >
            <FilePlus className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => dirPath && data.onOpenInWorkbench?.(dirPath)}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title="在文件工作台打开"
          >
            <FolderInput className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => dirPath && ipc.fsReveal(dirPath).catch((e) => toast.error(String(e)))}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title="在文件管理器中定位"
          >
            <FolderSearch className="size-3" />
          </button>
        </div>
      </div>

      {/* Expanded file list */}
      {!collapsed && (
        <div className="nodrag nowheel max-h-56 overflow-y-auto p-1.5">
          {dropActive && (
            <div className="mb-1 rounded-lg border border-dashed border-[var(--accent)] bg-[var(--accent-soft)] py-1.5 text-center text-[11px] font-medium text-[var(--accent)]">
              松开即可移动文件到此文件夹
            </div>
          )}
          {children.length === 0 ? (
            <div className="py-5 text-center text-[11px] text-[var(--text-muted)]">
              空文件夹（可拖入文件卡片移动至此）
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {children.slice(0, 30).map((child) => (
                <div
                  key={child.path}
                  draggable={!child.isDir}
                  onDragStart={(e) => {
                    if (child.isDir) return;
                    e.dataTransfer.setData(DND_MIME, child.path);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onClick={() => setPreviewTarget(child, data.projectId)}
                  onDoubleClick={() =>
                    child.isDir
                      ? data.onDrillDir?.(child.path)
                      : ipc.fsOpen(child.path).catch((e) => toast.error(String(e)))
                  }
                  className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  title={`${child.name}\n单击预览 · 双击打开${child.isDir ? "子目录" : " · 拖动到其他文件夹卡片可移动"}`}
                >
                  <FileThumb
                    path={child.path}
                    ext={child.ext}
                    isDir={child.isDir}
                    className="size-5 shrink-0 overflow-hidden rounded"
                    iconClassName="size-4"
                  />
                  <span className="min-w-0 flex-1 truncate text-[11.5px]">{child.name}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">
                    {child.isDir ? "目录" : formatBytes(child.size)}
                  </span>
                </div>
              ))}
              {children.length > 30 && (
                <button
                  type="button"
                  onClick={() => dirPath && data.onDrillDir?.(dirPath)}
                  className="mt-0.5 rounded-lg py-1 text-center text-[10.5px] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                >
                  还有 {children.length - 30} 项，点击进入查看全部
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FileCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const path = data.filePath ?? "";
  const name = data.title || basename(path);
  const ext = data.ext ?? extOf(path);
  const isImage = isPreviewableImageExt(ext);
  const recent = isRecentlyModified(data.modified);

  return (
    <div
      onDoubleClick={() => path && ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
      className={`group relative w-[210px] overflow-hidden rounded-xl border bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm transition-shadow ${
        selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30 shadow-md" : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      {/* Thumbnail or Icon Header */}
      <button
        type="button"
        onClick={() =>
          path &&
          setPreviewTarget(
            {
              name,
              path,
              isDir: false,
              size: data.size ?? 0,
              modified: data.modified ?? null,
              ext,
            },
            data.projectId
          )
        }
        className="nodrag block w-full cursor-pointer bg-[var(--bg-canvas)]"
      >
        {isImage ? (
          <FileThumb path={path} ext={ext} className="h-28 w-full" iconClassName="size-8" />
        ) : (
          <div className="flex h-16 w-full items-center justify-center gap-2 border-b border-[var(--border-subtle)]">
            <FileThumb path={path} ext={ext} className="size-9" iconClassName="size-8" />
            {ext && (
              <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]">
                {ext}
              </span>
            )}
          </div>
        )}
      </button>

      <div className="p-2.5">
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0 flex-1 truncate text-xs font-semibold" title={path}>
            {name}
          </div>
          {recent && (
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-600 dark:text-emerald-400">
              新
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
          {typeof data.size === "number" && data.size > 0 && (
            <span className="tabular-nums">{formatBytes(data.size)}</span>
          )}
          {data.modified && <span>{formatRelativeTime(data.modified)}</span>}
        </div>

        <div className="nodrag mt-2 flex items-center justify-between gap-1 border-t border-[var(--border-subtle)] pt-1.5">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() =>
                path &&
                setPreviewTarget(
                  {
                    name,
                    path,
                    isDir: false,
                    size: data.size ?? 0,
                    modified: data.modified ?? null,
                    ext,
                  },
                  data.projectId
                )
              }
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
              title="预览"
            >
              <Eye className="size-3" />
              预览
            </button>
            <button
              type="button"
              onClick={() => path && ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              title="用系统程序打开"
            >
              <ExternalLink className="size-3" />
            </button>
            <button
              type="button"
              onClick={() => path && ipc.fsReveal(path).catch((e) => toast.error(String(e)))}
              className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              title="定位文件"
            >
              <FolderSearch className="size-3" />
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            {data.isDiskSynced && path && (
              <div
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(DND_MIME, path);
                  e.dataTransfer.effectAllowed = "move";
                }}
                title="按住拖放到任意文件夹卡片中移动文件"
                className="flex cursor-grab items-center gap-0.5 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)] active:cursor-grabbing"
              >
                <GripHorizontal className="size-3" />
                移入
              </div>
            )}
            {!data.isDiskSynced && (
              <button
                type="button"
                onClick={() => data.onDelete?.(id)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                title="移除外部引用卡片"
              >
                <Trash2 className="size-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function WebLinkNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const rawUrl = (data.url ?? "").trim();
  const handleOpen = () => {
    if (!rawUrl) return;
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    openUrl(normalized).catch((e) => toast.error(`无法打开链接: ${String(e)}`));
  };

  return (
    <div
      className={`group relative w-60 rounded-xl border bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-sm ${
        selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30 shadow-md" : "border-[var(--border-subtle)]"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-sky-500/12 text-sky-600 dark:text-sky-400">
          <Globe className="size-3.5" />
        </div>
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="链接标题"
          className="nodrag min-w-0 flex-1 bg-transparent text-xs font-semibold outline-none placeholder:text-[var(--text-muted)]"
        />
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 rounded p-0.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="删除链接卡片"
        >
          <Trash2 className="size-3" />
        </button>
      </div>

      <input
        value={data.url ?? ""}
        onChange={(e) => data.onPatch?.(id, { url: e.target.value })}
        placeholder="https://example.com"
        className="nodrag mb-1.5 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-mono outline-none focus:border-[var(--accent)]"
      />
      <textarea
        rows={2}
        value={data.text ?? ""}
        onChange={(e) => data.onPatch?.(id, { text: e.target.value })}
        placeholder="简短备注（可选）…"
        className="nodrag w-full resize-none bg-transparent text-[11px] outline-none placeholder:text-[var(--text-muted)]"
      />
      <div className="nodrag mt-1.5 flex justify-end border-t border-[var(--border-subtle)] pt-1.5">
        <button
          type="button"
          disabled={!rawUrl}
          onClick={handleOpen}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-sky-600 hover:bg-sky-500/10 disabled:opacity-40 cursor-pointer dark:text-sky-400"
        >
          <ExternalLink className="size-3" />
          打开网页
        </button>
      </div>
    </div>
  );
}

function NoteCardNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  const bg = data.color || NOTE_COLORS[0];
  return (
    <div
      style={{ backgroundColor: bg }}
      className={`group relative w-52 rounded-xl border p-2.5 text-[#37352f] shadow-sm transition-shadow ${
        selected ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30 shadow-md" : "border-black/10"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Right} className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="target" position={Position.Top} id="t-top" className="!size-2.5 !bg-[var(--accent)]" />
      <Handle type="source" position={Position.Bottom} id="s-bot" className="!size-2.5 !bg-[var(--accent)]" />

      <div className="mb-1 flex items-center justify-between gap-1">
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="便签标题"
          className="nodrag min-w-0 flex-1 bg-transparent text-xs font-semibold outline-none placeholder:text-black/35"
        />
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 rounded p-0.5 text-black/45 hover:bg-black/10 hover:text-red-600 cursor-pointer"
          title="删除便签"
        >
          <Trash2 className="size-3" />
        </button>
      </div>
      <textarea
        rows={3}
        value={data.text ?? ""}
        onChange={(e) => data.onPatch?.(id, { text: e.target.value })}
        placeholder="输入备注内容…"
        className="nodrag w-full resize-none bg-transparent text-[11.5px] leading-relaxed outline-none placeholder:text-black/35"
      />
      <div className="mt-1 flex items-center gap-1">
        {NOTE_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => data.onPatch?.(id, { color: c })}
            style={{ backgroundColor: c }}
            className={`nodrag size-3 rounded-full border cursor-pointer ${
              bg === c ? "border-black/60 scale-110" : "border-black/15"
            }`}
            title="切换颜色"
          />
        ))}
      </div>
    </div>
  );
}

function TopicGroupNode({ id, data, selected }: NodeProps<Node<CanvasNodeData>>) {
  return (
    <div
      className={`group relative h-full w-full rounded-2xl border-2 border-dashed bg-[var(--accent-soft)]/20 p-3 ${
        selected ? "border-[var(--accent)]" : "border-[var(--border-strong)]"
      }`}
    >
      <NodeResizer isVisible={selected} minWidth={220} minHeight={140} />
      <div className="flex items-center justify-between gap-2">
        <input
          value={data.title ?? ""}
          onChange={(e) => data.onPatch?.(id, { title: e.target.value })}
          placeholder="主题分组名称"
          className="nodrag rounded bg-[var(--bg-surface)]/85 px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)] outline-none"
        />
        <button
          type="button"
          onClick={() => data.onDelete?.(id)}
          className="nodrag opacity-0 group-hover:opacity-100 rounded p-1 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="删除分组"
        >
          <Trash2 className="size-3" />
        </button>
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
  markerEnd,
}: EdgeProps<Edge<CanvasEdgeData>>) {
  const [edgePath, labelX, labelY] = getBezierPath({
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
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} />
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
              className="w-28 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-center text-[11px] shadow outline-none"
            />
          ) : data?.label ? (
            <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] shadow-xs cursor-text">
              {data.label}
            </div>
          ) : (
            <div
              title="双击添加连线标签"
              className="size-3 rounded-full bg-transparent hover:bg-[var(--accent)]/30 cursor-text"
            />
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const NODE_TYPES: NodeTypes = {
  folder: FolderCardNode as unknown as NodeTypes[string],
  file: FileCardNode as unknown as NodeTypes[string],
  link: WebLinkNode as unknown as NodeTypes[string],
  note: NoteCardNode as unknown as NodeTypes[string],
  group: TopicGroupNode as unknown as NodeTypes[string],
};

const EDGE_TYPES: EdgeTypes = {
  editable: EditableEdge as unknown as EdgeTypes[string],
};

function computeAutoLayout(nodes: Node<CanvasNodeData>[]): Node<CanvasNodeData>[] {
  const groups = nodes.filter((n) => n.type === "group");
  const folders = nodes.filter((n) => n.type === "folder");
  const files = nodes.filter((n) => n.type === "file");
  const manuals = nodes.filter(
    (n) => n.type !== "group" && n.type !== "folder" && n.type !== "file"
  );

  const posMap = new Map<string, { x: number; y: number }>();

  // 3-column folder grid
  let cursorY = 88;
  folders.forEach((f, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    posMap.set(f.id, { x: 40 + col * 316, y: cursorY + row * 310 });
  });
  if (folders.length > 0) {
    cursorY += Math.ceil(folders.length / 3) * 310 + 24;
  }

  // 4-column file grid
  files.forEach((f, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    posMap.set(f.id, { x: 40 + col * 238, y: cursorY + row * 225 });
  });
  if (files.length > 0) {
    cursorY += Math.ceil(files.length / 4) * 225 + 24;
  }

  // Manual notes / links row
  manuals.forEach((m, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    posMap.set(m.id, { x: 40 + col * 256, y: cursorY + row * 190 });
  });

  // Keep groups where they are
  for (const g of groups) {
    posMap.set(g.id, { ...g.position });
  }

  return nodes.map((n) => {
    const nextPos = posMap.get(n.id);
    return nextPos ? { ...n, position: nextPos } : n;
  });
}

function CanvasInner({
  projectId,
  locations,
  initialRoot,
  onBindLocation,
  onOpenFolderInWorkbench,
}: ProjectCanvasProps) {
  const { fitView, setCenter, screenToFlowPosition } = useReactFlow();
  const fsTick = useFileStore((s) => s.fsTick);
  const bumpFsTick = useFileStore((s) => s.bumpFsTick);
  const isHiddenByRule = useFileStore((s) => s.isHiddenByRule);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CanvasNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<CanvasEdgeData>>([]);
  const [loaded, setLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [dragOverOs, setDragOverOs] = useState(false);

  const [activeRoot, setActiveRoot] = useState<string>(
    initialRoot || locations.find((l) => l.isPrimary === 1)?.path || locations[0]?.path || ""
  );
  const [currentDir, setCurrentDir] = useState<string>(
    initialRoot || locations.find((l) => l.isPrimary === 1)?.path || locations[0]?.path || ""
  );

  // Locate node search
  const [locateQuery, setLocateQuery] = useState("");
  const [locateOpen, setLocateOpen] = useState(false);

  // Inline create modal (folder on disk or file inside a folder)
  const [diskPrompt, setDiskPrompt] = useState<{
    kind: "mkdir" | "mkfile";
    parentDir: string;
    title: string;
  } | null>(null);
  const [diskPromptVal, setDiskPromptVal] = useState("");

  const saveTimerRef = useRef<number | null>(null);
  const hydratingRef = useRef(true);
  const fitDoneForDirRef = useRef<string>("");
  const savedMetaRef = useRef<Map<string, SavedNodeMeta>>(new Map());

  // Sync activeRoot when project or locations change
  useEffect(() => {
    if (locations.length === 0) {
      setActiveRoot("");
      setCurrentDir("");
      return;
    }
    const valid = locations.some((l) => l.path === activeRoot);
    if (!valid) {
      const next =
        (initialRoot && locations.some((l) => l.path === initialRoot) ? initialRoot : null) ||
        locations.find((l) => l.isPrimary === 1)?.path ||
        locations[0].path;
      setActiveRoot(next);
      setCurrentDir(next);
    }
  }, [projectId, locations, initialRoot, activeRoot]);

  const patchNodeData = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      setNodes((nds) =>
        nds.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))
      );
    },
    [setNodes]
  );

  const deleteNodeById = useCallback(
    (id: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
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

  const handleDropFileToFolder = useCallback(
    async (srcPath: string, targetDir: string) => {
      const srcParent = srcPath.replace(/[\\/][^\\/]+$/, "");
      if (normalizePath(srcParent) === normalizePath(targetDir)) return;
      try {
        await ipc.fsMove([srcPath], targetDir);
        toast.success(`已将「${basename(srcPath)}」移入「${basename(targetDir)}」`);
        bumpFsTick();
      } catch (e) {
        toast.error(`移动失败: ${String(e)}`);
      }
    },
    [bumpFsTick]
  );

  const handleDrillDir = useCallback((dirPath: string) => {
    setCurrentDir(dirPath);
  }, []);

  const handleCreateFileInDir = useCallback((dirPath: string) => {
    setDiskPromptVal("新建笔记.md");
    setDiskPrompt({ kind: "mkfile", parentDir: dirPath, title: `在「${basename(dirPath)}」新建文件` });
  }, []);

  const syncCanvasFromDisk = useCallback(
    async (isCancelled: () => boolean) => {
      hydratingRef.current = true;
      setSyncing(true);
      try {
        const snap = await ipc.canvasLoad(projectId);
        if (isCancelled()) return;

        const savedMap = new Map<string, SavedNodeMeta>();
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
            parentGroupId: n.parentGroupId,
            zIndex: n.zIndex,
          });
        }
        savedMetaRef.current = savedMap;

        const commonCallbacks = {
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
          onDrillDir: handleDrillDir,
          onCreateFileInDir: handleCreateFileInDir,
          onOpenInWorkbench: onOpenFolderInWorkbench,
          onDropFileToFolder: handleDropFileToFolder,
        };

        const diskNodes: Node<CanvasNodeData>[] = [];
        const presentDiskIds = new Set<string>();

        if (currentDir) {
          const topRaw = await ipc.fsListDir(currentDir, true).catch(() => [] as FsEntry[]);
          if (isCancelled()) return;
          const visible = topRaw.filter((e) => !isHiddenByRule(e.name, e.ext, e.isHidden));
          const dirs = visible.filter((e) => e.isDir).slice(0, 40);
          const files = visible.filter((e) => !e.isDir).slice(0, 60);

          const dirChildrenResults = await Promise.all(
            dirs.map(async (d) => {
              const raw = await ipc.fsListDir(d.path, true).catch(() => [] as FsEntry[]);
              return {
                dir: d,
                children: raw.filter((c) => !isHiddenByRule(c.name, c.ext, c.isHidden)),
              };
            })
          );
          if (isCancelled()) return;

          // Build folder nodes
          dirChildrenResults.forEach(({ dir, children }, idx) => {
            const id = `dir:${normalizePath(dir.path)}`;
            presentDiskIds.add(id);
            const saved = savedMap.get(id);
            const col = idx % 3;
            const row = Math.floor(idx / 3);
            const defaultColor = FOLDER_COLORS[idx % FOLDER_COLORS.length];
            diskNodes.push({
              id,
              type: "folder",
              position: saved ? { x: saved.x, y: saved.y } : { x: 40 + col * 316, y: 88 + row * 310 },
              zIndex: saved?.zIndex ?? 2,
              data: {
                title: dir.name,
                filePath: dir.path,
                modified: dir.modified,
                color: String(saved?.data.color ?? defaultColor),
                collapsed: Boolean(saved?.data.collapsed ?? false),
                children,
                isDiskSynced: true,
                ...commonCallbacks,
              },
            });
          });

          const filesStartY = dirs.length > 0 ? 88 + Math.ceil(dirs.length / 3) * 310 + 24 : 88;
          files.forEach((f, idx) => {
            const id = `file:${normalizePath(f.path)}`;
            presentDiskIds.add(id);
            const saved = savedMap.get(id);
            const col = idx % 4;
            const row = Math.floor(idx / 4);
            diskNodes.push({
              id,
              type: "file",
              position: saved ? { x: saved.x, y: saved.y } : { x: 40 + col * 238, y: filesStartY + row * 225 },
              zIndex: saved?.zIndex ?? 2,
              data: {
                title: f.name,
                filePath: f.path,
                ext: f.ext,
                size: f.size,
                modified: f.modified,
                isDiskSynced: true,
                ...commonCallbacks,
              },
            });
          });
        }

        // Preserve manual nodes (notes, links, groups, and manually added external file cards)
        const manualNodes: Node<CanvasNodeData>[] = [];
        for (const n of savedMap.values()) {
          if (n.id.startsWith("dir:") || n.id.startsWith("file:")) continue;
          const nodeType =
            n.kind === "file" || n.kind === "group" || n.kind === "link" ? n.kind : "note";
          manualNodes.push({
            id: n.id,
            type: nodeType,
            position: { x: n.x, y: n.y },
            parentId: n.parentGroupId ?? undefined,
            zIndex: n.zIndex ?? (nodeType === "group" ? -1 : 3),
            style:
              n.width || n.height
                ? { width: n.width ?? undefined, height: n.height ?? undefined }
                : nodeType === "group"
                ? { width: 380, height: 260 }
                : undefined,
            data: {
              ...n.data,
              isDiskSynced: false,
              ...commonCallbacks,
            },
          });
        }

        const mergedNodes = [...manualNodes.filter((m) => m.type === "group"), ...diskNodes, ...manualNodes.filter((m) => m.type !== "group")];
        const validIds = new Set(mergedNodes.map((m) => m.id));
        const loadedEdges: Edge<CanvasEdgeData>[] = snap.edges
          .filter((e) => validIds.has(e.sourceId) && validIds.has(e.targetId))
          .map((e) => ({
            id: e.id,
            source: e.sourceId,
            target: e.targetId,
            type: "editable",
            label: e.label,
            markerEnd: { type: MarkerType.ArrowClosed },
            data: { label: e.label, onRename: renameEdgeById },
          }));

        setNodes(mergedNodes);
        setEdges(loadedEdges);
        setLoaded(true);

        const dirKey = `${projectId}::${currentDir}`;
        if (fitDoneForDirRef.current !== dirKey && mergedNodes.length > 0) {
          fitDoneForDirRef.current = dirKey;
          window.setTimeout(() => {
            fitView({ padding: 0.16, maxZoom: 1 });
          }, 80);
        }
      } catch (err) {
        if (!isCancelled()) {
          toast.error(`加载画布失败：${err}`);
          setLoaded(true);
        }
      } finally {
        if (!isCancelled()) {
          setSyncing(false);
          window.setTimeout(() => {
            hydratingRef.current = false;
          }, 120);
        }
      }
    },
    [
      projectId,
      currentDir,
      isHiddenByRule,
      patchNodeData,
      deleteNodeById,
      handleDrillDir,
      handleCreateFileInDir,
      onOpenFolderInWorkbench,
      handleDropFileToFolder,
      renameEdgeById,
      setNodes,
      setEdges,
      fitView,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    syncCanvasFromDisk(() => cancelled);
    return () => {
      cancelled = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [syncCanvasFromDisk, fsTick]);

  // Native OS drag-and-drop files onto canvas currentDir
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (!currentDir) return;
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setDragOverOs(true);
        } else if (event.payload.type === "leave") {
          setDragOverOs(false);
        } else if (event.payload.type === "drop") {
          setDragOverOs(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            try {
              const copied = await ipc.fsCopy(paths, currentDir);
              toast.success(`已将 ${copied.length} 个文件复制到当前目录并在画布更新`);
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
  }, [currentDir, bumpFsTick]);

  // Debounced auto-save (keeps off-screen saved positions from other drilled dirs)
  useEffect(() => {
    if (!loaded || hydratingRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const currentMap = new Map<string, SaveCanvasNodeInput>();
      for (const n of nodes) {
        const cleanData: Record<string, unknown> = {
          title: n.data.title,
          text: n.data.text,
          url: n.data.url,
          color: n.data.color,
          collapsed: n.data.collapsed,
          filePath: n.data.isDiskSynced ? undefined : n.data.filePath,
        };
        currentMap.set(n.id, {
          id: n.id,
          kind: n.type ?? "note",
          x: n.position.x,
          y: n.position.y,
          width: typeof n.style?.width === "number" ? n.style.width : n.measured?.width ?? null,
          height: typeof n.style?.height === "number" ? n.style.height : n.measured?.height ?? null,
          dataJson: JSON.stringify(cleanData),
          parentGroupId: n.parentId ?? null,
          zIndex: n.zIndex ?? (n.type === "group" ? -1 : 2),
        });
      }

      // Preserve saved positions of disk nodes belonging to other drilled directories
      for (const [id, meta] of savedMetaRef.current.entries()) {
        if (!currentMap.has(id) && (id.startsWith("dir:") || id.startsWith("file:"))) {
          currentMap.set(id, {
            id: meta.id,
            kind: meta.kind,
            x: meta.x,
            y: meta.y,
            width: meta.width,
            height: meta.height,
            dataJson: JSON.stringify(meta.data),
            parentGroupId: meta.parentGroupId,
            zIndex: meta.zIndex,
          });
        }
      }

      const saveNodes = Array.from(currentMap.values());
      const saveEdges: SaveCanvasEdgeInput[] = edges.map((e) => ({
        id: e.id,
        sourceId: e.source,
        targetId: e.target,
        label: String(e.data?.label ?? e.label ?? ""),
        styleJson: "{}",
      }));
      ipc.canvasSave(projectId, saveNodes, saveEdges).catch(() => {});
    }, 550);
  }, [nodes, edges, loaded, projectId]);

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            type: "editable",
            markerEnd: { type: MarkerType.ArrowClosed },
            data: { label: "", onRename: renameEdgeById },
          },
          eds
        )
      );
    },
    [setEdges, renameEdgeById]
  );

  const centerPos = () =>
    screenToFlowPosition({ x: window.innerWidth * 0.52, y: window.innerHeight * 0.45 });

  const addNoteCard = () => {
    const pos = centerPos();
    const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "note",
        position: { x: pos.x - 104, y: pos.y - 60 },
        zIndex: 3,
        data: {
          title: "新便签",
          text: "",
          color: NOTE_COLORS[0],
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
    ]);
  };

  const addLinkCard = () => {
    const pos = centerPos();
    const id = `link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      ...nds,
      {
        id,
        type: "link",
        position: { x: pos.x - 120, y: pos.y - 60 },
        zIndex: 3,
        data: {
          title: "参考网页",
          url: "https://",
          text: "",
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
    ]);
  };

  const addTopicGroup = () => {
    const pos = centerPos();
    const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNodes((nds) => [
      {
        id,
        type: "group",
        position: { x: pos.x - 190, y: pos.y - 130 },
        style: { width: 380, height: 260 },
        zIndex: -1,
        data: {
          title: "主题分组",
          projectId,
          onPatch: patchNodeData,
          onDelete: deleteNodeById,
        },
      },
      ...nds,
    ]);
  };

  const handleAutoLayout = () => {
    setNodes((nds) => computeAutoLayout(nds));
    window.setTimeout(() => fitView({ padding: 0.16, maxZoom: 1, duration: 280 }), 50);
    toast.success("已按目录与文件整齐排版");
  };

  const clearManualCards = () => {
    if (!window.confirm("确定清空所有手动添加的便签、网页链接、主题分组和连线吗？（真实本地文件夹与文件不会受到任何影响）")) {
      return;
    }
    setNodes((nds) => nds.filter((n) => n.data.isDiskSynced));
    setEdges([]);
    toast.success("已清空自定义卡片");
  };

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

  // Breadcrumbs inside activeRoot
  const breadcrumbs = useMemo(() => {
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

  const locateMatches = useMemo(() => {
    const q = locateQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => {
        const title = String(n.data.title ?? "").toLowerCase();
        const text = String(n.data.text ?? "").toLowerCase();
        const childHit = n.data.children?.some((c) => c.name.toLowerCase().includes(q));
        return title.includes(q) || text.includes(q) || childHit;
      })
      .slice(0, 8);
  }, [nodes, locateQuery]);

  const jumpToNode = (n: Node<CanvasNodeData>) => {
    setNodes((nds) => nds.map((item) => ({ ...item, selected: item.id === n.id })));
    setCenter(n.position.x + 125, n.position.y + 90, { zoom: 1, duration: 350 });
    setLocateOpen(false);
    setLocateQuery("");
  };

  const nodeTypes = useMemo(() => NODE_TYPES, []);
  const edgeTypes = useMemo(() => EDGE_TYPES, []);

  return (
    <div className="relative h-full w-full bg-[var(--bg-canvas)]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        deleteKeyCode={["Delete", "Backspace"]}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        <Controls position="bottom-left" className="!m-3 !overflow-hidden !rounded-lg !border !border-[var(--border-subtle)] !shadow-sm" />
        {nodes.length > 0 && (
          <MiniMap
            position="bottom-right"
            zoomable
            pannable
            className="!m-3 !overflow-hidden !rounded-lg !border !border-[var(--border-subtle)] !shadow-sm"
          />
        )}

        {/* Top-left Toolbar */}
        <Panel position="top-left" className="!m-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 p-1.5 shadow-sm backdrop-blur-xs">
            {locations.length > 1 && (
              <select
                value={activeRoot}
                onChange={(e) => {
                  setActiveRoot(e.target.value);
                  setCurrentDir(e.target.value);
                }}
                className="h-7 max-w-[140px] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 text-xs outline-none"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.path}>
                    {l.label}
                  </option>
                ))}
              </select>
            )}

            {breadcrumbs.length > 1 && (
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                title="返回上一级目录"
                onClick={() => setCurrentDir(breadcrumbs[breadcrumbs.length - 2].path)}
              >
                <ArrowLeft className="size-3.5" />
              </Button>
            )}

            {breadcrumbs.length > 0 && (
              <div className="flex items-center gap-0.5 rounded-md bg-[var(--bg-canvas)] px-1.5 py-1 text-[11px]">
                {breadcrumbs.map((seg, i) => (
                  <span key={seg.path} className="inline-flex items-center gap-0.5">
                    {i > 0 && <span className="text-[var(--text-muted)]">/</span>}
                    <button
                      type="button"
                      onClick={() => setCurrentDir(seg.path)}
                      className="max-w-[110px] truncate rounded px-1 hover:bg-[var(--bg-hover)] font-medium cursor-pointer"
                    >
                      {seg.label}
                    </button>
                  </span>
                ))}
              </div>
            )}

            {currentDir && <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />}

            {currentDir && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDiskPromptVal("新建文件夹");
                  setDiskPrompt({ kind: "mkdir", parentDir: currentDir, title: "在当前目录新建文件夹" });
                }}
              >
                <FolderPlus className="size-3.5 text-amber-500" />
                文件夹
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={addNoteCard}>
              <StickyNote className="size-3.5 text-amber-500" />
              便签
            </Button>
            <Button size="sm" variant="outline" onClick={addLinkCard}>
              <Link2 className="size-3.5 text-sky-500" />
              链接
            </Button>
            <Button size="sm" variant="outline" onClick={addTopicGroup}>
              <FolderPlus className="size-3.5 text-purple-500" />
              分组
            </Button>
            <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <Button size="sm" variant="ghost" onClick={handleAutoLayout} title="一键按网格整齐重排">
              <LayoutGrid className="size-3.5" />
              整齐排版
            </Button>
            <Button size="icon" variant="ghost" onClick={() => bumpFsTick()} title="刷新项目目录">
              <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
            </Button>
            <Button size="icon" variant="ghost" onClick={() => fitView({ padding: 0.16, maxZoom: 1 })} title="适应视图">
              <Maximize2 className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={clearManualCards}
              title="清空自定义便签/分组/连线（不删硬盘文件）"
              className="text-red-500 hover:bg-red-500/10"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </Panel>

        {/* Top-right node locator */}
        <Panel position="top-right" className="!m-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={locateQuery}
              onFocus={() => setLocateOpen(true)}
              onBlur={() => window.setTimeout(() => setLocateOpen(false), 180)}
              onChange={(e) => {
                setLocateQuery(e.target.value);
                setLocateOpen(true);
              }}
              placeholder="定位文件夹/文件/便签…"
              className="h-8 w-48 bg-[var(--bg-surface)]/95 pl-8 text-xs shadow-sm backdrop-blur-xs"
            />
            {locateOpen && locateMatches.length > 0 && (
              <div className="absolute right-0 mt-1 w-60 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-xl">
                {locateMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      jumpToNode(m);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                      {m.type === "folder" ? "📁" : m.type === "file" ? "📄" : m.type === "link" ? "🔗" : "📝"}
                    </span>
                    <span className="truncate">{String(m.data.title || "未命名")}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Panel>

        {/* Bottom-center hint pill (never overlaps Controls/MiniMap) */}
        <Panel position="bottom-center" className="!mb-3">
          <div className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 px-3 py-1 text-[10.5px] text-[var(--text-muted)] shadow-xs backdrop-blur-xs">
            实时映射本地目录 · 拖动圆点连线 · 拖文件入文件夹卡片即可移动 · 位置自动保存
          </div>
        </Panel>
      </ReactFlow>

      {/* No bound location empty hint overlay */}
      {locations.length === 0 && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-6 text-center shadow-sm backdrop-blur-xs">
            <FolderOpen className="size-9 text-[var(--accent)] opacity-75" />
            <div>
              <div className="text-sm font-semibold">尚未绑定项目本地文件夹</div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                绑定目录后，画布会自动将文件夹与图片生成卡片并记忆摆放位置；你也可以直接点左上角添加便签或链接。
              </p>
            </div>
            {onBindLocation && (
              <Button variant="primary" size="sm" onClick={onBindLocation}>
                <FolderPlus className="size-3.5" />
                绑定本地文件夹
              </Button>
            )}
          </div>
        </div>
      )}

      {/* OS Drag-Drop overlay */}
      {dragOverOs && currentDir && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--accent)]/12 backdrop-blur-[1px]">
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-8 py-5 text-sm font-semibold text-[var(--accent)] shadow-lg">
            松开即可将文件复制到「{basename(currentDir)}」并显示在画布上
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
    </div>
  );
}

export function ProjectCanvas(props: ProjectCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}
