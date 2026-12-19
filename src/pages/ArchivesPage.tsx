import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  Calendar,
  Edit3,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  HardDrive,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type ArchiveRecord, type FsEntry } from "@/lib/ipc";
import {
  basename,
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  normalizePath,
  safeJsonParse,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { useFileStore } from "@/stores/useFileStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FileThumb } from "@/components/FileThumb";
import { ArchiveDialog } from "@/components/ArchiveDialog";

interface ProjectGroup {
  projectId: string;
  projectName: string;
  exists: boolean;
  archives: ArchiveRecord[];
  totalFiles: number;
  totalBytes: number;
  latestAt: string;
  latestNote: string;
}

export function ArchivesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { archives, loading, softDeleteArchive } = useArchiveStore();
  const isHiddenByRule = useFileStore((s) => s.isHiddenByRule);
  const projects = useProjectStore((s) => s.projects);
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);

  const selectedProjectId = searchParams.get("project");
  const selectedArchiveParam = searchParams.get("archive");

  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ArchiveRecord | null>(null);
  const [browseDir, setBrowseDir] = useState("");
  const [browseEntries, setBrowseEntries] = useState<FsEntry[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  const groups = useMemo<ProjectGroup[]>(() => {
    const map = new Map<string, ArchiveRecord[]>();
    for (const a of archives) {
      const arr = map.get(a.projectId) ?? [];
      arr.push(a);
      map.set(a.projectId, arr);
    }
    const list: ProjectGroup[] = [];
    for (const [pid, listForProj] of map.entries()) {
      const liveProj = projects.find((p) => p.id === pid);
      const sorted = [...listForProj].sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
      list.push({
        projectId: pid,
        projectName: liveProj?.name || sorted[0].projectName || "已删除项目",
        exists: !!liveProj,
        archives: sorted,
        totalFiles: sorted.reduce((acc, x) => acc + x.fileCount, 0),
        totalBytes: sorted.reduce((acc, x) => acc + x.totalBytes, 0),
        latestAt: sorted[0].archivedAt,
        latestNote: sorted[0].note,
      });
    }
    return list.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  }, [archives, projects]);

  const activeGroup = useMemo(
    () => (selectedProjectId ? groups.find((g) => g.projectId === selectedProjectId) ?? null : null),
    [groups, selectedProjectId]
  );

  // Clear stale ?project= param when that project has no archive records yet
  useEffect(() => {
    if (!loading && selectedProjectId && !activeGroup) {
      setSearchParams({}, { replace: true });
    }
  }, [loading, selectedProjectId, activeGroup, setSearchParams]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.projectName.toLowerCase().includes(q) ||
        g.archives.some(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.note.toLowerCase().includes(q) ||
            safeJsonParse<string[]>(a.tagsJson, []).some((t) => t.toLowerCase().includes(q))
        )
    );
  }, [groups, query]);

  const filteredProjectArchives = useMemo(() => {
    if (!activeGroup) return [];
    const q = query.trim().toLowerCase();
    if (!q) return activeGroup.archives;
    return activeGroup.archives.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.note.toLowerCase().includes(q) ||
        safeJsonParse<string[]>(a.tagsJson, []).some((t) => t.toLowerCase().includes(q))
    );
  }, [activeGroup, query]);

  const selectedArchive = useMemo(() => {
    if (!activeGroup) return null;
    if (selectedArchiveParam) {
      const found = activeGroup.archives.find((a) => a.id === selectedArchiveParam);
      if (found) return found;
    }
    return filteredProjectArchives[0] ?? activeGroup.archives[0] ?? null;
  }, [activeGroup, selectedArchiveParam, filteredProjectArchives]);

  const selectedArchivePath = selectedArchive
    ? selectedArchive.sourcePath || selectedArchive.archivePath
    : "";

  // Reset directory browser whenever selected archive changes
  useEffect(() => {
    if (!selectedArchive) {
      setBrowseDir("");
      setBrowseEntries([]);
      setBrowseError(null);
      return;
    }
    if (selectedArchive.isDir === 1) {
      setBrowseDir(selectedArchivePath);
    } else {
      setBrowseDir("");
      setBrowseEntries([]);
    }
  }, [selectedArchive?.id, selectedArchivePath, selectedArchive?.isDir]);

  // Load snapshot directory contents
  const selectedArchiveId = selectedArchive?.id ?? null;
  const selectedArchiveIsDir = selectedArchive?.isDir ?? 0;
  useEffect(() => {
    if (!browseDir || !selectedArchiveId || selectedArchiveIsDir !== 1) return;
    let cancelled = false;
    setBrowseLoading(true);
    setBrowseError(null);
    ipc
      .fsListDir(browseDir, true)
      .then((list) => {
        if (!cancelled) setBrowseEntries(list);
      })
      .catch((e) => {
        if (!cancelled) {
          setBrowseError(String(e));
          setBrowseEntries([]);
        }
      })
      .finally(() => {
        if (!cancelled) setBrowseLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [browseDir, selectedArchiveId, selectedArchiveIsDir]);

  const selectProject = (pid: string | null) => {
    setQuery("");
    if (pid) setSearchParams({ project: pid });
    else setSearchParams({});
  };

  const selectArchive = (pid: string, aid: string) => {
    setSearchParams({ project: pid, archive: aid });
  };

  const visibleBrowseEntries = useMemo(
    () => browseEntries.filter((e) => !isHiddenByRule(e.name, e.ext, e.isHidden)),
    [browseEntries, isHiddenByRule]
  );

  const breadcrumbs = useMemo(() => {
    if (!selectedArchive || selectedArchive.isDir !== 1 || !browseDir) return [];
    const root = selectedArchivePath;
    const rootNorm = normalizePath(root);
    const curNorm = normalizePath(browseDir);
    if (curNorm !== rootNorm && !curNorm.startsWith(`${rootNorm}/`)) {
      return [{ label: selectedArchive.title, path: root }];
    }
    const rootClean = root.replace(/[\\/]+$/, "");
    const rel = browseDir.slice(rootClean.length).replace(/^[\\/]+/, "");
    const parts = rel ? rel.split(/[\\/]/) : [];
    const sep = root.includes("\\") ? "\\" : "/";
    const list = [{ label: basename(root) || selectedArchive.title, path: root }];
    let acc = rootClean;
    for (const part of parts) {
      acc += `${sep}${part}`;
      list.push({ label: part, path: acc });
    }
    return list;
  }, [selectedArchive, selectedArchivePath, browseDir]);

  const extOf = (p: string) => {
    const n = basename(p);
    const idx = n.lastIndexOf(".");
    return idx > 0 ? n.slice(idx + 1).toLowerCase() : "";
  };

  // Level 1: Project-first selection screen
  if (!selectedProjectId || !activeGroup) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight">归档</h1>
            <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
              共 {groups.length} 个项目 · {archives.length} 条归档索引 · 点击项目查看对应归档记录
            </p>
          </div>
          <div className="relative w-60">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索项目、归档名称或说明…"
              className="rounded-full bg-white/70 pl-8 dark:bg-white/5"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && archives.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
              正在加载归档记录…
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
              <span className="lg-card flex size-14 items-center justify-center rounded-2xl">
                <Archive className="size-7 text-[var(--accent)] opacity-75" />
              </span>
              <div>
                <p className="text-[15px] font-medium text-[var(--text-primary)]">
                  {archives.length === 0 ? "还没有任何归档记录" : "没有匹配的归档项目"}
                </p>
                <p className="mt-1 max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
                  在任意项目的导图或文件列表中右键目录 → 点击「归档此目录」，填写归档说明后会建立归档索引并展示在这里（原目录保持不变）。
                </p>
              </div>
              {archives.length === 0 && (
                <Button variant="primary" onClick={() => navigate("/projects")}>
                  前往项目
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredGroups.map((g) => (
                <div
                  key={g.projectId}
                  onClick={() => selectProject(g.projectId)}
                  className="lg-card group flex flex-col justify-between p-5 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                          <Archive className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                            {g.projectName}
                          </h3>
                          <div className="text-xs text-[var(--text-muted)] tabular-nums">
                            {g.archives.length} 份归档 · {g.totalFiles} 个文件
                          </div>
                        </div>
                      </div>
                      {!g.exists && (
                        <span className="shrink-0 rounded-full bg-zinc-500/12 px-2 py-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                          原项目已删
                        </span>
                      )}
                    </div>
                    <p className="mt-3 line-clamp-2 min-h-[2.4em] text-xs leading-relaxed text-[var(--text-secondary)]">
                      {g.latestNote || "最近一次归档未填写说明"}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <HardDrive className="size-3" />
                      {formatBytes(g.totalBytes)}
                    </span>
                    <span>最近 {formatRelativeTime(g.latestAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Level 2: Selected project's archive list & snapshot browser
  return (
    <div className="flex h-full overflow-hidden">
      {/* Left project switcher */}
      <div className="flex w-52 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-white/25 p-2.5 backdrop-blur-md dark:bg-white/[0.02]">
        <button
          type="button"
          onClick={() => selectProject(null)}
          className="mb-2 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="size-3.5" />
          <span>全部项目归档</span>
        </button>

        <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
          已归档项目
        </div>
        <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {groups.map((g) => (
            <button
              key={g.projectId}
              type="button"
              onClick={() => selectProject(g.projectId)}
              className={cn(
                "flex items-center justify-between rounded-full px-3 py-2 text-[13px] cursor-pointer transition-colors",
                g.projectId === activeGroup.projectId
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              )}
            >
              <span className="truncate">{g.projectName}</span>
              <span className="ml-1.5 shrink-0 tabular-nums text-[11px] opacity-70">
                {g.archives.length}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Middle: archive records list */}
      <div className="flex w-80 shrink-0 flex-col border-r border-[var(--border-subtle)] overflow-hidden">
        <div className="border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
              {activeGroup.projectName}
            </h2>
            {activeGroup.exists && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                onClick={() => navigate(`/projects/${activeGroup.projectId}`)}
              >
                <FolderOpen className="size-3" />
                打开项目
              </Button>
            )}
          </div>
          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute top-1.5 left-2.5 size-3.5 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选归档记录…"
              className="h-7 rounded-full bg-white/65 pl-8 text-xs dark:bg-white/5"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          <div className="flex flex-col gap-2">
            {filteredProjectArchives.map((a) => {
              const tags = safeJsonParse<string[]>(a.tagsJson, []);
              const isSelected = selectedArchive?.id === a.id;
              return (
                <div
                  key={a.id}
                  onClick={() => selectArchive(activeGroup.projectId, a.id)}
                  className={cn(
                    "lg-card rounded-2xl p-3.5 transition-transform hover:-translate-y-[0.5px] cursor-pointer",
                    isSelected && "ring-1 ring-[var(--accent)]/60 bg-[var(--accent-soft)]/18"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {a.title}
                    </span>
                    <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--text-muted)]">
                      {formatBytes(a.totalBytes)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {a.note || "未填写归档说明"}
                  </p>
                  {tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {tags.slice(0, 3).map((t) => (
                        <span
                          key={t}
                          className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[10.5px] tabular-nums text-[var(--text-muted)]">
                    <span>
                      {a.isDir === 1 ? `${a.dirCount} 目录 · ${a.fileCount} 文件` : "单文件"}
                    </span>
                    <span>{formatRelativeTime(a.archivedAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right: selected archive details & snapshot file browser */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!selectedArchive ? (
          <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
            请在左侧选择一份归档记录
          </div>
        ) : (
          <>
            {/* Metadata header card */}
            <div className="border-b border-[var(--border-subtle)] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Archive className="size-4.5 shrink-0 text-[var(--accent)]" />
                    <h2 className="truncate text-[17px] font-semibold text-[var(--text-primary)]">
                      {selectedArchive.title}
                    </h2>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="size-3.5" />
                      归档于 {formatDateTime(selectedArchive.archivedAt)}
                    </span>
                    <span>
                      {selectedArchive.isDir === 1
                        ? `${selectedArchive.dirCount} 个文件夹 · ${selectedArchive.fileCount} 个文件`
                        : "1 个文件"}
                    </span>
                    <span>{formatBytes(selectedArchive.totalBytes)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setEditing(selectedArchive)}>
                    <Edit3 className="size-3.5" />
                    编辑说明
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      ipc.fsReveal(selectedArchivePath).catch((e) => toast.error(String(e)))
                    }
                  >
                    <FolderSearch className="size-3.5" />
                    定位位置
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="移入回收站"
                    onClick={async () => {
                      if (!window.confirm(`确认将归档索引「${selectedArchive.title}」移入回收站吗？（仅移除归档记录，原项目文件不受影响）`)) {
                        return;
                      }
                      try {
                        await softDeleteArchive(selectedArchive.id);
                        toast.success("已移入回收站");
                      } catch (e) {
                        toast.error(String(e));
                      }
                    }}
                  >
                    <Trash2 className="size-3.5 text-[var(--danger)]" />
                  </Button>
                </div>
              </div>

              <div className="lg-card mt-3 rounded-2xl p-3.5">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">归档信息</div>
                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-primary)]">
                  {selectedArchive.note || "暂无归档说明，可点击右上角「编辑说明」补充。"}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-muted)]">
                  <span className="truncate font-mono" title={selectedArchivePath}>
                    关联路径：{selectedArchivePath}
                  </span>
                  {safeJsonParse<string[]>(selectedArchive.tagsJson, []).map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] text-[var(--accent)]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Snapshot contents browser */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {selectedArchive.isDir === 1 ? (
                <>
                  <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]/20 px-5 py-2 text-xs">
                    {breadcrumbs.map((b, idx) => (
                      <span key={b.path} className="inline-flex items-center gap-1">
                        {idx > 0 && <span className="text-[var(--text-muted)]">/</span>}
                        <button
                          type="button"
                          onClick={() => setBrowseDir(b.path)}
                          className="rounded-md px-1.5 py-0.5 font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          {b.label}
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex-1 overflow-y-auto p-3">
                    {browseError ? (
                      <div className="p-4 text-xs text-red-500">
                        无法读取原目录（可能已移动或删除）：{browseError}
                      </div>
                    ) : browseLoading ? (
                      <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                        正在读取目录内容…
                      </div>
                    ) : visibleBrowseEntries.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                        该文件夹为空
                      </div>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {visibleBrowseEntries.map((entry) => (
                          <div
                            key={entry.path}
                            onClick={() =>
                              setPreviewTarget(entry, selectedArchive.projectId)
                            }
                            onDoubleClick={() =>
                              entry.isDir
                                ? setBrowseDir(entry.path)
                                : ipc.fsOpen(entry.path).catch((e) => toast.error(String(e)))
                            }
                            className="flex h-10 items-center gap-2.5 rounded-xl px-3 hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <FileThumb
                              path={entry.path}
                              ext={entry.ext}
                              isDir={entry.isDir}
                              className="size-6 shrink-0 overflow-hidden rounded-md"
                              iconClassName="size-4.5"
                            />
                            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                              {entry.name}
                            </span>
                            <span className="w-20 text-right text-xs tabular-nums text-[var(--text-muted)]">
                              {entry.isDir ? "文件夹" : formatBytes(entry.size)}
                            </span>
                            <span className="hidden w-28 text-right text-xs tabular-nums text-[var(--text-muted)] sm:inline">
                              {formatRelativeTime(entry.modified)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center p-6">
                  <div className="lg-card flex items-center gap-4 p-5">
                    <FileThumb
                      path={selectedArchivePath}
                      ext={extOf(selectedArchivePath)}
                      isDir={false}
                      className="size-10 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-muted)]/60"
                      iconClassName="size-6"
                    />
                    <div>
                      <div className="text-sm font-medium">{basename(selectedArchivePath)}</div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                        归档文件索引 · {formatBytes(selectedArchive.totalBytes)}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        setPreviewTarget(
                          {
                            name: basename(selectedArchivePath),
                            path: selectedArchivePath,
                            isDir: false,
                            size: selectedArchive.totalBytes,
                            modified: null,
                            ext: extOf(selectedArchivePath),
                          },
                          selectedArchive.projectId
                        )
                      }
                    >
                      预览文件
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      title="系统默认打开"
                      onClick={() =>
                        ipc.fsOpen(selectedArchivePath).catch((e) => toast.error(String(e)))
                      }
                    >
                      <ExternalLink className="size-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <ArchiveDialog
        open={!!editing}
        editing={editing}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}
