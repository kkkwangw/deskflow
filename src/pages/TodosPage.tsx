import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Edit3,
  FileDown,
  List,
  Paperclip,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type TodoWithFiles } from "@/lib/ipc";
import { encodeUtf8Base64 } from "@/lib/fsHelpers";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useTodoStore } from "@/stores/useTodoStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Dialog";
import { FileTypeIcon } from "@/components/FileTypeIcon";

function fileNameOf(p: string) {
  return p.split(/[\\/]/).pop() || p;
}

function extOf(p: string) {
  const name = fileNameOf(p);
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toLocalDatetimeInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day}T${h}:${min}`;
}

const PRIORITY_META: Record<number, { label: string; cls: string }> = {
  0: { label: "低", cls: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
  1: { label: "普通", cls: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  2: { label: "重要", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-400" },
  3: { label: "紧急", cls: "bg-red-500/12 text-red-600 dark:text-red-400" },
};

type SortKey = "title" | "priority" | "dueDate" | "updatedAt";
type ExportRange = "done7" | "done30" | "doneAll" | "openAll";

export function TodoBoard({ projectId, compact = false }: { projectId?: string; compact?: boolean }) {
  const {
    todos,
    createTodo,
    updateTodo,
    toggleTodo,
    softDeleteTodo,
    addTodoFile,
    removeTodoFile,
  } = useTodoStore();
  const projects = useProjectStore((s) => s.projects);
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);

  const [viewMode, setViewMode] = useState<"list" | "table" | "calendar">("list");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"open" | "all" | "done">("open");
  const [projectFilter, setProjectFilter] = useState<string>(projectId ?? "all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");

  // Table sort state
  const [sortKey, setSortKey] = useState<SortKey>("dueDate");
  const [sortAsc, setSortAsc] = useState(true);

  // Export dialog state
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<ExportRange>("done7");

  // Quick add state
  const [quickTitle, setQuickTitle] = useState("");
  const [quickDue, setQuickDue] = useState("");
  const [quickPriority, setQuickPriority] = useState(1);
  const [quickProjectId, setQuickProjectId] = useState<string>(projectId ?? "");

  // Calendar month state
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // Edit dialog state
  const [editing, setEditing] = useState<TodoWithFiles | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editPriority, setEditPriority] = useState(1);
  const [editProjectId, setEditProjectId] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editRemindAt, setEditRemindAt] = useState("");

  const effectiveProjectFilter = projectId ?? projectFilter;

  const projectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return todos.filter((t) => {
      if (effectiveProjectFilter !== "all") {
        if (effectiveProjectFilter === "none" && t.projectId) return false;
        if (effectiveProjectFilter !== "none" && t.projectId !== effectiveProjectFilter) return false;
      }
      if (statusFilter === "open" && t.done === 1) return false;
      if (statusFilter === "done" && t.done === 0) return false;
      if (priorityFilter !== "all" && String(t.priority) !== priorityFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [todos, effectiveProjectFilter, statusFilter, priorityFilter, query]);

  const sortedForTable = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "title") {
        cmp = a.title.localeCompare(b.title, "zh-Hans-CN");
      } else if (sortKey === "priority") {
        cmp = a.priority - b.priority;
      } else if (sortKey === "dueDate") {
        const da = a.dueDate ?? "9999-12-31";
        const db = b.dueDate ?? "9999-12-31";
        cmp = da.localeCompare(db);
      } else {
        cmp = a.updatedAt.localeCompare(b.updatedAt);
      }
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [filtered, sortKey, sortAsc]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortAsc((v) => !v);
    else {
      setSortKey(k);
      setSortAsc(k === "dueDate" || k === "title");
    }
  };

  const groups = useMemo(() => {
    const today = todayStr();
    const overdue: TodoWithFiles[] = [];
    const dueToday: TodoWithFiles[] = [];
    const upcoming: TodoWithFiles[] = [];
    const noDue: TodoWithFiles[] = [];
    const done: TodoWithFiles[] = [];

    for (const t of filtered) {
      if (t.done === 1) {
        done.push(t);
      } else if (!t.dueDate) {
        noDue.push(t);
      } else {
        const d = t.dueDate.slice(0, 10);
        if (d < today) overdue.push(t);
        else if (d === today) dueToday.push(t);
        else upcoming.push(t);
      }
    }

    const byDate = (a: TodoWithFiles, b: TodoWithFiles) =>
      (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || b.priority - a.priority;
    overdue.sort(byDate);
    dueToday.sort((a, b) => b.priority - a.priority);
    upcoming.sort(byDate);

    return [
      { key: "overdue", label: "已逾期", items: overdue, accent: "text-red-600 dark:text-red-400" },
      { key: "today", label: "今天", items: dueToday, accent: "text-[var(--accent)]" },
      { key: "upcoming", label: "即将到期", items: upcoming, accent: "text-amber-600 dark:text-amber-400" },
      { key: "nodue", label: "无截止日期", items: noDue, accent: "text-[var(--text-secondary)]" },
      { key: "done", label: "已完成", items: done, accent: "text-[var(--text-muted)]" },
    ].filter((g) => g.items.length > 0);
  }, [filtered]);

  // Export report Markdown
  const exportMarkdown = useMemo(() => {
    const now = Date.now();
    const scope = todos.filter((t) => {
      if (projectId && t.projectId !== projectId) return false;
      if (exportRange === "openAll") return t.done === 0;
      if (t.done !== 1) return false;
      if (exportRange === "doneAll") return true;
      const doneTs = new Date(t.doneAt ?? t.updatedAt).getTime();
      const days = exportRange === "done7" ? 7 : 30;
      return !Number.isNaN(doneTs) && now - doneTs <= days * 24 * 3600 * 1000;
    });

    const headingMap: Record<ExportRange, string> = {
      done7: "近 7 天已完成清单（周报）",
      done30: "近 30 天已完成清单（月报）",
      doneAll: "全部已完成待办",
      openAll: "当前未完成待办清单",
    };

    const byProject = new Map<string, TodoWithFiles[]>();
    for (const t of scope) {
      const pname = t.projectId ? projectNameMap.get(t.projectId) ?? "其他项目" : "未关联项目";
      const arr = byProject.get(pname) ?? [];
      arr.push(t);
      byProject.set(pname, arr);
    }

    const lines: string[] = [
      `# ${headingMap[exportRange]}`,
      "",
      `> 生成日期：${todayStr()} · 共 ${scope.length} 项`,
      "",
    ];

    if (scope.length === 0) {
      lines.push("（该时间范围内暂无记录）");
    } else {
      for (const [pname, list] of byProject.entries()) {
        lines.push(`## ${pname} (${list.length})`);
        for (const t of list) {
          const check = t.done === 1 ? "x" : " ";
          const pLabel = PRIORITY_META[t.priority]?.label ?? "普通";
          const due = t.dueDate ? ` · 截止 ${t.dueDate.slice(0, 10)}` : "";
          lines.push(`- [${check}] **${t.title}**（${pLabel}${due}）`);
          if (t.note.trim()) lines.push(`  - 备注：${t.note.trim().replace(/\r?\n/g, " ")}`);
        }
        lines.push("");
      }
    }
    return lines.join("\n");
  }, [todos, projectId, exportRange, projectNameMap]);

  const handleSaveExport = async () => {
    const dest = await ipc.pickSaveFile("导出待办清单 Markdown", `deskflow-todos-${todayStr()}.md`, [
      { name: "Markdown", extensions: ["md"] },
    ]);
    if (!dest) return;
    try {
      await ipc.fsWriteBytes(dest, encodeUtf8Base64(exportMarkdown));
      toast.success("已导出 Markdown 清单");
    } catch (e) {
      toast.error(`导出失败: ${String(e)}`);
    }
  };

  const handleQuickAdd = async () => {
    const title = quickTitle.trim();
    if (!title) return;
    try {
      await createTodo({
        title,
        priority: quickPriority,
        dueDate: quickDue || null,
        projectId: projectId ?? (quickProjectId || null),
      });
      setQuickTitle("");
      setQuickDue("");
      toast.success("已添加待办");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const openEdit = (t: TodoWithFiles) => {
    setEditing(t);
    setEditTitle(t.title);
    setEditNote(t.note);
    setEditPriority(t.priority);
    setEditProjectId(t.projectId ?? "");
    setEditStartDate(t.startDate?.slice(0, 10) ?? "");
    setEditDueDate(t.dueDate?.slice(0, 10) ?? "");
    setEditRemindAt(toLocalDatetimeInput(t.remindAt));
  };

  const handleSaveEdit = async () => {
    if (!editing || !editTitle.trim()) return;
    try {
      await updateTodo({
        id: editing.id,
        title: editTitle.trim(),
        note: editNote,
        priority: editPriority,
        projectId: editProjectId || null,
        startDate: editStartDate || null,
        dueDate: editDueDate || null,
        remindAt: editRemindAt ? new Date(editRemindAt).toISOString() : null,
      });
      setEditing(null);
      toast.success("待办已更新");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleAttachFile = async (todoId: string) => {
    const paths = await ipc.pickFiles("关联本地文件到待办");
    if (paths.length === 0) return;
    try {
      for (const p of paths) {
        await addTodoFile(todoId, p);
      }
      if (editing && editing.id === todoId) {
        const refreshed = useTodoStore.getState().todos.find((x) => x.id === todoId);
        if (refreshed) setEditing(refreshed);
      }
      toast.success(`已关联 ${paths.length} 个文件`);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleRemoveFile = async (todoId: string, fileId: string) => {
    try {
      await removeTodoFile(fileId);
      if (editing && editing.id === todoId) {
        const refreshed = useTodoStore.getState().todos.find((x) => x.id === todoId);
        if (refreshed) setEditing(refreshed);
      }
    } catch (e) {
      toast.error(String(e));
    }
  };

  const previewFile = (path: string, pid: string | null) => {
    setPreviewTarget(
      {
        name: fileNameOf(path),
        path,
        isDir: false,
        size: 0,
        modified: null,
        ext: extOf(path),
      },
      pid ?? undefined
    );
  };

  const calendarDays = useMemo(() => {
    const first = new Date(calMonth.year, calMonth.month, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
    const cells: { dateStr: string; day: number; inMonth: boolean }[] = [];

    const prevDays = new Date(calMonth.year, calMonth.month, 0).getDate();
    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = prevDays - i;
      const dt = new Date(calMonth.year, calMonth.month - 1, d);
      cells.push({
        dateStr: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        day: d,
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ dateStr, day: d, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const d = cells.length - (startWeekday + daysInMonth) + 1;
      const dt = new Date(calMonth.year, calMonth.month + 1, d);
      cells.push({
        dateStr: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        day: d,
        inMonth: false,
      });
    }
    return cells;
  }, [calMonth]);

  const renderRow = (t: TodoWithFiles) => {
    const pMeta = PRIORITY_META[t.priority] ?? PRIORITY_META[1];
    const today = todayStr();
    const isOverdue = t.done === 0 && !!t.dueDate && t.dueDate.slice(0, 10) < today;
    return (
      <div
        key={t.id}
        className={cn(
          "group flex flex-col gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors hover:border-[var(--border-strong)]",
          t.done === 1 && "opacity-65"
        )}
      >
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => toggleTodo(t.id, t.done === 0)}
            className="mt-0.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
            title={t.done === 1 ? "标记为未完成" : "标记为已完成"}
          >
            {t.done === 1 ? (
              <CheckCircle2 className="size-4 text-[var(--success)]" />
            ) : (
              <Circle className="size-4" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "text-[13px] font-medium text-[var(--text-primary)]",
                  t.done === 1 && "line-through text-[var(--text-muted)]"
                )}
              >
                {t.title}
              </span>
              <span className={cn("rounded px-1.5 py-0.5 text-[10.5px] font-medium", pMeta.cls)}>
                {pMeta.label}
              </span>
              {!projectId && t.projectId && projectNameMap.has(t.projectId) && (
                <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  {projectNameMap.get(t.projectId)}
                </span>
              )}
              {t.dueDate && (
                <span
                  className={cn(
                    "text-[11px] tabular-nums",
                    isOverdue ? "font-medium text-red-600 dark:text-red-400" : "text-[var(--text-muted)]"
                  )}
                >
                  截止 {t.dueDate.slice(0, 10)}
                </span>
              )}
              {t.remindAt && t.done === 0 && (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                  <Bell className="size-3" />
                  {toLocalDatetimeInput(t.remindAt).replace("T", " ")}
                </span>
              )}
            </div>
            {t.note && (
              <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">{t.note}</p>
            )}
            {t.files.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {t.files.map((f) => (
                  <div
                    key={f.id}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => previewFile(f.filePath, t.projectId)}
                      className="inline-flex items-center gap-1 hover:text-[var(--accent)] cursor-pointer"
                      title={f.filePath}
                    >
                      <FileTypeIcon ext={extOf(f.filePath)} className="size-3.5" />
                      <span className="max-w-[160px] truncate">{fileNameOf(f.filePath)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveFile(t.id, f.id)}
                      className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      title="移除关联"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <Button size="icon" variant="ghost" title="关联文件" onClick={() => handleAttachFile(t.id)}>
              <Paperclip className="size-3.5" />
            </Button>
            <Button size="icon" variant="ghost" title="编辑" onClick={() => openEdit(t)}>
              <Edit3 className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="移入回收站"
              onClick={() => {
                softDeleteTodo(t.id);
                toast.success("已移入回收站");
              }}
            >
              <Trash2 className="size-3.5 text-[var(--text-muted)] hover:text-red-500" />
            </Button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Quick-add bar */}
      <div className={cn("border-b border-[var(--border-subtle)]", compact ? "px-3 py-2.5" : "px-5 py-3")}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleQuickAdd()}
            placeholder="快速添加待办事项，回车确认…"
            className="min-w-[200px] flex-1"
          />
          <select
            value={quickPriority}
            onChange={(e) => setQuickPriority(Number(e.target.value))}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none focus:border-[var(--accent)]"
          >
            <option value={0}>低优先级</option>
            <option value={1}>普通</option>
            <option value={2}>重要</option>
            <option value={3}>紧急</option>
          </select>
          <input
            type="date"
            value={quickDue}
            onChange={(e) => setQuickDue(e.target.value)}
            title="截止日期"
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none focus:border-[var(--accent)]"
          />
          {!projectId && (
            <select
              value={quickProjectId}
              onChange={(e) => setQuickProjectId(e.target.value)}
              className="h-8 max-w-[160px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none focus:border-[var(--accent)]"
            >
              <option value="">不关联项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <Button variant="primary" size="sm" onClick={handleQuickAdd}>
            <Plus className="size-3.5" />
            添加
          </Button>
        </div>

        {/* Filters */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "open", label: "未完成" },
                { id: "all", label: "全部" },
                { id: "done", label: "已完成" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs cursor-pointer transition-colors",
                  statusFilter === s.id
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                )}
              >
                {s.label}
              </button>
            ))}
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
            >
              <option value="all">所有优先级</option>
              <option value="3">紧急</option>
              <option value="2">重要</option>
              <option value="1">普通</option>
              <option value="0">低</option>
            </select>
            {!projectId && (
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-7 max-w-[160px] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
              >
                <option value="all">全部项目</option>
                <option value="none">未关联项目</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选待办…"
                className="h-7 w-36 pl-7 text-xs"
              />
            </div>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setExportOpen(true)}>
              <FileDown className="size-3.5" />
              导出周报
            </Button>
            <div className="flex items-center rounded-lg border border-[var(--border-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-0.5 text-xs cursor-pointer",
                  viewMode === "list"
                    ? "bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                <List className="size-3.5" />
                列表
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-0.5 text-xs cursor-pointer",
                  viewMode === "table"
                    ? "bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                <Table2 className="size-3.5" />
                表格
              </button>
              <button
                type="button"
                onClick={() => setViewMode("calendar")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-0.5 text-xs cursor-pointer",
                  viewMode === "calendar"
                    ? "bg-[var(--bg-muted)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                <Calendar className="size-3.5" />
                日历
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className={cn("flex-1 overflow-y-auto", compact ? "p-3" : "p-5")}>
        {viewMode === "list" &&
          (groups.length === 0 ? (
            <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
              <CheckCircle2 className="size-9 opacity-35" />
              <p className="text-xs">暂无符合条件的待办事项</p>
            </div>
          ) : (
            <div className="mx-auto flex max-w-4xl flex-col gap-5">
              {groups.map((g) => (
                <section key={g.key}>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className={cn("text-xs font-semibold", g.accent)}>
                      {g.label}
                      <span className="ml-1.5 font-normal tabular-nums text-[var(--text-muted)]">
                        {g.items.length}
                      </span>
                    </h3>
                  </div>
                  <div className="flex flex-col gap-1.5">{g.items.map(renderRow)}</div>
                </section>
              ))}
            </div>
          ))}

        {viewMode === "table" && (
          <div className="mx-auto max-w-5xl overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 text-left text-[var(--text-secondary)]">
                  <th className="w-10 px-3 py-2 text-center">完成</th>
                  <th className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleSort("title")}
                      className="inline-flex items-center gap-1 font-medium cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      标题 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  {!projectId && <th className="w-32 px-3 py-2 font-medium">项目</th>}
                  <th className="w-24 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleSort("priority")}
                      className="inline-flex items-center gap-1 font-medium cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      优先级 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  <th className="w-36 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleSort("dueDate")}
                      className="inline-flex items-center gap-1 font-medium cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      截止日 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  <th className="w-16 px-3 py-2 text-center font-medium">附件</th>
                  <th className="w-24 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => toggleSort("updatedAt")}
                      className="inline-flex items-center gap-1 font-medium cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      更新 <ArrowUpDown className="size-3" />
                    </button>
                  </th>
                  <th className="w-20 px-3 py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {sortedForTable.length === 0 ? (
                  <tr>
                    <td colSpan={projectId ? 7 : 8} className="py-12 text-center text-[var(--text-muted)]">
                      暂无符合条件的待办事项
                    </td>
                  </tr>
                ) : (
                  sortedForTable.map((t) => (
                    <tr
                      key={t.id}
                      className={cn(
                        "border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-[var(--bg-hover)]",
                        t.done === 1 && "opacity-60"
                      )}
                    >
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => toggleTodo(t.id, t.done === 0)}
                          className="cursor-pointer"
                        >
                          {t.done === 1 ? (
                            <CheckCircle2 className="mx-auto size-4 text-[var(--success)]" />
                          ) : (
                            <Circle className="mx-auto size-4 text-[var(--text-muted)]" />
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          className={cn(
                            "text-left font-medium hover:text-[var(--accent)] cursor-pointer",
                            t.done === 1 && "line-through text-[var(--text-muted)]"
                          )}
                        >
                          {t.title}
                        </button>
                      </td>
                      {!projectId && (
                        <td className="px-3 py-2 text-[var(--text-secondary)]">
                          <span className="line-clamp-1">
                            {t.projectId ? projectNameMap.get(t.projectId) ?? "-" : "-"}
                          </span>
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <select
                          value={t.priority}
                          onChange={(e) => updateTodo({ id: t.id, priority: Number(e.target.value) })}
                          className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[11px] outline-none"
                        >
                          <option value={0}>低</option>
                          <option value={1}>普通</option>
                          <option value={2}>重要</option>
                          <option value={3}>紧急</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="date"
                          value={t.dueDate?.slice(0, 10) ?? ""}
                          onChange={(e) => updateTodo({ id: t.id, dueDate: e.target.value || null })}
                          className="h-6 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-[11px] outline-none tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums text-[var(--text-muted)]">
                        {t.files.length > 0 ? t.files.length : "-"}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-[var(--text-muted)]">
                        {formatRelativeTime(t.updatedAt)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-0.5">
                          <Button size="icon" variant="ghost" className="size-6" onClick={() => openEdit(t)}>
                            <Edit3 className="size-3" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-6"
                            onClick={() => {
                              softDeleteTodo(t.id);
                              toast.success("已移入回收站");
                            }}
                          >
                            <Trash2 className="size-3 text-[var(--text-muted)] hover:text-red-500" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {viewMode === "calendar" && (
          <div className="mx-auto flex max-w-5xl flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold tabular-nums">
                {calMonth.year} 年 {calMonth.month + 1} 月
              </h3>
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setCalMonth((m) =>
                      m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 }
                    )
                  }
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const now = new Date();
                    setCalMonth({ year: now.getFullYear(), month: now.getMonth() });
                  }}
                >
                  今天
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setCalMonth((m) =>
                      m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 }
                    )
                  }
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--border-subtle)]">
              {["日", "一", "二", "三", "四", "五", "六"].map((w) => (
                <div
                  key={w}
                  className="bg-[var(--bg-muted)] py-1.5 text-center text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  周{w}
                </div>
              ))}
              {calendarDays.map((cell) => {
                const isToday = cell.dateStr === todayStr();
                const dayTodos = filtered.filter(
                  (t) => t.dueDate && t.dueDate.slice(0, 10) === cell.dateStr
                );
                return (
                  <div
                    key={cell.dateStr}
                    onDoubleClick={() => setQuickDue(cell.dateStr)}
                    className={cn(
                      "min-h-[92px] bg-[var(--bg-surface)] p-1.5",
                      !cell.inMonth && "bg-[var(--bg-canvas)]/70 opacity-55"
                    )}
                    title="双击将此日期设为上方快速添加截止日"
                  >
                    <div
                      className={cn(
                        "mb-1 inline-flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums",
                        isToday
                          ? "bg-[var(--accent)] font-semibold text-white"
                          : "text-[var(--text-secondary)]"
                      )}
                    >
                      {cell.day}
                    </div>
                    <div className="flex flex-col gap-1">
                      {dayTodos.slice(0, 4).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => openEdit(t)}
                          className={cn(
                            "truncate rounded px-1.5 py-0.5 text-left text-[10.5px] cursor-pointer",
                            t.done === 1
                              ? "bg-[var(--bg-muted)] line-through text-[var(--text-muted)]"
                              : t.priority >= 3
                              ? "bg-red-500/15 text-red-700 dark:text-red-300"
                              : t.priority === 2
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-[var(--accent-soft)] text-[var(--accent)]"
                          )}
                        >
                          {t.title}
                        </button>
                      ))}
                      {dayTodos.length > 4 && (
                        <span className="px-1 text-[10px] text-[var(--text-muted)]">
                          还有 {dayTodos.length - 4} 项
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Export Report Dialog */}
      <Dialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="导出待办周报 / 清单"
        maxWidth="max-w-2xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setExportOpen(false)}>
              关闭
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(exportMarkdown);
                toast.success("已复制 Markdown 到剪贴板");
              }}
            >
              <Copy className="size-3.5" />
              复制 Markdown
            </Button>
            <Button variant="primary" onClick={handleSaveExport}>
              <Download className="size-3.5" />
              保存为 .md
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "done7", label: "近 7 天已完成" },
                { id: "done30", label: "近 30 天已完成" },
                { id: "doneAll", label: "全部已完成" },
                { id: "openAll", label: "全部未完成" },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setExportRange(r.id)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs cursor-pointer",
                  exportRange === r.id
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
          <pre className="max-h-[48vh] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
            {exportMarkdown}
          </pre>
        </div>
      </Dialog>

      {/* Edit dialog */}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title="编辑待办"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSaveEdit}>
              保存
            </Button>
          </>
        }
      >
        {editing && (
          <div className="flex flex-col gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                标题
              </label>
              <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                备注
              </label>
              <textarea
                rows={3}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  优先级
                </label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(Number(e.target.value))}
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                >
                  <option value={0}>低</option>
                  <option value={1}>普通</option>
                  <option value={2}>重要</option>
                  <option value={3}>紧急</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  关联项目
                </label>
                <select
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                >
                  <option value="">不关联</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  开始日期
                </label>
                <input
                  type="date"
                  value={editStartDate}
                  onChange={(e) => setEditStartDate(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  截止日期
                </label>
                <input
                  type="date"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                本地提醒时间
              </label>
              <input
                type="datetime-local"
                value={editRemindAt}
                onChange={(e) => setEditRemindAt(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  关联文件 ({editing.files.length})
                </label>
                <Button size="sm" variant="outline" onClick={() => handleAttachFile(editing.id)}>
                  <Paperclip className="size-3.5" />
                  添加文件
                </Button>
              </div>
              {editing.files.length > 0 && (
                <div className="flex flex-col gap-1">
                  {editing.files.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => previewFile(f.filePath, editProjectId || null)}
                        className="flex min-w-0 items-center gap-1.5 text-left hover:text-[var(--accent)] cursor-pointer"
                      >
                        <FileTypeIcon ext={extOf(f.filePath)} className="size-3.5 shrink-0" />
                        <span className="truncate">{fileNameOf(f.filePath)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(editing.id, f.id)}
                        className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

export function TodosPage() {
  const todos = useTodoStore((s) => s.todos);
  const openCount = todos.filter((t) => t.done === 0).length;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <h1 className="text-[17px] font-semibold">待办事项</h1>
        <p className="text-xs text-[var(--text-muted)]">
          当前共 {openCount} 项未完成，支持清单 / 表格 / 月历三视图、文件关联、周报导出与本地提醒。
        </p>
      </div>
      <div className="min-h-0 flex-1">
        <TodoBoard />
      </div>
    </div>
  );
}
