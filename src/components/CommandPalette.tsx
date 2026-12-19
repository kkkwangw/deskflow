import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  CheckSquare,
  DatabaseBackup,
  FolderKanban,
  LayoutDashboard,
  Loader2,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type SearchHit } from "@/lib/ipc";
import { formatBytes, safeJsonParse } from "@/lib/format";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { FileTypeIcon } from "./FileTypeIcon";

export function CommandPalette() {
  const navigate = useNavigate();
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    theme,
    setTheme,
    setPreviewTarget,
  } = useUiStore();
  const { projects, locations } = useProjectStore();
  const todos = useTodoStore((s) => s.todos);
  const archives = useArchiveStore((s) => s.archives);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const ticketRef = useRef(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === "Escape" && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery("");
      setHits([]);
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      ticketRef.current += 1;
      ipc.fsCancelSearch(ticketRef.current).catch(() => {});
    }
  }, [commandPaletteOpen]);

  const q = query.trim().toLowerCase();

  const matchedProjects = useMemo(() => {
    const list = q
      ? projects.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.code.toLowerCase().includes(q) ||
            p.summary.toLowerCase().includes(q)
        )
      : projects.slice(0, 5);
    return list.slice(0, 8);
  }, [projects, q]);

  const matchedTodos = useMemo(() => {
    if (!q) return [];
    return todos
      .filter((t) => t.title.toLowerCase().includes(q) || t.note.toLowerCase().includes(q))
      .slice(0, 6);
  }, [todos, q]);

  const matchedArchives = useMemo(() => {
    if (!q) return [];
    return archives
      .filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.note.toLowerCase().includes(q) ||
          a.projectName.toLowerCase().includes(q) ||
          safeJsonParse<string[]>(a.tagsJson, []).some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [archives, q]);

  const activeProjectIds = useMemo(() => new Set(projects.map((p) => p.id)), [projects]);
  const activeLocations = useMemo(
    () => locations.filter((l) => activeProjectIds.has(l.projectId)),
    [locations, activeProjectIds]
  );

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const raw = query.trim();
    if (!raw) {
      setHits([]);
      setSearching(false);
      return;
    }
    const roots = Array.from(new Set(activeLocations.map((l) => l.path)));
    if (roots.length === 0) {
      setHits([]);
      return;
    }

    const myTicket = ++ticketRef.current;
    setSearching(true);
    const timer = setTimeout(() => {
      ipc
        .fsSearch(roots, raw, myTicket, undefined, 30)
        .then((res) => {
          if (ticketRef.current === myTicket) setHits(res);
        })
        .catch(() => {})
        .finally(() => {
          if (ticketRef.current === myTicket) setSearching(false);
        });
    }, 180);

    return () => clearTimeout(timer);
  }, [commandPaletteOpen, activeLocations, query]);

  if (!commandPaletteOpen) return null;

  const rootProjectMap = new Map<string, string>();
  for (const l of activeLocations) rootProjectMap.set(l.path, l.projectId);

  const isDarkNow =
    theme === "dark" ||
    (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  const runBackup = async () => {
    setCommandPaletteOpen(false);
    try {
      const res = await ipc.dataBackup();
      toast.success(`数据库已备份: ${res.name}`, { description: formatBytes(res.size) });
    } catch (e) {
      toast.error(`备份失败: ${String(e)}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/28 px-4 pt-[12vh] backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div role="dialog" aria-modal="true" className="lg-card w-full max-w-xl overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="size-4 shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目、本地文件、待办或归档…"
            className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {searching && <Loader2 className="size-4 animate-spin text-[var(--text-muted)]" />}
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {matchedProjects.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                项目 ({matchedProjects.length})
              </div>
              {matchedProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate(`/projects/${p.id}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <FolderKanban className="size-4 shrink-0 text-[var(--accent)]" />
                  <span className="flex-1 truncate text-[13px] font-medium">{p.name}</span>
                  {p.code && (
                    <span className="rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                      {p.code}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {matchedArchives.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                归档 ({matchedArchives.length})
              </div>
              {matchedArchives.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate(
                      `/archives?project=${encodeURIComponent(a.projectId)}&archive=${encodeURIComponent(a.id)}`
                    );
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Archive className="size-4 shrink-0 text-[var(--accent)]" />
                  <span className="flex-1 truncate text-[13px]">{a.title}</span>
                  {a.projectName && (
                    <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                      {a.projectName}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {matchedTodos.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                待办 ({matchedTodos.length})
              </div>
              {matchedTodos.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate("/todos");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <CheckSquare className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="flex-1 truncate text-[13px]">{t.title}</span>
                  {t.dueDate && (
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      {t.dueDate.slice(0, 10)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {q && hits.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                本地文件 ({hits.length})
              </div>
              {hits.map((h) => (
                <button
                  key={h.path}
                  type="button"
                  onClick={() => {
                    const pid = rootProjectMap.get(h.root);
                    setCommandPaletteOpen(false);
                    if (pid) navigate(`/projects/${pid}`);
                    setPreviewTarget(
                      {
                        name: h.name,
                        path: h.path,
                        isDir: h.isDir,
                        size: h.size,
                        modified: h.modified,
                        ext: h.ext,
                      },
                      pid
                    );
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <FileTypeIcon ext={h.ext} isDir={h.isDir} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px]">{h.name}</div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">{h.rel}</div>
                  </div>
                  {!h.isDir && (
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatBytes(h.size)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
              快捷操作
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <LayoutDashboard className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">回到工作台首页</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/todos");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">前往待办清单</span>
            </button>
            <button
              type="button"
              onClick={runBackup}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <DatabaseBackup className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">立即备份本地数据库</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTheme(isDarkNow ? "light" : "dark");
                setCommandPaletteOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {isDarkNow ? (
                <Sun className="size-4 text-[var(--text-secondary)]" />
              ) : (
                <Moon className="size-4 text-[var(--text-secondary)]" />
              )}
              <span className="text-[13px]">切换到{isDarkNow ? "浅色" : "深色"}外观</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/settings");
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Settings className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">打开设置与数据管理</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
