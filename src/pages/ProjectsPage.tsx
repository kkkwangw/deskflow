import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  Folder,
  FolderKanban,
  FolderSearch,
  Layers,
  LayoutGrid,
  List,
  Pin,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type ProjectRecord } from "@/lib/ipc";
import { formatRelativeTime, safeJsonParse } from "@/lib/format";
import { prefetchProjectDetail } from "@/lib/prefetch";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "@/components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Input, Select } from "@/components/ui/Input";
import { LiquidTabs } from "@/components/ui/LiquidGlass";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  active: { label: "进行中", cls: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-300" },
  paused: { label: "已搁置", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-300" },
  done: { label: "已完成", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  archived: { label: "已归档", cls: "bg-zinc-500/12 text-zinc-500 dark:text-zinc-400" },
};

export function ProjectsPage() {
  const navigate = useNavigate();
  const { projects, locations, updateProject, softDeleteProject } = useProjectStore();

  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterTag, setFilterTag] = useState("all");
  const [sortBy, setSortBy] = useState<"updated" | "created" | "due" | "name" | "progress">("updated");
  const [viewMode, setViewMode] = useState<"card" | "list" | "timeline">("card");
  const [timelineField, setTimelineField] = useState<"updated" | "created" | "due">("updated");
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(new Set());

  const [createOpen, setCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    project: ProjectRecord;
  } | null>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      for (const tag of safeJsonParse<string[]>(p.tagsJson, [])) set.add(tag);
    }
    return Array.from(set).sort();
  }, [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (filterStatus !== "all" && p.status !== filterStatus) return false;
      if (filterTag !== "all") {
        const tags = safeJsonParse<string[]>(p.tagsJson, []);
        if (!tags.includes(filterTag)) return false;
      }
      if (q) {
        const tags = safeJsonParse<string[]>(p.tagsJson, []).join(" ");
        const hay = `${p.name} ${p.summary} ${tags}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      if (sortBy === "name") return a.name.localeCompare(b.name, "zh-Hans-CN");
      if (sortBy === "progress") return b.progress - a.progress;
      if (sortBy === "created") return b.createdAt.localeCompare(a.createdAt);
      if (sortBy === "due") {
        const da = a.dueDate ?? "9999-12-31";
        const db = b.dueDate ?? "9999-12-31";
        return da.localeCompare(db);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, query, filterStatus, filterTag, sortBy]);

  const timelineGroups = useMemo(() => {
    const rawTime = (p: ProjectRecord) =>
      timelineField === "created" ? p.createdAt : timelineField === "due" ? p.dueDate : p.updatedAt;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 86_400_000;

    const bucketOrder: string[] = [];
    const bucketMap = new Map<string, ProjectRecord[]>();

    const sorted = [...filtered].sort((a, b) => {
      const ta = rawTime(a);
      const tb = rawTime(b);
      if (!ta && !tb) return b.updatedAt.localeCompare(a.updatedAt);
      if (!ta) return 1;
      if (!tb) return -1;
      return timelineField === "due" ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });

    for (const p of sorted) {
      const val = rawTime(p);
      let label: string;
      if (!val) {
        label = timelineField === "due" ? "未设截止时间" : "未知时间";
      } else {
        const ts = /^\d{4}-\d{2}-\d{2}$/.test(val)
          ? new Date(`${val}T00:00:00`).getTime()
          : Date.parse(val);
        if (!Number.isFinite(ts)) {
          label = "未知时间";
        } else {
          const d = new Date(ts);
          if (ts >= startOfToday && ts < startOfToday + dayMs) {
            label = "今天";
          } else if (timelineField === "due" && ts < startOfToday) {
            label = "已逾期";
          } else if (timelineField === "due" && ts < startOfToday + 7 * dayMs) {
            label = "未来 7 天";
          } else if (timelineField !== "due" && ts <= Date.now() && ts >= startOfToday - 6 * dayMs) {
            label = "近 7 天";
          } else if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
            label = "本月";
          } else {
            label = `${d.getFullYear()}年${String(d.getMonth() + 1).padStart(2, "0")}月`;
          }
        }
      }
      if (!bucketMap.has(label)) {
        bucketMap.set(label, []);
        bucketOrder.push(label);
      }
      bucketMap.get(label)!.push(p);
    }

    return bucketOrder.map((label) => ({ label, items: bucketMap.get(label)! }));
  }, [filtered, timelineField]);

  const isFiltered = query.trim() !== "" || filterStatus !== "all" || filterTag !== "all";

  const roots = useMemo(() => {
    if (isFiltered) return filtered;
    const ids = new Set(filtered.map((p) => p.id));
    return filtered.filter((p) => !p.parentId || !ids.has(p.parentId));
  }, [filtered, isFiltered]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ProjectRecord[]>();
    for (const p of filtered) {
      if (!p.parentId) continue;
      const arr = map.get(p.parentId) ?? [];
      arr.push(p);
      map.set(p.parentId, arr);
    }
    return map;
  }, [filtered]);

  const toggleCollapse = (id: string) => {
    setCollapsedParents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePin = async (e: React.MouseEvent, p: ProjectRecord) => {
    e.stopPropagation();
    await updateProject({ id: p.id, pinned: p.pinned !== 1 });
  };

  const openProjectContextMenu = (e: React.MouseEvent, p: ProjectRecord) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, project: p });
  };

  const buildProjectMenuItems = (p: ProjectRecord): ContextMenuItem[] => {
    const firstLoc =
      locations.find((l) => l.projectId === p.id && l.isPrimary === 1) ??
      locations.find((l) => l.projectId === p.id);
    return [
      {
        label: "打开项目导图",
        icon: <Layers className="size-3.5" />,
        onClick: () => navigate(`/projects/${p.id}`),
      },
      {
        label: "打开本地文件列表",
        icon: <FolderKanban className="size-3.5" />,
        onClick: () => navigate(`/projects/${p.id}?view=list`),
      },
      {
        label: "在资源管理器中定位",
        icon: <FolderSearch className="size-3.5" />,
        disabled: !firstLoc,
        onClick: () => {
          if (firstLoc) ipc.fsReveal(firstLoc.path).catch((err) => toast.error(String(err)));
        },
      },
      {
        label: "编辑项目信息",
        icon: <Edit3 className="size-3.5" />,
        dividerBefore: true,
        onClick: () => setEditingProject(p),
      },
      {
        label: "新建子项目",
        icon: <Plus className="size-3.5" />,
        onClick: () => {
          setCreateParentId(p.id);
          setCreateOpen(true);
        },
      },
      {
        label: p.pinned === 1 ? "取消置顶" : "置顶项目",
        icon: <Pin className="size-3.5" />,
        onClick: () => updateProject({ id: p.id, pinned: p.pinned !== 1 }),
      },
      {
        label: "标记为进行中",
        dividerBefore: true,
        disabled: p.status === "active",
        onClick: () => updateProject({ id: p.id, status: "active" }),
      },
      {
        label: "标记为已完成",
        disabled: p.status === "done",
        onClick: () => updateProject({ id: p.id, status: "done" }),
      },
      {
        label: "归档项目",
        disabled: p.status === "archived",
        onClick: () => updateProject({ id: p.id, status: "archived" }),
      },
      {
        label: "删除项目（移入回收站）",
        icon: <Trash2 className="size-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: async () => {
          if (!window.confirm(`确认将项目「${p.name}」移入回收站吗？（本地文件夹不会被删除）`)) return;
          try {
            await softDeleteProject(p.id);
            toast.success(`已将「${p.name}」移入回收站`);
          } catch (e) {
            toast.error(String(e));
          }
        },
      },
    ];
  };

  const renderProjectRow = (p: ProjectRecord, depth = 0) => {
    const locs = locations.filter((l) => l.projectId === p.id);
    const children = !isFiltered ? childrenByParent.get(p.id) ?? [] : [];
    const collapsed = collapsedParents.has(p.id);
    const statusInfo = STATUS_LABELS[p.status] ?? STATUS_LABELS.active;
    const tags = safeJsonParse<string[]>(p.tagsJson, []);

    return (
      <div key={p.id}>
        <div
          onClick={() => navigate(`/projects/${p.id}`)}
          onMouseEnter={prefetchProjectDetail}
          onContextMenu={(e) => openProjectContextMenu(e, p)}
          style={{ paddingLeft: 14 + depth * 22 }}
          className="group flex min-h-12 items-center gap-3 border-b border-[var(--border-subtle)] pr-4 py-2 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <div className="flex w-5 shrink-0 items-center justify-center">
            {children.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(p.id);
                }}
                className="flex size-5 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-active)] cursor-pointer"
              >
                {collapsed ? (
                  <ChevronRight className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
            ) : (
              <Folder className="size-4 text-amber-500/85" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium text-[var(--text-primary)]">{p.name}</span>
              {p.pinned === 1 && <Pin className="size-3 shrink-0 text-amber-500" />}
              {tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]"
                >
                  #{tag}
                </span>
              ))}
            </div>
            {p.summary && (
              <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">{p.summary}</div>
            )}
          </div>

          <div className="hidden items-center gap-2 md:flex">
            {locs.length > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                title={locs.map((l) => l.path).join("\n")}
              >
                <Folder className="size-3 text-amber-500" />
                {locs.length}
              </span>
            )}
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${statusInfo.cls}`}>
              {statusInfo.label}
            </span>
          </div>

          <div className="hidden w-20 items-center gap-1.5 sm:flex">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${p.progress}%` }}
              />
            </div>
            <span className="w-7 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
              {p.progress}%
            </span>
          </div>

          <div className="w-20 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
            {formatRelativeTime(p.updatedAt)}
          </div>

          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            <Button
              size="icon"
              variant="ghost"
              title="新建子项目"
              onClick={(e) => {
                e.stopPropagation();
                setCreateParentId(p.id);
                setCreateOpen(true);
              }}
            >
              <Plus className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title={p.pinned === 1 ? "取消置顶" : "置顶"}
              onClick={(e) => togglePin(e, p)}
            >
              <Pin className="size-3.5" />
            </Button>
          </div>
        </div>

        {!collapsed && children.map((child) => renderProjectRow(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            项目
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            共 {projects.length} 个项目 · 无数量限制，纯本地管理
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <LiquidTabs<"card" | "list" | "timeline">
            value={viewMode}
            onChange={setViewMode}
            items={[
              {
                value: "card",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <LayoutGrid className="size-3.5" />
                    卡片
                  </span>
                ),
              },
              {
                value: "list",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <List className="size-3.5" />
                    列表
                  </span>
                ),
              },
              {
                value: "timeline",
                label: (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" />
                    时间轴
                  </span>
                ),
              },
            ]}
          />
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setCreateParentId(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-4" />
            新建项目
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]/20 px-6 py-2.5">
        <div className="relative w-60">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目名称或标签…"
            className="rounded-full bg-white/70 pl-8 dark:bg-white/5"
          />
        </div>

        <Select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-full bg-white/70 dark:bg-white/5"
        >
          <option value="all">全部状态</option>
          <option value="active">进行中</option>
          <option value="paused">已搁置</option>
          <option value="done">已完成</option>
          <option value="archived">已归档</option>
        </Select>

        {allTags.length > 0 && (
          <Select
            value={filterTag}
            onChange={(e) => setFilterTag(e.target.value)}
            className="rounded-full bg-white/70 dark:bg-white/5"
          >
            <option value="all">全部标签</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </Select>
        )}

        {viewMode !== "timeline" && (
          <Select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="rounded-full bg-white/70 dark:bg-white/5"
          >
            <option value="updated">按最近更新</option>
            <option value="created">按创建时间</option>
            <option value="due">按截止时间</option>
            <option value="name">按名称排序</option>
            <option value="progress">按进度排序</option>
          </Select>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
            <span className="lg-card flex size-14 items-center justify-center rounded-2xl">
              <FolderKanban className="size-7 text-[var(--accent)] opacity-75" />
            </span>
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {projects.length === 0 ? "创建你的第一个项目" : "没有符合筛选条件的项目"}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                绑定本地文件夹后，打开即可用思维导图画布整理所有目录与文件。
              </p>
            </div>
            {projects.length === 0 && (
              <Button
                variant="primary"
                onClick={() => {
                  setCreateParentId(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="size-4" />
                新建项目
              </Button>
            )}
          </div>
        ) : viewMode === "list" ? (
          <div>{roots.map((p) => renderProjectRow(p, 0))}</div>
        ) : viewMode === "timeline" ? (
          <div className="mx-auto flex max-w-4xl flex-col gap-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-muted)]">
                按时间轴回顾所有项目进展与关键节点
              </span>
              <LiquidTabs<"updated" | "created" | "due">
                size="xs"
                value={timelineField}
                onChange={setTimelineField}
                items={[
                  { value: "updated", label: "按更新时间" },
                  { value: "created", label: "按创建时间" },
                  { value: "due", label: "按截止时间" },
                ]}
              />
            </div>

            {timelineGroups.map((group) => (
              <section key={group.label}>
                <div className="mb-2.5 flex items-center gap-2">
                  <span className="size-2.5 rounded-full bg-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft)]" />
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    {group.label}
                  </h3>
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    {group.items.length} 个项目
                  </span>
                </div>
                <div className="ml-1 flex flex-col gap-2 border-l border-[var(--border-strong)]/60 pl-5">
                  {group.items.map((p) => {
                    const locs = locations.filter((l) => l.projectId === p.id);
                    const statusInfo = STATUS_LABELS[p.status] ?? STATUS_LABELS.active;
                    const stamp =
                      timelineField === "created"
                        ? p.createdAt
                        : timelineField === "due"
                        ? p.dueDate
                        : p.updatedAt;
                    return (
                      <div
                        key={p.id}
                        onClick={() => navigate(`/projects/${p.id}`)}
                        onMouseEnter={prefetchProjectDetail}
                        onContextMenu={(e) => openProjectContextMenu(e, p)}
                        className="lg-card flex items-center justify-between gap-4 rounded-2xl px-4 py-3 transition-transform hover:-translate-y-[0.5px] cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Folder className="size-4 shrink-0 text-amber-500" />
                            <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {p.name}
                            </span>
                            {p.pinned === 1 && <Pin className="size-3 shrink-0 text-amber-500" />}
                            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${statusInfo.cls}`}>
                              {statusInfo.label}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                            <span className="truncate">{p.summary || "暂无备注"}</span>
                            {locs.length > 0 && <span className="shrink-0">· {locs.length} 个目录</span>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <div className="hidden w-20 items-center gap-1.5 sm:flex">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent)]"
                                style={{ width: `${p.progress}%` }}
                              />
                            </div>
                            <span className="w-7 text-right text-[10.5px] tabular-nums text-[var(--text-muted)]">
                              {p.progress}%
                            </span>
                          </div>
                          <span className="w-24 text-right text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {stamp
                              ? timelineField === "due"
                                ? stamp.slice(0, 10)
                                : formatRelativeTime(stamp)
                              : "未设置"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => {
              const locs = locations.filter((l) => l.projectId === p.id);
              const statusInfo = STATUS_LABELS[p.status] ?? STATUS_LABELS.active;
              const tags = safeJsonParse<string[]>(p.tagsJson, []);
              return (
                <div
                  key={p.id}
                  onClick={() => navigate(`/projects/${p.id}`)}
                  onMouseEnter={prefetchProjectDetail}
                  onContextMenu={(e) => openProjectContextMenu(e, p)}
                  className="lg-card group flex flex-col justify-between p-4 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Folder className="size-4.5 shrink-0 text-amber-500" />
                        <h3 className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </h3>
                        {p.pinned === 1 && <Pin className="size-3 shrink-0 text-amber-500" />}
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${statusInfo.cls}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 min-h-[2.4em] text-xs leading-relaxed text-[var(--text-secondary)]">
                      {p.summary || "暂无备注"}
                    </p>
                    {tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${p.progress}%` }}
                        />
                      </div>
                      <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                        {p.progress}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>{locs.length} 个本地目录</span>
                      <span>{formatRelativeTime(p.updatedAt)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ProjectFormDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultParentId={createParentId}
        onCreated={(p) => navigate(`/projects/${p.id}`)}
      />

      <ProjectFormDialog
        open={!!editingProject}
        onClose={() => setEditingProject(null)}
        editing={editingProject}
      />

      <ContextMenu
        open={!!ctxMenu}
        x={ctxMenu?.x ?? 0}
        y={ctxMenu?.y ?? 0}
        items={ctxMenu ? buildProjectMenuItems(ctxMenu.project) : []}
        onClose={() => setCtxMenu(null)}
      />
    </div>
  );
}
