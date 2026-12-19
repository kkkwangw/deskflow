import { useEffect, useState } from "react";
import {
  ExternalLink,
  FolderSearch,
  GitBranch,
  Loader2,
  Maximize2,
  Minimize2,
  PackageCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type DeliveryWithFiles,
  type FolderStats,
  type VersionGroupWithMembers,
} from "@/lib/ipc";
import { classifyExt, getFileTypeMeta } from "@/lib/fileTypes";
import { formatBytes, formatDateTime, formatRelativeTime, normalizePath } from "@/lib/format";
import { useUiStore } from "@/stores/useUiStore";
import { useFileStore } from "@/stores/useFileStore";
import { Button } from "./ui/Button";
import { FileTypeIcon } from "./FileTypeIcon";
import { ImagePreviewer } from "@/features/previewers/ImagePreviewer";
import { PdfPreviewer } from "@/features/previewers/PdfPreviewer";
import { TextMarkdownPreviewer } from "@/features/previewers/TextMarkdownPreviewer";
import { DocxPreviewer } from "@/features/previewers/DocxPreviewer";
import { SpreadsheetPreviewer } from "@/features/previewers/SpreadsheetPreviewer";
import { PptxPreviewer } from "@/features/previewers/PptxPreviewer";
import { ArchivePreviewer } from "@/features/previewers/ArchivePreviewer";
import { MediaPreviewer } from "@/features/previewers/MediaPreviewer";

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
  const [versions, setVersions] = useState<VersionGroupWithMembers[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryWithFiles[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!previewTarget) return;
    setError(null);
    setFolderStats(null);
    setVersions([]);
    setDeliveries([]);

    if (!previewTarget.isDir) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    Promise.all([
      ipc.fsFolderStats(previewTarget.path),
      previewTarget.projectId
        ? ipc.versionGroupsList(previewTarget.projectId).catch(() => [])
        : Promise.resolve([]),
      previewTarget.projectId
        ? ipc.deliveriesList(previewTarget.projectId).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([stats, vgroups, dels]) => {
        if (cancelled) return;
        setFolderStats(stats);
        const dirNorm = normalizePath(previewTarget.path);
        setVersions(
          vgroups.filter((vg) =>
            vg.members.some((m) => normalizePath(m.filePath).startsWith(dirNorm))
          )
        );
        setDeliveries(
          dels.filter((d) =>
            d.files.some((f) => normalizePath(f.sourcePath).startsWith(dirNorm))
          )
        );
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [previewTarget, fsTick]);

  if (!previewTarget) return null;

  const ext = previewTarget.ext.toLowerCase().replace(/^\./, "");
  const cat = previewTarget.isDir ? "dir" : classifyExt(ext);
  const typeMeta = getFileTypeMeta(ext);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = previewWidth;
    const onMove = (ev: MouseEvent) => {
      setPreviewWidth(startWidth + (startX - ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const openExternal = () =>
    ipc.fsOpen(previewTarget.path).catch((e) => toast.error(String(e)));
  const revealExternal = () =>
    ipc.fsReveal(previewTarget.path).catch((e) => toast.error(String(e)));

  const renderFallback = (hint?: string) => (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-5 py-10 text-center">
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
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </div>
        );
      }
      if (!folderStats) return null;
      return (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">文件数</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
                {folderStats.fileCount}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">子文件夹</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
                {folderStats.dirCount}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
              <div className="text-[11px] text-[var(--text-muted)]">总体积</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums">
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
                    className="flex h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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

          {versions.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <GitBranch className="size-3.5" />
                <span>关联版本组 ({versions.length})</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {versions.map((vg) => {
                  const finalM = vg.members.find((m) => m.isFinal === 1);
                  return (
                    <div
                      key={vg.id}
                      className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium">{vg.name}</span>
                      <span className="text-[var(--text-muted)]">
                        {vg.members.length} 个版本 ·{" "}
                        {finalM ? `已定稿(${finalM.versionLabel})` : "未定稿"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {deliveries.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <PackageCheck className="size-3.5" />
                <span>相关交付记录 ({deliveries.length})</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {deliveries.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium">{d.title}</span>
                    <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                      {formatRelativeTime(d.sentAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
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
        return <DocxPreviewer path={previewTarget.path} />;
      }
      return renderFallback("旧版二进制文档（.doc/.wps/.rtf）暂不支持纯离线解析，请使用系统默认应用打开或另存为 .docx。");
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
      return renderFallback("旧版演示文稿（.ppt/.dps）暂不支持纯离线解析，请使用系统默认应用打开或另存为 .pptx。");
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

  return (
    <aside
      data-no-print="true"
      className={
        previewFullscreen
          ? "fixed inset-0 top-10 z-40 flex flex-col bg-[var(--bg-surface)]"
          : "relative flex shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      }
      style={previewFullscreen ? undefined : { width: previewWidth }}
    >
      {!previewFullscreen && (
        <div
          onMouseDown={startResize}
          title="拖拽调整预览面板宽度"
          className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-[var(--accent)]/25"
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
          <Button size="icon" variant="ghost" title="用系统默认程序打开" onClick={openExternal}>
            <ExternalLink className="size-3.5" />
          </Button>
          <Button size="icon" variant="ghost" title="在文件管理器中定位" onClick={revealExternal}>
            <FolderSearch className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={previewFullscreen ? "退出全屏" : "全屏预览"}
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
            onClick={() => setPreviewTarget(null)}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3">{renderBody()}</div>
    </aside>
  );
}
