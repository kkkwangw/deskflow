import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookOpen,
  CheckSquare,
  DatabaseBackup,
  FolderKanban,
  Inbox,
  Library,
  Loader2,
  Moon,
  Plus,
  Search,
  Settings,
  StickyNote,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type SearchHit } from "@/lib/ipc";
import { formatBytes } from "@/lib/format";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useNoteStore } from "@/stores/useNoteStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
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
  const { projects, locations, types } = useProjectStore();
  const todos = useTodoStore((s) => s.todos);
  const notes = useNoteStore((s) => s.notes);
  const docs = useKnowledgeStore((s) => s.docs);
  const libItems = useLibraryStore((s) => s.items);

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

  const matchedNotes = useMemo(() => {
    if (!q) return [];
    return notes
      .filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
      .slice(0, 5);
  }, [notes, q]);

  const matchedDocs = useMemo(() => {
    if (!q) return [];
    return docs
      .filter((d) => d.title.toLowerCase().includes(q) || d.plainText.toLowerCase().includes(q))
      .slice(0, 6);
  }, [docs, q]);

  const matchedLibrary = useMemo(() => {
    if (!q) return [];
    return libItems
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.code.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [libItems, q]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const raw = query.trim();
    if (!raw) {
      setHits([]);
      setSearching(false);
      return;
    }
    const roots = Array.from(new Set(locations.map((l) => l.path)));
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
  }, [commandPaletteOpen, locations, query]);

  if (!commandPaletteOpen) return null;

  const rootProjectMap = new Map<string, string>();
  for (const l of locations) rootProjectMap.set(l.path, l.projectId);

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
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[11vh] px-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目、待办、速记、知识库、资料库或本地文件…"
            className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {searching && <Loader2 className="size-4 animate-spin text-[var(--text-muted)]" />}
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {matchedProjects.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                项目 ({matchedProjects.length})
              </div>
              {matchedProjects.map((p) => {
                const pt = types.find((t) => t.id === p.typeId);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCommandPaletteOpen(false);
                      navigate(`/projects/${p.id}`);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <FolderKanban
                      className="size-4 shrink-0"
                      style={{ color: pt?.color ?? "#4f46e5" }}
                    />
                    <span className="flex-1 truncate text-[13px] font-medium">{p.name}</span>
                    {p.code && (
                      <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {p.code}
                      </span>
                    )}
                    <span className="text-[11px] text-[var(--text-muted)]">{pt?.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {matchedDocs.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                知识库 ({matchedDocs.length})
              </div>
              {matchedDocs.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate(`/knowledge?doc=${d.id}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <BookOpen className="size-4 shrink-0 text-[var(--accent)]" />
                  <span className="flex-1 truncate text-[13px]">{d.icon} {d.title}</span>
                </button>
              ))}
            </div>
          )}

          {matchedLibrary.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                资料库 ({matchedLibrary.length})
              </div>
              {matchedLibrary.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate(`/library?item=${it.id}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Library className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="flex-1 truncate text-[13px]">{it.title}</span>
                  {it.code && (
                    <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                      {it.code}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {matchedTodos.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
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
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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

          {matchedNotes.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                速记 ({matchedNotes.length})
              </div>
              {matchedNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    navigate("/notes");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <StickyNote className="size-4 shrink-0 text-purple-600 dark:text-purple-400" />
                  <span className="flex-1 truncate text-[13px]">
                    {n.title || n.content.slice(0, 32)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {q && hits.length > 0 && (
            <div className="mb-2">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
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
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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
            <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
              快捷操作
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/desk");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Inbox className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">打开案头收件箱</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/todos");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">前往待办事项</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/notes");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">前往速记</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(false);
                navigate("/knowledge");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="size-4 text-[var(--text-secondary)]" />
              <span className="text-[13px]">前往知识库</span>
            </button>
            <button
              type="button"
              onClick={runBackup}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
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
