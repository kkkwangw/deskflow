import { useEffect, useMemo, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Archive,
  Check,
  ExternalLink,
  Eye,
  FolderPlus,
  FolderSearch,
  Inbox,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type DeskItemRecord, type DetectedChannel } from "@/lib/ipc";
import { classifyExt } from "@/lib/fileTypes";
import { formatBytes, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useDeskStore, type DeskChannelConfig } from "@/stores/useDeskStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Dialog";
import { FileTypeIcon } from "@/components/FileTypeIcon";

function extOf(name: string) {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function formatRenamedWithSource(item: DeskItemRecord): string {
  const name = item.name;
  const dotIdx = !item.isDir ? name.lastIndexOf(".") : -1;
  const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const ext = dotIdx > 0 ? name.slice(dotIdx) : "";
  const dateStr = (item.receivedAt || new Date().toISOString()).slice(5, 10);
  const cleanSource = (item.sourceLabel || "案头").replace(/[\\/:*?"<>|]/g, "_").slice(0, 18);
  return `${stem}（来自 ${cleanSource} ${dateStr}）${ext}`;
}

function matchCategory(item: DeskItemRecord, category: string) {
  if (category === "all") return true;
  if (item.isDir === 1) return category === "other";
  const cat = classifyExt(extOf(item.name));
  if (category === "media") return cat === "video" || cat === "audio";
  if (category === "other") return cat === "other" || cat === "text" || cat === "markdown";
  return cat === category;
}

const CAT_FILTERS = [
  { id: "all", label: "全部" },
  { id: "word", label: "Word" },
  { id: "excel", label: "表格" },
  { id: "ppt", label: "PPT" },
  { id: "pdf", label: "PDF" },
  { id: "image", label: "图片" },
  { id: "archive", label: "压缩包" },
  { id: "media", label: "音视频" },
  { id: "other", label: "其他" },
];

export function DeskPage() {
  const {
    items,
    channels,
    filterPrefs,
    shellStatus,
    scanning,
    saveChannels,
    detectChannels,
    scanAllChannels,
    scanSingleChannel,
    addItems,
    archiveItem,
    updateStatus,
    deleteItem,
    clearPlaced,
    setFilterCategory,
    toggleShellMenu,
  } = useDeskStore();
  const { projects, locations } = useProjectStore();
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);

  const [statusTab, setStatusTab] = useState<"new" | "placed" | "ignored">("new");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dragOverOs, setDragOverOs] = useState(false);

  // Channel management dialog
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [detected, setDetected] = useState<DetectedChannel[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [shellBusy, setShellBusy] = useState(false);

  // Archive dialog (single or batch)
  const [archiveTargets, setArchiveTargets] = useState<DeskItemRecord[]>([]);
  const [targetProjectId, setTargetProjectId] = useState("");
  const [destDir, setDestDir] = useState("");
  const [subfolder, setSubfolder] = useState("");
  const [moveFile, setMoveFile] = useState(true);
  const [autoRename, setAutoRename] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);

  // Native OS external drag-drop into Desk Inbox
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (event.payload.type === "over" || event.payload.type === "enter") {
          setDragOverOs(true);
        } else if (event.payload.type === "leave") {
          setDragOverOs(false);
        } else if (event.payload.type === "drop") {
          setDragOverOs(false);
          const paths = event.payload.paths;
          if (paths.length > 0) {
            try {
              const created = await addItems(
                paths.map((p) => ({
                  path: p,
                  sourceKind: "drop",
                  sourceLabel: "拖拽导入",
                }))
              );
              toast.success(
                created.length > 0
                  ? `已将 ${created.length} 个文件加入案头待整理`
                  : "拖入的文件已在待整理列表中"
              );
            } catch (e) {
              toast.error(String(e));
            }
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, [addItems]);

  const counts = useMemo(
    () => ({
      new: items.filter((i) => i.status === "new").length,
      placed: items.filter((i) => i.status === "placed").length,
      ignored: items.filter((i) => i.status === "ignored").length,
    }),
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (it.status !== statusTab) return false;
      if (!matchCategory(it, filterPrefs.category)) return false;
      if (
        q &&
        !it.name.toLowerCase().includes(q) &&
        !it.sourceLabel.toLowerCase().includes(q) &&
        !it.path.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, statusTab, filterPrefs.category, query]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((it) => selectedIds.includes(it.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visSet = new Set(filtered.map((f) => f.id));
      setSelectedIds((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((f) => f.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const projectNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) m.set(p.id, p.name);
    return m;
  }, [projects]);

  const handleAddLocalFiles = async () => {
    const paths = await ipc.pickFiles("添加本地文件到案头");
    if (paths.length === 0) return;
    try {
      const created = await addItems(
        paths.map((p) => ({
          path: p,
          sourceKind: "manual",
          sourceLabel: "手动添加",
        }))
      );
      toast.success(created.length ? `已加入 ${created.length} 个文件` : "选中文件已在待整理列表中");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleScanAll = async () => {
    if (channels.length === 0) {
      setChannelModalOpen(true);
      toast.info("请先配置或自动探测收件频道目录");
      return;
    }
    try {
      const added = await scanAllChannels(7);
      toast.success(added > 0 ? `扫描完成，新增 ${added} 个待整理文件` : "扫描完成，暂无新文件");
    } catch (e) {
      toast.error(`扫描失败：${e}`);
    }
  };

  const handleDetect = async () => {
    setDetecting(true);
    try {
      const list = await detectChannels();
      setDetected(list);
      if (list.length === 0) toast.info("未自动探测到微信/企微/QQ 或下载目录");
    } catch (e) {
      toast.error(String(e));
    } finally {
      setDetecting(false);
    }
  };

  const addChannelConfig = async (cfg: Omit<DeskChannelConfig, "id" | "watch">) => {
    const dup = channels.some((c) => c.path.toLowerCase() === cfg.path.toLowerCase());
    if (dup) {
      toast.info("该目录已在频道列表中");
      return;
    }
    const next: DeskChannelConfig[] = [
      ...channels,
      {
        ...cfg,
        id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        watch: true,
      },
    ];
    await saveChannels(next);
    toast.success(`已添加频道：${cfg.label}`);
  };

  const handleAddManualChannel = async () => {
    const dir = await ipc.pickDirectory("选择要监听的收件目录");
    if (!dir) return;
    const label = dir.split(/[\\/]/).pop() || dir;
    await addChannelConfig({ kind: "custom", label, path: dir });
  };

  const openArchive = (targets: DeskItemRecord[]) => {
    if (targets.length === 0) return;
    setArchiveTargets(targets);
    setSubfolder("");
    setMoveFile(true);
    const firstProj = projects[0];
    if (firstProj) {
      setTargetProjectId(firstProj.id);
      const loc =
        locations.find((l) => l.projectId === firstProj.id && l.isPrimary === 1) ??
        locations.find((l) => l.projectId === firstProj.id);
      setDestDir(loc?.path ?? "");
    } else {
      setTargetProjectId("");
      setDestDir("");
    }
  };

  const onSelectArchiveProject = (pid: string) => {
    setTargetProjectId(pid);
    if (!pid) return;
    const loc =
      locations.find((l) => l.projectId === pid && l.isPrimary === 1) ??
      locations.find((l) => l.projectId === pid);
    if (loc) setDestDir(loc.path);
  };

  const confirmArchive = async () => {
    if (archiveTargets.length === 0) return;
    const base = destDir.trim();
    if (!base) {
      toast.error("请选择归档目标目录");
      return;
    }
    const sep = base.includes("\\") ? "\\" : "/";
    const finalDest = subfolder.trim()
      ? `${base.replace(/[\\/]+$/, "")}${sep}${subfolder.trim().replace(/^[\\/]+/, "")}`
      : base;

    setArchiveBusy(true);
    let ok = 0;
    try {
      for (const target of archiveTargets) {
        await archiveItem(target.id, targetProjectId || null, finalDest, moveFile);
        if (autoRename) {
          const archived = useDeskStore.getState().items.find((x) => x.id === target.id);
          if (archived?.path) {
            const newName = formatRenamedWithSource(target);
            try {
              await ipc.fsRename(archived.path, newName);
            } catch {
              // Ignore rename collisions gracefully
            }
          }
        }
        ok++;
      }
      toast.success(
        `已${moveFile ? "移动" : "复制"}并归档 ${ok} 个文件到目标目录${autoRename ? "（已附加来源与日期）" : ""}`
      );
      setSelectedIds([]);
      setArchiveTargets([]);
    } catch (e) {
      toast.error(`归档失败（已完成 ${ok} 项）：${e}`);
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleBatchIgnore = async () => {
    for (const id of selectedIds) {
      await updateStatus(id, "ignored");
    }
    toast.success(`已忽略 ${selectedIds.length} 项`);
    setSelectedIds([]);
  };

  const handleBatchDelete = async () => {
    if (!window.confirm(`确认移除选中的 ${selectedIds.length} 条案头记录吗？（不会删除硬盘原文件）`)) return;
    for (const id of selectedIds) {
      await deleteItem(id);
    }
    toast.success(`已移除 ${selectedIds.length} 条记录`);
    setSelectedIds([]);
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Header */}
      <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[17px] font-semibold">案头收发台</h1>
            <p className="text-xs text-[var(--text-muted)]">
              集中接收微信、企微、QQ、下载目录及拖入文件，支持多选批量归档与自动来源命名。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setChannelModalOpen(true)}>
              <Settings2 className="size-3.5" />
              频道设置 ({channels.length})
            </Button>
            <Button size="sm" variant="outline" onClick={handleScanAll} disabled={scanning}>
              {scanning ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              立即扫描频道
            </Button>
            <Button size="sm" variant="primary" onClick={handleAddLocalFiles}>
              <Plus className="size-3.5" />
              添加本地文件
            </Button>
          </div>
        </div>

        {/* Status tabs + search */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "new", label: "待整理", count: counts.new },
                { id: "placed", label: "已归档", count: counts.placed },
                { id: "ignored", label: "已忽略", count: counts.ignored },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setStatusTab(t.id);
                  setSelectedIds([]);
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors cursor-pointer",
                  statusTab === t.id
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                )}
              >
                <span>{t.label}</span>
                <span className="tabular-nums text-[11px] opacity-75">{t.count}</span>
              </button>
            ))}
            {(statusTab === "placed" || statusTab === "ignored") &&
              (counts.placed > 0 || counts.ignored > 0) && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-2 h-7 text-xs text-[var(--text-muted)]"
                  onClick={async () => {
                    await clearPlaced();
                    toast.success("已清空已归档与已忽略记录（本地文件保留）");
                  }}
                >
                  清空历史记录
                </Button>
              )}
          </div>

          <div className="relative w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件名或来源…"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Category filter pills + select all */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {CAT_FILTERS.map((cf) => (
              <button
                key={cf.id}
                type="button"
                onClick={() => setFilterCategory(cf.id)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11.5px] cursor-pointer transition-colors",
                  filterPrefs.category === cf.id
                    ? "bg-[var(--text-primary)] text-[var(--bg-surface)] font-medium"
                    : "bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-active)]"
                )}
              >
                {cf.label}
              </button>
            ))}
          </div>
          {filtered.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAll}
                className="accent-[var(--accent)]"
              />
              全选当前列表 ({filtered.length})
            </label>
          )}
        </div>
      </div>

      {/* Item list */}
      <div className="flex-1 overflow-y-auto p-4">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
            <Inbox className="size-10 opacity-35" />
            <p className="text-xs">
              {statusTab === "new"
                ? "案头很清爽！可直接拖入文件，或点击「添加本地文件」/「频道设置」开始收件。"
                : "暂无该状态下的记录"}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-5xl flex-col gap-2">
            {filtered.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  className={cn(
                    "group flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-[var(--bg-canvas)] px-3.5 py-2.5 transition-colors",
                    checked
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/25"
                      : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(item.id)}
                      className="size-3.5 shrink-0 accent-[var(--accent)] cursor-pointer"
                    />
                    <FileTypeIcon ext={extOf(item.name)} isDir={item.isDir === 1} className="size-5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium" title={item.path}>
                          {item.name}
                        </span>
                        <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                          {item.sourceLabel}
                        </span>
                        {item.targetProjectId && projectNameMap.has(item.targetProjectId) && (
                          <span className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] text-emerald-700 dark:text-emerald-400">
                            → {projectNameMap.get(item.targetProjectId)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        {item.isDir === 0 && <span className="tabular-nums">{formatBytes(item.size)}</span>}
                        <span className="tabular-nums">{formatRelativeTime(item.receivedAt)}</span>
                        <span className="max-w-[360px] truncate" title={item.path}>
                          {item.path}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      title="预览"
                      onClick={() =>
                        setPreviewTarget({
                          name: item.name,
                          path: item.path,
                          isDir: item.isDir === 1,
                          size: item.size,
                          modified: null,
                          ext: extOf(item.name),
                        })
                      }
                    >
                      <Eye className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="系统打开"
                      onClick={() => ipc.fsOpen(item.path).catch((e) => toast.error(String(e)))}
                    >
                      <ExternalLink className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="定位文件"
                      onClick={() => ipc.fsReveal(item.path).catch((e) => toast.error(String(e)))}
                    >
                      <FolderSearch className="size-3.5" />
                    </Button>

                    {statusTab === "new" && (
                      <>
                        <Button size="sm" variant="primary" onClick={() => openArchive([item])}>
                          <Archive className="size-3.5" />
                          归档到项目
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="忽略"
                          onClick={() => updateStatus(item.id, "ignored")}
                        >
                          <X className="size-3.5 text-[var(--text-muted)]" />
                        </Button>
                      </>
                    )}
                    {statusTab !== "new" && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="恢复为待整理"
                        onClick={() => updateStatus(item.id, "new")}
                      >
                        <RotateCcw className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      title="移除记录（不删除原文件）"
                      onClick={() => deleteItem(item.id)}
                    >
                      <Trash2 className="size-3.5 text-[var(--text-muted)] hover:text-red-500" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Batch action bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--accent-soft)] px-5 py-2.5 text-xs">
          <span className="font-medium text-[var(--accent)]">
            已选中 {selectedIds.length} 项
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {statusTab === "new" && (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() =>
                    openArchive(items.filter((i) => selectedIds.includes(i.id)))
                  }
                >
                  <Archive className="size-3.5" />
                  批量归档到项目
                </Button>
                <Button size="sm" variant="outline" onClick={handleBatchIgnore}>
                  批量忽略
                </Button>
              </>
            )}
            <Button size="sm" variant="danger" onClick={handleBatchDelete}>
              批量删除记录
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
              取消选择
            </Button>
          </div>
        </div>
      )}

      {/* OS Drag-Drop overlay */}
      {dragOverOs && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[var(--accent)]/12 backdrop-blur-[1px]">
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-8 py-5 text-sm font-semibold text-[var(--accent)] shadow-lg">
            松开即可将文件加入案头待整理
          </div>
        </div>
      )}

      {/* Channel management dialog */}
      <Dialog
        open={channelModalOpen}
        onClose={() => setChannelModalOpen(false)}
        title="收件频道与系统集成设置"
        maxWidth="max-w-2xl"
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" onClick={handleDetect} disabled={detecting}>
              {detecting ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
              自动探测微信 / 企微 / QQ / 下载目录
            </Button>
            <Button size="sm" variant="outline" onClick={handleAddManualChannel}>
              <FolderPlus className="size-3.5" />
              手动添加目录
            </Button>
          </div>

          {detected.length > 0 && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/25 p-3">
              <div className="mb-2 text-xs font-semibold text-[var(--accent)]">
                探测到的本地目录 ({detected.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {detected.map((d) => {
                  const alreadyAdded = channels.some(
                    (c) => c.path.toLowerCase() === d.path.toLowerCase()
                  );
                  return (
                    <div
                      key={d.path}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium">
                          {d.label}
                          {d.account ? ` (${d.account})` : ""}
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-muted)]">{d.path}</div>
                      </div>
                      <Button
                        size="sm"
                        variant={alreadyAdded ? "ghost" : "outline"}
                        disabled={alreadyAdded}
                        onClick={() =>
                          addChannelConfig({
                            kind: d.kind,
                            label: d.account ? `${d.label}(${d.account})` : d.label,
                            path: d.path,
                            account: d.account,
                          })
                        }
                      >
                        {alreadyAdded ? (
                          <>
                            <Check className="size-3.5" />
                            已添加
                          </>
                        ) : (
                          "添加"
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">
              已配置频道 ({channels.length})
            </div>
            {channels.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border-strong)] py-6 text-center text-xs text-[var(--text-muted)]">
                尚未配置频道，点击上方按钮自动探测或手动添加。
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {channels.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{ch.label}</div>
                      <div className="truncate text-[11px] text-[var(--text-muted)]">{ch.path}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ch.watch}
                          onChange={(e) => {
                            const next = channels.map((x) =>
                              x.id === ch.id ? { ...x, watch: e.target.checked } : x
                            );
                            saveChannels(next);
                          }}
                          className="accent-[var(--accent)]"
                        />
                        实时监听
                      </label>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={async () => {
                          const n = await scanSingleChannel(ch, 7);
                          toast.success(`近 7 天扫描完成，新增 ${n} 个文件`);
                        }}
                      >
                        扫近7天
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="移除频道"
                        onClick={() => saveChannels(channels.filter((x) => x.id !== ch.id))}
                      >
                        <Trash2 className="size-3.5 text-[var(--text-muted)] hover:text-red-500" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {shellStatus.supported && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold">Windows 资源管理器右键菜单</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    在文件或文件夹上右键可直接「发送到 Deskflow 案头」（写入当前用户 HKCU 注册表）。
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={shellStatus.enabled ? "outline" : "primary"}
                  disabled={shellBusy}
                  onClick={async () => {
                    setShellBusy(true);
                    try {
                      await toggleShellMenu(!shellStatus.enabled);
                      toast.success(
                        !shellStatus.enabled ? "已启用右键发送菜单" : "已移除右键发送菜单"
                      );
                    } catch (e) {
                      toast.error(String(e));
                    } finally {
                      setShellBusy(false);
                    }
                  }}
                >
                  {shellStatus.enabled ? "禁用菜单" : "启用菜单"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* Archive to project dialog (single or batch) */}
      <Dialog
        open={archiveTargets.length > 0}
        onClose={() => setArchiveTargets([])}
        title={
          archiveTargets.length === 1
            ? "归档到项目目录"
            : `批量归档 ${archiveTargets.length} 个文件到项目`
        }
        description={
          archiveTargets.length === 1
            ? archiveTargets[0].name
            : archiveTargets.map((t) => t.name).slice(0, 3).join("、") +
              (archiveTargets.length > 3 ? " 等…" : "")
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setArchiveTargets([])}>
              取消
            </Button>
            <Button variant="primary" onClick={confirmArchive} disabled={archiveBusy}>
              {archiveBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
              确认归档
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              目标项目
            </label>
            <select
              value={targetProjectId}
              onChange={(e) => onSelectArchiveProject(e.target.value)}
              className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
            >
              <option value="">不关联特定项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              目标目录
            </label>
            <div className="flex gap-2">
              <Input
                value={destDir}
                onChange={(e) => setDestDir(e.target.value)}
                placeholder="选择本地目标文件夹"
                className="flex-1"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const dir = await ipc.pickDirectory("选择归档目标目录");
                  if (dir) setDestDir(dir);
                }}
              >
                浏览
              </Button>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              子目录（可选，不存在将自动创建）
            </label>
            <Input
              value={subfolder}
              onChange={(e) => setSubfolder(e.target.value)}
              placeholder="例如：01_来文收件"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoRename}
              onChange={(e) => setAutoRename(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            自动附加来源与日期重命名（示例：
            {archiveTargets[0] ? formatRenamedWithSource(archiveTargets[0]) : "方案（来自 微信 12-19）.pdf"}
            ）
          </label>
          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={moveFile}
                onChange={() => setMoveFile(true)}
                className="accent-[var(--accent)]"
              />
              移动原文件
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={!moveFile}
                onChange={() => setMoveFile(false)}
                className="accent-[var(--accent)]"
              />
              复制（保留原位置文件）
            </label>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
