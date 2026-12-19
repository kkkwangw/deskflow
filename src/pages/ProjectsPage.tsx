import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronDown,
  ChevronRight,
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
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type ProjectRecord } from "@/lib/ipc";
import { formatRelativeTime, safeJsonParse } from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "@/components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { Input, Select } from "@/components/ui/Input";
import { ProjectFormDialog, TypeAndStageManagerDialog } from "@/components/ProjectFormDialog";

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  active: { label: "进行中", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  paused: { label: "已搁置", cls: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  done: { label: "已完成", cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  archived: { label: "已归档", cls: "bg-zinc-500/10 text-zinc-500" },
};

export function ProjectsPage() {
  const navigate = useNavigate();
  const { projects, locations, types, stages, updateProject, softDeleteProject } =
    useProjectStore();

  const [query, setQuery] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterTag, setFilterTag] = useState("all");
  const [sortBy, setSortBy] = useState<"updated" | "name" | "progress">("updated");
  const [viewMode, setViewMode] = useState<"list" | "card">("list");
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(new Set());

  const [createOpen, setCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [typeMgrOpen, setTypeMgrOpen] = useState(false);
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
      if (filterType !== "all" && p.typeId !== filterType) return false;
      if (filterStatus !== "all" && p.status !== filterStatus) return false;
      if (filterTag !== "all") {
        const tags = safeJsonParse<string[]>(p.tagsJson, []);
        if (!tags.includes(filterTag)) return false;
      }
      if (q) {
        const tags = safeJsonParse<string[]>(p.tagsJson, []).join(" ");
        const hay = `${p.name} ${p.code} ${p.summary} ${tags}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return b.pinned - a.pinned;
      if (sortBy === "name") return a.name.localeCompare(b.name, "zh-Hans-CN");
      if (sortBy === "progress") return b.progress - a.progress;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [projects, query, filterType, filterStatus, filterTag, sortBy]);

  const isFiltered =
    query.trim() !== "" || filterType !== "all" || filterStatus !== "all" || filterTag !== "all";

  // Build parent -> children rows when not flat-filtered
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

  const handleTrash = async (e: React.MouseEvent, p: ProjectRecord) => {
    e.stopPropagation();
    await softDeleteProject(p.id);
    toast.success(`已将「${p.name}」移入回收站`);
  };

  const openProjectContextMenu = (e: React.MouseEvent, p: ProjectRecord) => {
    e.preventDefault();
    e.stopPropagation();
    setCtxMenu({ x: e.clientX, y: e.clientY, project: p });
  };

  const buildProjectMenuItems = (p: ProjectRecord): ContextMenuItem[] => {
    const firstLoc = locations.find((l) => l.projectId === p.id && l.isPrimary === 1) ??
      locations.find((l) => l.projectId === p.id);
    return [
      {
        label: "打开项目",
        icon: <FolderKanban className="size-3.5" />,
        onClick: () => navigate(`/projects/${p.id}`),
      },
      {
        label: "在项目画布中打开",
        icon: <Layers className="size-3.5" />,
        onClick: () => navigate(`/projects/${p.id}?tab=canvas`),
      },
      {
        label: "打开本地文件夹",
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
        label: "移入回收站",
        icon: <Trash2 className="size-3.5" />,
        danger: true,
        dividerBefore: true,
        onClick: async () => {
          await softDeleteProject(p.id);
          toast.success(`已将「${p.name}」移入回收站`);
        },
      },
    ];
  };

  const renderProjectRow = (p: ProjectRecord, depth = 0) => {
    const pt = types.find((t) => t.id === p.typeId);
    const st = stages.find((s) => s.id === p.stageId);
    const locs = locations.filter((l) => l.projectId === p.id);
    const children = !isFiltered ? childrenByParent.get(p.id) ?? [] : [];
    const collapsed = collapsedParents.has(p.id);
    const statusInfo = STATUS_LABELS[p.status] ?? STATUS_LABELS.active;
    const tags = safeJsonParse<string[]>(p.tagsJson, []);

    return (
      <div key={p.id}>
        <div
          onClick={() => navigate(`/projects/${p.id}`)}
          onContextMenu={(e) => openProjectContextMenu(e, p)}
          style={{ paddingLeft: 12 + depth * 22 }}
          className="group flex min-h-11 items-center gap-3 border-b border-[var(--border-subtle)] pr-3 py-2 hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
        >
          <div className="flex w-5 shrink-0 items-center justify-center">
            {children.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleCollapse(p.id);
                }}
                className="flex size-5 items-center justify-center rounded hover:bg-[var(--bg-active)] text-[var(--text-muted)] cursor-pointer"
              >
                {collapsed ? (
                  <ChevronRight className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
              </button>
            ) : (
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: pt?.color ?? "#4f46e5" }}
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium text-[var(--text-primary)]">{p.name}</span>
              {p.code && (
                <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-secondary)]">
                  {p.code}
                </span>
              )}
              {p.pinned === 1 && <Pin className="size-3 shrink-0 text-amber-500" />}
              {tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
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
                className="inline-flex items-center gap-1 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
                title={locs.map((l) => l.path).join("\n")}
              >
                <Folder className="size-3 text-amber-500" />
                {locs.length}
              </span>
            )}
            {st && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px]">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: st.color }} />
                {st.name}
              </span>
            )}
            <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${statusInfo.cls}`}>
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

          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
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
            <Button
              size="icon"
              variant="ghost"
              title="移入回收站"
              onClick={(e) => handleTrash(e, p)}
            >
              <Trash2 className="size-3.5 text-[var(--danger)]" />
            </Button>
          </div>
        </div>

        {!collapsed && children.map((child) => renderProjectRow(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <div>
          <h1 className="text-[17px] font-semibold text-[var(--text-primary)]">项目工作台</h1>
          <p className="text-xs text-[var(--text-muted)]">
            当前共 {projects.length} 个项目与子项目 · 无数量限制，纯本地存储
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setTypeMgrOpen(true)}>
            <SlidersHorizontal className="size-3.5" />
            类型与阶段
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setCreateParentId(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-3.5" />
            新建项目
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-2.5">
        <div className="relative w-60">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选项目名称、编号、标签…"
            className="pl-8"
          />
        </div>

        <Select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="all">全部类型</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>

        <Select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="all">全部状态</option>
          <option value="active">进行中</option>
          <option value="paused">已搁置</option>
          <option value="done">已完成</option>
          <option value="archived">已归档</option>
        </Select>

        {allTags.length > 0 && (
          <Select value={filterTag} onChange={(e) => setFilterTag(e.target.value)}>
            <option value="all">全部标签</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </Select>
        )}

        <Select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
          <option value="updated">按最近更新</option>
          <option value="name">按名称排序</option>
          <option value="progress">按进度排序</option>
        </Select>

        <div className="ml-auto flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`rounded-md p-1 cursor-pointer ${
              viewMode === "list"
                ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                : "text-[var(--text-muted)]"
            }`}
            title="列表视图"
          >
            <List className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode("card")}
            className={`rounded-md p-1 cursor-pointer ${
              viewMode === "card"
                ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                : "text-[var(--text-muted)]"
            }`}
            title="卡片视图"
          >
            <LayoutGrid className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-[var(--bg-surface)]">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
            <FolderKanban className="size-11 text-[var(--text-muted)] opacity-50" />
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {projects.length === 0 ? "还没有创建任何项目" : "没有符合筛选条件的项目"}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                点击右上角「新建项目」开始管理本地工程、文件夹与交付版本。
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
                创建第一个项目
              </Button>
            )}
          </div>
        ) : viewMode === "list" ? (
          <div>{roots.map((p) => renderProjectRow(p, 0))}</div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => {
              const pt = types.find((t) => t.id === p.typeId);
              const st = stages.find((s) => s.id === p.stageId);
              const locs = locations.filter((l) => l.projectId === p.id);
              const statusInfo = STATUS_LABELS[p.status] ?? STATUS_LABELS.active;
              return (
                <div
                  key={p.id}
                  onClick={() => navigate(`/projects/${p.id}`)}
                  onContextMenu={(e) => openProjectContextMenu(e, p)}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 hover:border-[var(--border-strong)] cursor-pointer transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="size-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: pt?.color ?? "#4f46e5" }}
                        />
                        <h3 className="truncate font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </h3>
                      </div>
                      <span className={`rounded px-1.5 py-0.5 text-[11px] ${statusInfo.cls}`}>
                        {statusInfo.label}
                      </span>
                    </div>
                    {p.code && (
                      <div className="mt-1 text-[11px] font-mono text-[var(--text-muted)]">
                        {p.code}
                      </div>
                    )}
                    <p className="mt-2 line-clamp-2 text-xs text-[var(--text-secondary)]">
                      {p.summary || "暂无项目简介"}
                    </p>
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
                      <span>
                        {st?.name ?? pt?.name ?? ""} · {locs.length} 个目录
                      </span>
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

      <TypeAndStageManagerDialog open={typeMgrOpen} onClose={() => setTypeMgrOpen(false)} />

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
