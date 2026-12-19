import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  ExternalLink,
  FileText,
  Folder,
  FolderKanban,
  FolderSearch,
  Pin,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type FsEntry, type FolderStats } from "@/lib/ipc";
import { basename, formatBytes, formatRelativeTime, normalizePath, safeJsonParse } from "@/lib/format";
import { prefetchProjectDetail } from "@/lib/prefetch";
import { cn } from "@/lib/utils";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { useFileStore } from "@/stores/useFileStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { LiquidTabs, usePointerSpecular } from "@/components/ui/LiquidGlass";
import { FileThumb } from "@/components/FileThumb";

const MAX_STATS_LOCATIONS = 12;
const STATS_CONCURRENCY = 4;
const NULL_RETRY_TTL_MS = 30_000;

type CachedFolderStat = {
  fsTick: number;
  stats: FolderStats | null;
  fetchedAt: number;
};

// Persists across route switches for instant Dashboard return without blank flash
const folderStatsCache = new Map<string, CachedFolderStat>();

const MORANDI_PALETTES = [
  {
    iconCls: "bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/16 dark:text-indigo-300",
    washCls:
      "from-indigo-500/[0.09] via-sky-500/[0.03] to-transparent dark:from-indigo-400/[0.14] dark:via-indigo-400/[0.04]",
    chipCls:
      "bg-indigo-500/10 text-indigo-700 hover:bg-indigo-500/18 dark:bg-indigo-400/15 dark:text-indigo-300",
    dotCls: "bg-indigo-500 dark:bg-indigo-400",
  },
  {
    iconCls: "bg-sky-500/12 text-sky-700 dark:bg-sky-400/16 dark:text-sky-300",
    washCls:
      "from-sky-500/[0.09] via-cyan-500/[0.03] to-transparent dark:from-sky-400/[0.14] dark:via-sky-400/[0.04]",
    chipCls: "bg-sky-500/10 text-sky-700 hover:bg-sky-500/18 dark:bg-sky-400/15 dark:text-sky-300",
    dotCls: "bg-sky-500 dark:bg-sky-400",
  },
  {
    iconCls: "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/16 dark:text-emerald-300",
    washCls:
      "from-emerald-500/[0.09] via-teal-500/[0.03] to-transparent dark:from-emerald-400/[0.14] dark:via-emerald-400/[0.04]",
    chipCls:
      "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/18 dark:bg-emerald-400/15 dark:text-emerald-300",
    dotCls: "bg-emerald-500 dark:bg-emerald-400",
  },
  {
    iconCls: "bg-amber-500/13 text-amber-700 dark:bg-amber-400/16 dark:text-amber-300",
    washCls:
      "from-amber-500/[0.10] via-orange-500/[0.03] to-transparent dark:from-amber-400/[0.14] dark:via-amber-400/[0.04]",
    chipCls:
      "bg-amber-500/11 text-amber-700 hover:bg-amber-500/18 dark:bg-amber-400/15 dark:text-amber-300",
    dotCls: "bg-amber-500 dark:bg-amber-400",
  },
  {
    iconCls: "bg-rose-500/12 text-rose-700 dark:bg-rose-400/16 dark:text-rose-300",
    washCls:
      "from-rose-500/[0.09] via-pink-500/[0.03] to-transparent dark:from-rose-400/[0.14] dark:via-rose-400/[0.04]",
    chipCls:
      "bg-rose-500/10 text-rose-700 hover:bg-rose-500/18 dark:bg-rose-400/15 dark:text-rose-300",
    dotCls: "bg-rose-500 dark:bg-rose-400",
  },
  {
    iconCls: "bg-violet-500/12 text-violet-700 dark:bg-violet-400/16 dark:text-violet-300",
    washCls:
      "from-violet-500/[0.09] via-purple-500/[0.03] to-transparent dark:from-violet-400/[0.14] dark:via-violet-400/[0.04]",
    chipCls:
      "bg-violet-500/10 text-violet-700 hover:bg-violet-500/18 dark:bg-violet-400/15 dark:text-violet-300",
    dotCls: "bg-violet-500 dark:bg-violet-400",
  },
] as const;

function paletteIndexFor(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % MORANDI_PALETTES.length;
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 13) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

function getWeekdayLabel(d: Date): string {
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
}

function getWeekDays(anchor: Date): Date[] {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  return Array.from({ length: 7 }, (_, i) => {
    const next = new Date(d);
    next.setDate(d.getDate() + i);
    return next;
  });
}

export function DashboardPage({ onCreateProject }: { onCreateProject: () => void }) {
  const navigate = useNavigate();
  const specular = usePointerSpecular<HTMLButtonElement>();

  const { projects, locations } = useProjectStore();
  const { todos, createTodo, toggleTodo } = useTodoStore();
  const archives = useArchiveStore((s) => s.archives);
  const fsTick = useFileStore((s) => s.fsTick);
  const showHidden = useFileStore((s) => s.showHidden);
  const rules = useFileStore((s) => s.rules);
  const isHiddenByRule = useFileStore((s) => s.isHiddenByRule);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const platformOs = useUiStore((s) => s.platformOs);

  const [todoTab, setTodoTab] = useState<"today" | "week" | "all">("today");
  const [projTab, setProjTab] = useState<"active" | "recent" | "all">("active");
  const [recentProjFilter, setRecentProjFilter] = useState<string>("all");
  const [quickTodo, setQuickTodo] = useState("");
  const [weekAnchor, setWeekAnchor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<string>(() => dateKey(new Date()));
  const [statsRevision, setStatsRevision] = useState(0);
  const [statsLoading, setStatsLoading] = useState(false);
  const [manualRefreshTick, setManualRefreshTick] = useState(0);

  const prevFsTickRef = useRef(fsTick);
  const submittingTodoRef = useRef(false);

  const now = new Date();
  const today = dateKey(now);
  const isMac = platformOs === "macos";
  const weekDays = useMemo(() => getWeekDays(weekAnchor), [weekAnchor]);
  const weekStart = dateKey(weekDays[0]);
  const weekEnd = dateKey(weekDays[6]);

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status === "active"),
    [projects]
  );

  const projectMap = useMemo(() => {
    const map = new Map<string, (typeof projects)[number]>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const locationsByProject = useMemo(() => {
    const map = new Map<string, typeof locations>();
    for (const loc of locations) {
      const list = map.get(loc.projectId);
      if (list) list.push(loc);
      else map.set(loc.projectId, [loc]);
    }
    return map;
  }, [locations]);

  // Prune cache entries for unbound/deleted locations
  useEffect(() => {
    const liveKeys = new Set(locations.map((l) => normalizePath(l.path)).filter(Boolean));
    for (const key of folderStatsCache.keys()) {
      if (!liveKeys.has(key)) folderStatsCache.delete(key);
    }
  }, [locations]);

  // Prioritize up to 12 unique bound directories from active & most-recently-updated projects
  const prioritizedLocations = useMemo(() => {
    const orderedProjects = [...projects].sort((a, b) => {
      const aActive = a.status === "active" ? 1 : 0;
      const bActive = b.status === "active" ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    const seen = new Set<string>();
    const picked: {
      normPath: string;
      path: string;
      projectId: string;
      projectName: string;
      paletteIdx: number;
    }[] = [];
    for (const p of orderedProjects) {
      const pLocs = locationsByProject.get(p.id) ?? [];
      for (const loc of pLocs) {
        const normPath = normalizePath(loc.path);
        if (!normPath || seen.has(normPath)) continue;
        seen.add(normPath);
        picked.push({
          normPath,
          path: loc.path,
          projectId: p.id,
          projectName: p.name,
          paletteIdx: paletteIndexFor(p.id),
        });
        if (picked.length >= MAX_STATS_LOCATIONS) return picked;
      }
    }
    return picked;
  }, [projects, locationsByProject]);

  const prioritizedKey = useMemo(
    () => prioritizedLocations.map((l) => `${l.projectId}::${l.normPath}`).join("\n"),
    [prioritizedLocations]
  );

  // Bounded, cached, progressive folder stats loader
  useEffect(() => {
    const targets = prioritizedLocations;
    const isTickChange = prevFsTickRef.current !== fsTick;
    prevFsTickRef.current = fsTick;
    const nowTs = Date.now();
    const forceAll = manualRefreshTick > 0;

    const toFetch = targets.filter((t) => {
      if (forceAll) return true;
      const cached = folderStatsCache.get(t.normPath);
      if (!cached) return true;
      if (cached.fsTick !== fsTick) return true;
      if (cached.stats === null && nowTs - cached.fetchedAt > NULL_RETRY_TTL_MS) return true;
      return false;
    });

    if (toFetch.length === 0) {
      setStatsLoading(false);
      return;
    }

    let cancelled = false;
    const hasAnyUnseen = toFetch.some((t) => !folderStatsCache.has(t.normPath));
    if (hasAnyUnseen || forceAll) setStatsLoading(true);

    const runFetch = async () => {
      let cursor = 0;
      const worker = async () => {
        while (!cancelled && cursor < toFetch.length) {
          const item = toFetch[cursor++];
          const stats = await ipc.fsFolderStats(item.path).catch(() => null);
          if (cancelled) return;
          folderStatsCache.set(item.normPath, { fsTick, stats, fetchedAt: Date.now() });
          setStatsRevision((v) => v + 1);
        }
      };
      const workerCount = Math.min(STATS_CONCURRENCY, toFetch.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (!cancelled) {
        setStatsLoading(false);
      }
    };

    if (isTickChange && !hasAnyUnseen && !forceAll) {
      const timer = window.setTimeout(() => {
        void runFetch();
      }, 350);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    void runFetch();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prioritizedKey, fsTick, manualRefreshTick]);

  // Aggregate per-project live directory stats
  const projectStatsMap = useMemo(() => {
    void statsRevision;
    const prioritizedSet = new Set(prioritizedLocations.map((pl) => pl.normPath));
    const map = new Map<
      string,
      {
        fileCount: number;
        dirCount: number;
        totalBytes: number;
        locCount: number;
        missingCount: number;
        loading: boolean;
        hasData: boolean;
      }
    >();
    for (const p of projects) {
      const pLocs = locationsByProject.get(p.id) ?? [];
      let fileCount = 0;
      let dirCount = 0;
      let totalBytes = 0;
      let missingCount = 0;
      let hasData = false;
      let loading = false;
      const seen = new Set<string>();
      for (const loc of pLocs) {
        const norm = normalizePath(loc.path);
        if (!norm || seen.has(norm)) continue;
        seen.add(norm);
        const cached = folderStatsCache.get(norm);
        if (!cached) {
          if (prioritizedSet.has(norm)) loading = true;
          continue;
        }
        if (cached.stats === null) {
          missingCount++;
          continue;
        }
        hasData = true;
        fileCount += cached.stats.fileCount;
        dirCount += cached.stats.dirCount;
        totalBytes += cached.stats.totalBytes;
      }
      map.set(p.id, {
        fileCount,
        dirCount,
        totalBytes,
        locCount: pLocs.length,
        missingCount,
        loading,
        hasData,
      });
    }
    return map;
  }, [projects, locationsByProject, prioritizedLocations, statsRevision]);

  // Aggregate ALL visible recent files across prioritized project directories before slicing
  const { allRecentFiles, recentFilterProjects, hasAnyReadableRoot } = useMemo(() => {
    void statsRevision;
    void showHidden;
    void rules;
    const seenFiles = new Set<string>();
    const perProject = new Map<string, { id: string; name: string; count: number; paletteIdx: number }>();
    const list: {
      entry: FsEntry;
      projectId: string;
      projectName: string;
      paletteIdx: number;
    }[] = [];
    let readable = false;

    for (const loc of prioritizedLocations) {
      const cached = folderStatsCache.get(loc.normPath);
      if (!cached?.stats) continue;
      readable = true;
      for (const entry of cached.stats.recentFiles) {
        if (isHiddenByRule(entry.name, entry.ext, entry.isHidden)) continue;
        const normFile = normalizePath(entry.path);
        if (seenFiles.has(normFile)) continue;
        seenFiles.add(normFile);
        list.push({
          entry,
          projectId: loc.projectId,
          projectName: loc.projectName,
          paletteIdx: loc.paletteIdx,
        });
        const existing = perProject.get(loc.projectId);
        if (existing) existing.count++;
        else {
          perProject.set(loc.projectId, {
            id: loc.projectId,
            name: loc.projectName,
            count: 1,
            paletteIdx: loc.paletteIdx,
          });
        }
      }
    }

    list.sort((a, b) => (b.entry.modified ?? 0) - (a.entry.modified ?? 0));
    const filterList = Array.from(perProject.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
    return { allRecentFiles: list, recentFilterProjects: filterList, hasAnyReadableRoot: readable };
  }, [prioritizedLocations, showHidden, rules, isHiddenByRule, statsRevision]);

  useEffect(() => {
    if (recentProjFilter !== "all" && !recentFilterProjects.some((p) => p.id === recentProjFilter)) {
      setRecentProjFilter("all");
    }
  }, [recentProjFilter, recentFilterProjects]);

  const displayedRecentFiles = useMemo(() => {
    const base =
      recentProjFilter === "all"
        ? allRecentFiles
        : allRecentFiles.filter((f) => f.projectId === recentProjFilter);
    return base.slice(0, 10);
  }, [allRecentFiles, recentProjFilter]);

  const todoStats = useMemo(() => {
    let open = 0;
    let dueToday = 0;
    let overdue = 0;
    let doneThisWeek = 0;
    let pendingThisWeek = 0;
    let dueSelected = 0;
    for (const t of todos) {
      const due = t.dueDate?.slice(0, 10) ?? "";
      if (t.done === 1) {
        const doneTs = Date.parse(t.doneAt ?? t.updatedAt);
        const doneDate = Number.isFinite(doneTs) ? dateKey(new Date(doneTs)) : "";
        if (doneDate && doneDate >= weekStart && doneDate <= weekEnd) doneThisWeek++;
      } else {
        open++;
        if (due && due < today) overdue++;
        if (due === today) dueToday++;
        if (due === selectedDay) dueSelected++;
        if (!due || (due >= weekStart && due <= weekEnd)) pendingThisWeek++;
      }
    }
    const totalWeek = doneThisWeek + pendingThisWeek;
    return { open, dueToday, overdue, doneThisWeek, pendingThisWeek, totalWeek, dueSelected };
  }, [todos, today, selectedDay, weekStart, weekEnd]);

  const visibleTodos = useMemo(() => {
    return todos
      .filter((t) => {
        if (t.done === 1) return false;
        const due = t.dueDate?.slice(0, 10) ?? "";
        if (todoTab === "today") {
          return due === today || due === selectedDay || (due !== "" && due < today);
        }
        if (todoTab === "week") {
          return !due || (due >= weekStart && due <= weekEnd);
        }
        return true;
      })
      .sort(
        (a, b) =>
          (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.priority - a.priority
      )
      .slice(0, 6);
  }, [todos, todoTab, today, selectedDay, weekStart, weekEnd]);

  const visibleProjects = useMemo(() => {
    const sorter = (a: (typeof projects)[number], b: (typeof projects)[number]) =>
      Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt);
    if (projTab === "active") return [...activeProjects].sort(sorter).slice(0, 6);
    if (projTab === "recent") {
      return [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
    }
    return [...projects].sort(sorter).slice(0, 6);
  }, [projects, activeProjects, projTab]);

  const recentArchives = useMemo(
    () =>
      [...archives]
        .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt))
        .slice(0, 4),
    [archives]
  );

  const selectedInVisibleWeek = weekDays.some((d) => dateKey(d) === selectedDay);

  const handleQuickTodo = async () => {
    const title = quickTodo.trim();
    if (!title || submittingTodoRef.current) return;
    submittingTodoRef.current = true;
    try {
      await createTodo({
        title,
        priority: 1,
        dueDate: selectedDay || today,
      });
      setQuickTodo("");
      toast.success("已添加待办");
    } catch (e) {
      toast.error(String(e));
    } finally {
      submittingTodoRef.current = false;
    }
  };

  const recentEmptyText =
    prioritizedLocations.length === 0
      ? "绑定项目本地文件夹后，这里会自动聚合近期改动的文件"
      : !hasAnyReadableRoot
      ? "暂未读取到可用的项目目录，请检查目录是否已移动或断开"
      : "近 14 天内暂无文件改动记录，编辑项目目录里的文件后会自动出现在这里";

  return (
    <div className="df-bento-canvas @container h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-5 py-5 @[900px]:px-8 @[900px]:py-6">
        {/* Clean Greeting Header + Status Capsules + Quick Search */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
                {getGreeting()}
              </h1>
              <span className="text-[12.5px] text-[var(--text-muted)]">
                {now.getMonth() + 1}月{now.getDate()}日 {getWeekdayLabel(now)} · 本机离线存储
              </span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onPointerMove={specular}
                onClick={() => navigate("/projects")}
                className="lg-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span className="size-1.5 rounded-full bg-indigo-500" />
                <span>进行中</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {activeProjects.length}
                </span>
              </button>

              <button
                type="button"
                onPointerMove={specular}
                onClick={() => navigate("/todos")}
                className="lg-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span className="size-1.5 rounded-full bg-emerald-500" />
                <span>待办</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {todoStats.open}
                </span>
                {todoStats.overdue > 0 && (
                  <span className="ml-0.5 rounded-full bg-red-500/14 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-red-700 dark:text-red-400">
                    逾期 {todoStats.overdue}
                  </span>
                )}
              </button>

              <button
                type="button"
                onPointerMove={specular}
                onClick={() => navigate("/archives")}
                className="lg-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <span className="size-1.5 rounded-full bg-sky-500" />
                <span>归档索引</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {archives.length}
                </span>
              </button>
            </div>
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 @[640px]:w-auto">
            <button
              type="button"
              onPointerMove={specular}
              onClick={() => setCommandPaletteOpen(true)}
              className="lg-pill flex h-9 min-w-0 flex-1 items-center justify-between gap-3 rounded-full px-3.5 text-[12.5px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer @[560px]:w-[252px] @[560px]:flex-none"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search className="size-3.5 shrink-0" />
                <span className="truncate">搜索项目、文件、待办、归档…</span>
              </span>
              <kbd className="hidden shrink-0 rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] @[360px]:inline">
                {isMac ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>
            <Button variant="primary" size="md" onClick={onCreateProject} className="shrink-0 rounded-full px-4">
              <Plus className="size-4" />
              新建项目
            </Button>
          </div>
        </header>

        {/* Balanced 12-Col Apple Liquid Glass Bento Grid */}
        <div className="grid grid-cols-1 items-stretch gap-4 @[860px]:grid-cols-12">
          {/* Primary Left Column: Projects Gallery + Live Recent Files */}
          <div className="flex min-w-0 flex-col gap-4 @[860px]:col-span-8">
            {/* Hero Active Projects Gallery */}
            <section className="df-bento-card @container flex flex-col overflow-hidden p-4 @[640px]:p-5">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/16 dark:text-indigo-300">
                    <FolderKanban className="size-3.5" />
                  </span>
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">活跃项目</h2>
                  <span className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    {projTab === "active" ? activeProjects.length : projects.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <LiquidTabs
                    size="xs"
                    value={projTab}
                    onChange={setProjTab}
                    items={[
                      { value: "active", label: "进行中" },
                      { value: "recent", label: "最近更新" },
                      { value: "all", label: "全部" },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => navigate("/projects")}
                    className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    全部项目 <ArrowRight className="size-3" />
                  </button>
                </div>
              </div>

              {visibleProjects.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-muted)]/20 py-9 text-center">
                  <span className="flex size-10 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                    <Folder className="size-5" />
                  </span>
                  <div className="text-xs text-[var(--text-muted)]">
                    {projects.length > 0 && projTab === "active"
                      ? "当前没有进行中的项目"
                      : "还没有符合条件的项目"}
                  </div>
                  {projects.length > 0 && projTab === "active" ? (
                    <Button size="sm" variant="outline" onClick={() => setProjTab("all")}>
                      查看全部项目
                    </Button>
                  ) : (
                    <Button size="sm" variant="primary" onClick={onCreateProject}>
                      <Plus className="size-3.5" />
                      新建第一个项目
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 @[480px]:grid-cols-2 @[700px]:grid-cols-3">
                  {visibleProjects.map((p) => {
                    const palette = MORANDI_PALETTES[paletteIndexFor(p.id)];
                    const stats = projectStatsMap.get(p.id);
                    const pLocs = locationsByProject.get(p.id) ?? [];
                    const primaryLoc = pLocs.find((l) => l.isPrimary === 1) ?? pLocs[0];
                    const tags = safeJsonParse<string[]>(p.tagsJson, []);
                    const subtitle =
                      p.summary.trim() ||
                      (primaryLoc ? `根目录：${basename(primaryLoc.path)}` : "点击进入并关联目录");

                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseEnter={prefetchProjectDetail}
                        onClick={() => navigate(`/projects/${p.id}`)}
                        className="df-bento-tile group flex flex-col justify-between overflow-hidden p-3.5 text-left cursor-pointer"
                      >
                        <div
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b opacity-90",
                            palette.washCls
                          )}
                        />

                        <div className="relative flex flex-col gap-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-xl",
                                palette.iconCls
                              )}
                            >
                              <Folder className="size-4" />
                            </span>
                            <div className="flex items-center gap-1 pt-0.5">
                              {p.pinned === 1 && (
                                <Pin className="size-3 text-amber-600 dark:text-amber-400" aria-label="已置顶" />
                              )}
                              <ArrowUpRight className="size-3.5 text-[var(--text-muted)] opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--accent)] group-hover:opacity-100 group-focus-visible:opacity-100" />
                            </div>
                          </div>

                          <div className="min-w-0">
                            <div className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {p.name}
                            </div>
                            <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">
                              {subtitle}
                            </p>
                          </div>

                          {tags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {tags.slice(0, 2).map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Live folder stats row */}
                          <div className="flex min-h-[22px] flex-wrap items-center gap-1.5">
                            {!stats || stats.locCount === 0 ? (
                              <span className="inline-flex items-center rounded-full bg-[var(--bg-muted)]/80 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                                未关联目录
                              </span>
                            ) : stats.loading && !stats.hasData ? (
                              <div className="h-4 w-28 animate-pulse rounded-full bg-[var(--bg-muted)]" />
                            ) : stats.hasData ? (
                              <>
                                <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-[var(--bg-muted)]/85 px-2 py-0.5 text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                                  <span>{stats.dirCount} 目录</span>
                                  <span className="opacity-45">·</span>
                                  <span>{stats.fileCount} 文件</span>
                                  <span className="opacity-45">·</span>
                                  <span>{formatBytes(stats.totalBytes)}</span>
                                </span>
                                {stats.missingCount > 0 && (
                                  <span
                                    className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300"
                                    title={`${stats.missingCount} 个绑定目录暂时无法访问`}
                                  >
                                    <AlertTriangle className="size-2.5" />+{stats.missingCount} 不可用
                                  </span>
                                )}
                              </>
                            ) : stats.missingCount > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[10.5px] text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="size-3" />
                                目录未找到
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-[var(--bg-muted)]/80 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                                {stats.locCount} 个目录
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="relative mt-3 flex items-center gap-2 border-t border-[var(--border-subtle)]/80 pt-2.5">
                          {p.progress > 0 ? (
                            <>
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                                <div
                                  className="h-full rounded-full bg-[#4f5ff5]"
                                  style={{ width: `${p.progress}%` }}
                                />
                              </div>
                              <span className="text-[10.5px] font-medium tabular-nums text-[var(--text-secondary)]">
                                {p.progress}%
                              </span>
                            </>
                          ) : (
                            <span className="flex-1 text-[10.5px] text-[var(--text-muted)]">
                              点击进入导图
                            </span>
                          )}
                          <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--text-muted)]">
                            {formatRelativeTime(p.updatedAt)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Live Recently Modified Files Card */}
            <section className="df-bento-card @container flex flex-1 flex-col overflow-hidden p-4 @[640px]:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-700 dark:bg-sky-400/16 dark:text-sky-300">
                    <Clock className="size-3.5" />
                  </span>
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    最近改动的文件
                  </h2>
                  <span className="hidden text-[11px] text-[var(--text-muted)] @[460px]:inline">
                    近 14 天 · 自动聚合项目目录
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {recentFilterProjects.length > 1 && (
                    <div role="group" aria-label="按项目筛选最近文件" className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        aria-pressed={recentProjFilter === "all"}
                        onClick={() => setRecentProjFilter("all")}
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                          recentProjFilter === "all"
                            ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                            : "bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        全部
                      </button>
                      {recentFilterProjects.map((pf) => (
                        <button
                          key={pf.id}
                          type="button"
                          aria-pressed={recentProjFilter === pf.id}
                          onClick={() => setRecentProjFilter(pf.id)}
                          className={cn(
                            "max-w-[110px] truncate rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                            recentProjFilter === pf.id
                              ? "bg-[#4f5ff5] text-white"
                              : "bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          )}
                          title={pf.name}
                        >
                          {pf.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label="刷新项目统计与最近文件"
                    title="刷新项目统计与最近文件"
                    onClick={() => setManualRefreshTick((t) => t + 1)}
                    className="flex size-6.5 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <RefreshCw className={cn("size-3.5", statsLoading && "animate-spin")} />
                  </button>
                </div>
              </div>

              {statsLoading && allRecentFiles.length === 0 ? (
                <div className="grid grid-cols-1 gap-2 @[580px]:grid-cols-2">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex h-14 animate-pulse items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/35 px-3"
                    />
                  ))}
                </div>
              ) : displayedRecentFiles.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)]/80 bg-[var(--bg-muted)]/18 px-4 py-8 text-center">
                  <FileText className="size-5 text-[var(--text-muted)] opacity-70" />
                  <p className="text-xs text-[var(--text-muted)]">{recentEmptyText}</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 @[580px]:grid-cols-2">
                  {displayedRecentFiles.map((item) => {
                    const palette = MORANDI_PALETTES[item.paletteIdx];
                    return (
                      <div
                        key={item.entry.path}
                        className="group relative flex items-center gap-3 overflow-hidden rounded-xl border border-[var(--border-subtle)]/90 bg-white/55 px-3 py-2.5 text-left transition-all hover:border-[var(--accent)]/30 hover:bg-white/85 dark:bg-white/[0.035] dark:hover:bg-white/[0.07]"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewTarget(item.entry, item.projectId)}
                          onDoubleClick={() =>
                            ipc.fsOpen(item.entry.path).catch((e) => toast.error(String(e)))
                          }
                          title={`${item.entry.path}\n单击预览 · 双击打开`}
                          aria-label={`预览文件：${item.entry.name}`}
                          className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                        >
                          <FileThumb
                            path={item.entry.path}
                            ext={item.entry.ext}
                            className="size-9 overflow-hidden rounded-lg bg-[var(--bg-muted)]/70"
                            iconClassName="size-4.5"
                          />
                        </button>

                        <div className="min-w-0 flex-1 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setPreviewTarget(item.entry, item.projectId)}
                            onDoubleClick={() =>
                              ipc.fsOpen(item.entry.path).catch((e) => toast.error(String(e)))
                            }
                            title={`${item.entry.path}\n单击预览 · 双击打开`}
                            className="block w-full truncate text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:underline cursor-pointer"
                          >
                            {item.entry.name}
                          </button>

                          <div className="mt-1 flex min-w-0 items-center gap-1.5 overflow-hidden text-[10.5px] text-[var(--text-muted)]">
                            <button
                              type="button"
                              onClick={() => navigate(`/projects/${item.projectId}`)}
                              className={cn(
                                "inline-flex max-w-[92px] shrink-0 items-center truncate rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer",
                                palette.chipCls
                              )}
                              title={`打开项目：${item.projectName}`}
                            >
                              <span className="truncate">{item.projectName}</span>
                            </button>
                            <span className="shrink-0 tabular-nums">{formatBytes(item.entry.size)}</span>
                            <span className="shrink-0 opacity-40">·</span>
                            <span className="truncate tabular-nums">
                              {formatRelativeTime(item.entry.modified)}
                            </span>
                          </div>
                        </div>

                        <div className="absolute top-1/2 right-2 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--glass-surface-strong)]/95 p-0.5 shadow-xs backdrop-blur-md group-hover:flex group-focus-within:flex">
                          <button
                            type="button"
                            aria-label={`在资源管理器中显示：${item.entry.name}`}
                            title="在资源管理器中显示"
                            onClick={() =>
                              ipc.fsReveal(item.entry.path).catch((err) => toast.error(String(err)))
                            }
                            className="flex size-6.5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <FolderSearch className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`用默认程序打开：${item.entry.name}`}
                            title="用默认程序打开"
                            onClick={() =>
                              ipc.fsOpen(item.entry.path).catch((err) => toast.error(String(err)))
                            }
                            className="flex size-6.5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <ExternalLink className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Balanced Right Auxiliary Column: Calendar + Todos + Recent Archives */}
          <div className="flex min-w-0 flex-col gap-4 @[860px]:col-span-4">
            {/* Compact Week Calendar Strip */}
            <section className="df-bento-card p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                  <Calendar className="size-4 text-[var(--accent)]" />
                  <span>
                    {weekAnchor.getFullYear()}年{weekAnchor.getMonth() + 1}月
                  </span>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="上一周"
                    onClick={() => {
                      const d = new Date(weekAnchor);
                      d.setDate(d.getDate() - 7);
                      setWeekAnchor(d);
                    }}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ChevronLeft className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const t = new Date();
                      setWeekAnchor(t);
                      setSelectedDay(dateKey(t));
                    }}
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    今天
                  </button>
                  <button
                    type="button"
                    aria-label="下一周"
                    onClick={() => {
                      const d = new Date(weekAnchor);
                      d.setDate(d.getDate() + 7);
                      setWeekAnchor(d);
                    }}
                    className="flex size-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ChevronRight className="size-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center">
                {["一", "二", "三", "四", "五", "六", "日"].map((w, idx) => (
                  <div
                    key={w}
                    className={cn(
                      "pb-1 text-[10.5px]",
                      idx >= 5 ? "text-red-700 dark:text-red-400" : "text-[var(--text-muted)]"
                    )}
                  >
                    {w}
                  </div>
                ))}
                {weekDays.map((d) => {
                  const key = dateKey(d);
                  const isToday = key === today;
                  const isSelected = key === selectedDay;
                  const hasTodo = todos.some((t) => t.done === 0 && t.dueDate?.slice(0, 10) === key);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={`${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日${
                        isToday ? "（今天）" : ""
                      }${hasTodo ? "，有未完成待办" : ""}`}
                      aria-pressed={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      onClick={() => {
                        setSelectedDay(key);
                        setTodoTab("today");
                      }}
                      className={cn(
                        "relative flex flex-col items-center justify-center rounded-xl py-1.5 text-[12.5px] font-medium tabular-nums transition-all cursor-pointer",
                        isToday
                          ? "lg-primary"
                          : isSelected
                          ? "bg-[var(--accent-soft)] text-[var(--accent)] dark:text-indigo-300"
                          : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      )}
                    >
                      <span>{d.getDate()}</span>
                      <span
                        className={cn(
                          "mt-0.5 size-1 rounded-full",
                          hasTodo ? (isToday ? "bg-white" : "bg-[var(--accent)]") : "bg-transparent"
                        )}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                <span className="truncate text-[var(--text-muted)] tabular-nums">
                  {selectedDay === today ? "今天" : selectedDay}
                  {!selectedInVisibleWeek ? "（不在当前周）" : ""} · {todoStats.dueSelected} 项到期
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/todos")}
                  className="shrink-0 font-medium text-[var(--accent)] hover:underline dark:text-indigo-300 cursor-pointer"
                >
                  去待办页 ›
                </button>
              </div>
            </section>

            {/* Compact Actionable Todos Card */}
            <section className="df-bento-card @container flex flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  <h2 className="text-[13.5px] font-semibold">待办</h2>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300">
                    本周 {todoStats.doneThisWeek}/{todoStats.totalWeek}
                  </span>
                </div>
                <LiquidTabs
                  size="xs"
                  value={todoTab}
                  onChange={setTodoTab}
                  items={[
                    { value: "today", label: selectedDay === today ? "今天" : "选中日" },
                    { value: "week", label: "本周" },
                    { value: "all", label: "全部" },
                  ]}
                />
              </div>

              <div className="p-3">
                {visibleTodos.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-5 text-xs text-[var(--text-muted)]">
                    <span className="flex size-6 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5" />
                    </span>
                    <span>当前没有要处理的待办</span>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {visibleTodos.map((t) => {
                      const due = t.dueDate?.slice(0, 10) ?? "";
                      const isOver = !!due && due < today;
                      const proj = t.projectId ? projectMap.get(t.projectId) : undefined;
                      const pDot =
                        t.priority >= 2
                          ? "bg-red-500"
                          : t.priority === 1
                          ? "bg-amber-500"
                          : "bg-zinc-400";
                      return (
                        <div
                          key={t.id}
                          className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                        >
                          <button
                            type="button"
                            aria-label={`完成待办：${t.title}`}
                            onClick={() => toggleTodo(t.id, true)}
                            className="shrink-0 text-[var(--text-muted)] hover:text-emerald-500 cursor-pointer"
                          >
                            <Circle className="size-4" />
                          </button>
                          <span className={cn("size-1.5 shrink-0 rounded-full", pDot)} />
                          <span className="min-w-0 flex-1 truncate text-[12.5px]">{t.title}</span>
                          {proj && (
                            <span
                              className="hidden max-w-[70px] truncate rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] @[300px]:inline"
                              title={proj.name}
                            >
                              {proj.name}
                            </span>
                          )}
                          {due && (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                                isOver
                                  ? "bg-red-500/12 text-red-700 dark:text-red-400"
                                  : "bg-[var(--bg-muted)] text-[var(--text-muted)]"
                              )}
                            >
                              {due === today ? "今天" : due.slice(5)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-muted)]/28 px-4 py-2.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--accent)]/35">
                <Plus className="size-3.5 shrink-0 text-[var(--text-muted)]" />
                <input
                  value={quickTodo}
                  onChange={(e) => setQuickTodo(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleQuickTodo()}
                  placeholder={`添加 ${selectedDay === today ? "今天" : selectedDay} 的待办，回车保存`}
                  className="flex-1 bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
                />
              </div>
            </section>

            {/* Compact Recent Archive Indexes Card (stretches to match left baseline) */}
            <section className="df-bento-card flex flex-1 flex-col overflow-hidden p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Archive className="size-4 text-sky-600 dark:text-sky-400" />
                  <h2 className="text-[13.5px] font-semibold">最近归档</h2>
                  <span className="rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)]">
                    {archives.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/archives")}
                  className="text-[11px] font-medium text-[var(--accent)] hover:underline dark:text-indigo-300 cursor-pointer"
                >
                  归档页 ›
                </button>
              </div>

              {recentArchives.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)]/80 bg-[var(--bg-muted)]/18 px-3 py-5 text-center">
                  <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                    右键任意项目目录即可建立归档索引，仅记录索引不动原文件
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/projects")}
                    className="text-[11px] font-medium text-[var(--accent)] hover:underline dark:text-indigo-300 cursor-pointer"
                  >
                    前往项目整理 ›
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {recentArchives.map((a) => {
                    const palette = MORANDI_PALETTES[paletteIndexFor(a.projectId)];
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => navigate(`/archives?project=${encodeURIComponent(a.projectId)}`)}
                        className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)]/80 bg-white/50 px-3 py-2 text-left transition-colors hover:border-[var(--accent)]/30 hover:bg-white/80 dark:bg-white/[0.03] dark:hover:bg-white/[0.07] cursor-pointer"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-6.5 shrink-0 items-center justify-center rounded-lg",
                            a.isDir
                              ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                              : palette.iconCls
                          )}
                        >
                          {a.isDir ? <Folder className="size-3.5" /> : <FileText className="size-3.5" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                              {a.title || basename(a.sourcePath)}
                            </span>
                            <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">
                              {formatRelativeTime(a.archivedAt)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                            <span className={cn("size-1.5 shrink-0 rounded-full", palette.dotCls)} />
                            <span className="truncate">{a.projectName || "未命名项目"}</span>
                            {a.note?.trim() && (
                              <>
                                <span className="opacity-40">·</span>
                                <span className="truncate">{a.note.trim()}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
