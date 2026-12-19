import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ExternalLink,
  FolderSearch,
  Loader2,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type FolderStats } from "@/lib/ipc";
import { classifyExt, getFileTypeMeta } from "@/lib/fileTypes";
import { formatBytes, formatDateTime, formatRelativeTime } from "@/lib/format";
import { useUiStore } from "@/stores/useUiStore";
import { useFileStore } from "@/stores/useFileStore";
import { Button } from "./ui/Button";
import { ErrorBoundary } from "./ErrorBoundary";
import { FileTypeIcon } from "./FileTypeIcon";
const ImagePreviewer = lazy(() =>
  import("@/features/previewers/ImagePreviewer").then((m) => ({ default: m.ImagePreviewer }))
);
const PdfPreviewer = lazy(() =>
  import("@/features/previewers/PdfPreviewer").then((m) => ({ default: m.PdfPreviewer }))
);
const TextMarkdownPreviewer = lazy(() =>
  import("@/features/previewers/TextMarkdownPreviewer").then((m) => ({
    default: m.TextMarkdownPreviewer,
  }))
);
const DocxPreviewer = lazy(() =>
  import("@/features/previewers/DocxPreviewer").then((m) => ({ default: m.DocxPreviewer }))
);
const SpreadsheetPreviewer = lazy(() =>
  import("@/features/previewers/SpreadsheetPreviewer").then((m) => ({
    default: m.SpreadsheetPreviewer,
  }))
);
const PptxPreviewer = lazy(() =>
  import("@/features/previewers/PptxPreviewer").then((m) => ({ default: m.PptxPreviewer }))
);
const ArchivePreviewer = lazy(() =>
  import("@/features/previewers/ArchivePreviewer").then((m) => ({ default: m.ArchivePreviewer }))
);
const MediaPreviewer = lazy(() =>
  import("@/features/previewers/MediaPreviewer").then((m) => ({ default: m.MediaPreviewer }))
);

export function QuickPreviewDrawer() {
  const {
    previewTarget,
    previewWidth,
    previewFullscreen,
    setPreviewTarget,
    setPreviewWidth,
    setPreviewFullscreen,
  } = useUiStore();
  const fsTick = useFileStore((s) => s.fsTick);

  const [folderStats, setFolderStats] = useState<FolderStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const prevPathRef = useRef<string>("");
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const startedInsideRef = useRef(false);
  const downPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => () => resizeCleanupRef.current?.(), []);

  useEffect(() => {
    if (!previewTarget) {
      prevPathRef.current = "";
      return;
    }
    setError(null);
    if (prevPathRef.current !== previewTarget.path) {
      prevPathRef.current = previewTarget.path;
      setFolderStats(null);
    }

    if (!previewTarget.isDir) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    ipc
      .fsFolderStats(previewTarget.path)
      .then((stats) => !cancelled && setFolderStats(stats))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [previewTarget, fsTick]);

  useEffect(() => {
    if (!previewTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (previewFullscreen) {
        setPreviewFullscreen(false);
        return;
      }
      if (document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"]')) {
        return;
      }
      setPreviewTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewTarget, previewFullscreen, setPreviewFullscreen, setPreviewTarget]);

  // Dismiss non-fullscreen preview drawer when clicking anywhere outside (ignoring drags, menus, modals & toasts)
  useEffect(() => {
    if (!previewTarget || previewFullscreen) return;
    const isExemptTarget = (target: EventTarget | null) => {
      if (target instanceof Node && asideRef.current?.contains(target)) return true;
      if (
        target instanceof Element &&
        target.closest('[role="menu"], [role="dialog"], [aria-modal="true"], [data-sonner-toaster]')
      ) {
        return true;
      }
      return false;
    };
    const onPointerDown = (e: PointerEvent) => {
      startedInsideRef.current = isExemptTarget(e.target);
      downPosRef.current = { x: e.clientX, y: e.clientY };
    };
    const onClick = (e: MouseEvent) => {
      if (startedInsideRef.current) {
        startedInsideRef.current = false;
        return;
      }
      if (downPosRef.current && Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y) > 6) {
        return;
      }
      if (isExemptTarget(e.target)) return;
      const beforeTarget = useUiStore.getState().previewTarget;
      queueMicrotask(() => {
        if (useUiStore.getState().previewTarget === beforeTarget) {
          setPreviewTarget(null);
        }
      });
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [previewTarget, previewFullscreen, setPreviewTarget]);

  if (!previewTarget) return null;

  const ext = previewTarget.ext.toLowerCase().replace(/^\./, "");
  const cat = previewTarget.isDir ? "dir" : classifyExt(ext);
  const typeMeta = getFileTypeMeta(ext);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizeCleanupRef.current?.();
    const handle = e.currentTarget;
    handle.setPointerCapture?.(e.pointerId);
    const startX = e.clientX;
    const startWidth = previewWidth;
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      window.removeEventListener("blur", cleanup);
      resizeCleanupRef.current = null;
    };
    const onMove = (ev: PointerEvent) => {
      setPreviewWidth(startWidth + (startX - ev.clientX));
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
    window.addEventListener("blur", cleanup);
  };

  const openExternal = () =>
    ipc.fsOpen(previewTarget.path).catch((e) => toast.error(String(e)));
  const revealExternal = () =>
    ipc.fsReveal(previewTarget.path).catch((e) => toast.error(String(e)));

  const renderFallback = (hint?: string) => (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/50 px-5 py-10 text-center">
      <FileTypeIcon ext={previewTarget.ext} className="size-10" />
      <div>
        <div className="text-sm font-medium text-[var(--text-primary)]">{previewTarget.name}</div>
        <div className="mt-1 text-xs text-[var(--text-muted)]">
          {typeMeta.label} · {formatBytes(previewTarget.size)}
        </div>
        {hint && <p className="mt-2 max-w-xs text-xs text-[var(--text-secondary)]">{hint}</p>}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <Button variant="primary" size="sm" onClick={openExternal}>
          <ExternalLink className="size-3.5" />
          用默认程序打开
        </Button>
        <Button variant="outline" size="sm" onClick={revealExternal}>
          <FolderSearch className="size-3.5" />
          定位文件
        </Button>
      </div>
    </div>
  );

  const renderBody = () => {
    if (cat === "dir") {
      if (loading) {
        return (
          <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
            <Loader2 className="size-4 animate-spin" />
            <span>正在加载文件夹概览…</span>
          </div>
        );
      }
      if (error) {
        return (
          <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400">
            {error}
          </div>
        );
      }
      if (!folderStats) return null;
      return (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-2 @[340px]:grid-cols-3">
            <div className="lg-card p-3">
              <div className="text-[11px] text-[var(--text-muted)]">文件数</div>
              <div className="mt-0.5 text-[15px] font-semibold tabular-nums">
                {folderStats.fileCount}
              </div>
            </div>
            <div className="lg-card p-3">
              <div className="text-[11px] text-[var(--text-muted)]">子文件夹</div>
              <div className="mt-0.5 text-[15px] font-semibold tabular-nums">
                {folderStats.dirCount}
              </div>
            </div>
            <div className="lg-card col-span-2 p-3 @[340px]:col-span-1">
              <div className="text-[11px] text-[var(--text-muted)]">总体积</div>
              <div className="mt-0.5 text-[15px] font-semibold tabular-nums">
                {formatBytes(folderStats.totalBytes)}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                近 14 天改动文件
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {folderStats.recentFiles.length} 个
              </span>
            </div>
            {folderStats.recentFiles.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">14 天内无文件改动</p>
            ) : (
              <div className="flex flex-col gap-0.5">
                {folderStats.recentFiles.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setPreviewTarget(f, previewTarget.projectId)}
                    onDoubleClick={() => ipc.fsOpen(f.path).catch(() => {})}
                    className="flex h-8 items-center gap-2 rounded-lg px-2 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <FileTypeIcon ext={f.ext} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px]">{f.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatRelativeTime(f.modified)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (cat === "image") {
      return <ImagePreviewer path={previewTarget.path} name={previewTarget.name} />;
    }
    if (cat === "pdf") {
      return <PdfPreviewer path={previewTarget.path} />;
    }
    if (cat === "text" || cat === "markdown") {
      return <TextMarkdownPreviewer path={previewTarget.path} ext={ext} />;
    }
    if (cat === "word") {
      if (ext === "docx" || ext === "dotx" || ext === "docm") {
        return <DocxPreviewer key={previewTarget.path} path={previewTarget.path} />;
      }
      return renderFallback("旧版二进制文档（.doc/.wps/.rtf）暂不支持离线解析，请使用系统默认应用打开。");
    }
    if (cat === "excel") {
      if (["xlsx", "xls", "xlsm", "xlsb", "csv"].includes(ext)) {
        return <SpreadsheetPreviewer path={previewTarget.path} />;
      }
      return renderFallback("该表格格式暂不支持内置解析，请使用系统默认程序打开。");
    }
    if (cat === "ppt") {
      if (ext === "pptx") {
        return <PptxPreviewer path={previewTarget.path} />;
      }
      return renderFallback("旧版演示文稿（.ppt/.dps）暂不支持离线解析，请使用系统默认应用打开。");
    }
    if (cat === "archive") {
      const nameLower = previewTarget.name.toLowerCase();
      if (
        nameLower.endsWith(".tar.gz") ||
        ["zip", "rar", "7z", "tar", "gz", "tgz"].includes(ext)
      ) {
        return <ArchivePreviewer path={previewTarget.path} />;
      }
      return renderFallback("当前压缩包格式暂不支持内置浏览目录，请用系统默认程序打开。");
    }
    if (cat === "video" || cat === "audio") {
      return <MediaPreviewer path={previewTarget.path} name={previewTarget.name} ext={ext} />;
    }

    return renderFallback();
  };

  const panel = (
    <aside
      ref={asideRef}
      aria-label={`预览：${previewTarget.name}`}
      data-no-print="true"
      data-preview-drawer="true"
      className={
        previewFullscreen
          ? "fixed inset-2 z-50 flex flex-col rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-surface-strong)] shadow-2xl backdrop-blur-2xl"
          : "relative flex max-w-[45vw] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--glass-surface-strong)] backdrop-blur-xl"
      }
      style={previewFullscreen ? undefined : { width: previewWidth }}
    >
      {!previewFullscreen && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整预览面板宽度"
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setPreviewWidth(previewWidth + 24);
            if (e.key === "ArrowRight") setPreviewWidth(previewWidth - 24);
          }}
          title="拖拽调整预览面板宽度"
          className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-[var(--accent)]/25 focus:bg-[var(--accent)]/35 focus:outline-none"
        />
      )}

      {/* Header */}
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <FileTypeIcon ext={previewTarget.ext} isDir={previewTarget.isDir} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold" title={previewTarget.path}>
            {previewTarget.name}
          </div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {previewTarget.isDir
              ? "文件夹概览"
              : `${typeMeta.label} · ${formatBytes(previewTarget.size)}${
                  previewTarget.modified ? ` · ${formatDateTime(previewTarget.modified)}` : ""
                }`}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            title="用系统默认程序打开"
            aria-label="用系统默认程序打开"
            onClick={openExternal}
          >
            <ExternalLink className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title="在文件管理器中定位"
            aria-label="在文件管理器中定位"
            onClick={revealExternal}
          >
            <FolderSearch className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={previewFullscreen ? "退出全屏" : "全屏预览"}
            aria-label={previewFullscreen ? "退出全屏" : "全屏预览"}
            onClick={() => setPreviewFullscreen(!previewFullscreen)}
          >
            {previewFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title="关闭预览"
            aria-label="关闭预览"
            onClick={() => setPreviewTarget(null)}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="@container flex-1 overflow-y-auto p-3.5">
        <ErrorBoundary
          resetKey={previewTarget.path}
          title="预览组件加载失败"
          extraAction={
            <Button size="sm" variant="outline" onClick={openExternal}>
              <ExternalLink className="size-3.5" />
              用默认程序打开
            </Button>
          }
        >
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="size-4 animate-spin" />
                <span>加载预览组件…</span>
              </div>
            }
          >
            {renderBody()}
          </Suspense>
        </ErrorBoundary>
      </div>
    </aside>
  );

  return previewFullscreen ? createPortal(panel, document.body) : panel;
}
