import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookUp,
  Check,
  CheckSquare,
  Copy,
  Edit3,
  Eye,
  LayoutGrid,
  List,
  Pin,
  Plus,
  Search,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { toast } from "sonner";
import type { QuickNoteRecord } from "@/lib/ipc";
import { markdownToTipTapDoc } from "@/lib/fsHelpers";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useNoteStore } from "@/stores/useNoteStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Dialog";

function parseTags(tagsJson: string): string[] {
  try {
    const arr = JSON.parse(tagsJson);
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function NotesPage() {
  const navigate = useNavigate();
  const { notes, createNote, updateNote, softDeleteNote } = useNoteStore();
  const createTodo = useTodoStore((s) => s.createTodo);
  const projects = useProjectStore((s) => s.projects);
  const createDoc = useKnowledgeStore((s) => s.createDoc);

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");

  // Quick capture state
  const [capTitle, setCapTitle] = useState("");
  const [capContent, setCapContent] = useState("");
  const [capTags, setCapTags] = useState("");
  const [capProjectId, setCapProjectId] = useState("");
  const [capPinned, setCapPinned] = useState(false);

  // Inline card edit state
  const [inlineId, setInlineId] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState("");
  const [inlineContent, setInlineContent] = useState("");

  // Peek dialog state
  const [peeking, setPeeking] = useState<QuickNoteRecord | null>(null);

  // Full edit dialog state
  const [editing, setEditing] = useState<QuickNoteRecord | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editProjectId, setEditProjectId] = useState("");
  const [editPinned, setEditPinned] = useState(false);
  const [previewMd, setPreviewMd] = useState(false);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) {
      for (const t of parseTags(n.tagsJson)) s.add(t);
    }
    return Array.from(s).sort();
  }, [notes]);

  const projectMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) m.set(p.id, p.name);
    return m;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (projectFilter !== "all") {
        if (projectFilter === "none" && n.projectId) return false;
        if (projectFilter !== "none" && n.projectId !== projectFilter) return false;
      }
      if (tagFilter !== "all" && !parseTags(n.tagsJson).includes(tagFilter)) return false;
      if (
        q &&
        !n.title.toLowerCase().includes(q) &&
        !n.content.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [notes, projectFilter, tagFilter, query]);

  const handleCapture = async () => {
    if (!capContent.trim() && !capTitle.trim()) return;
    const tags = capTags
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await createNote({
        title: capTitle.trim() || undefined,
        content: capContent.trim() || capTitle.trim(),
        projectId: capProjectId || null,
        pinned: capPinned,
        tagsJson: JSON.stringify(tags),
      });
      setCapTitle("");
      setCapContent("");
      setCapTags("");
      setCapPinned(false);
      toast.success("速记已保存");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const startInlineEdit = (n: QuickNoteRecord) => {
    setInlineId(n.id);
    setInlineTitle(n.title);
    setInlineContent(n.content);
  };

  const saveInlineEdit = async () => {
    if (!inlineId) return;
    try {
      await updateNote({
        id: inlineId,
        title: inlineTitle.trim(),
        content: inlineContent,
      });
      setInlineId(null);
      toast.success("已更新速记");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const openEdit = (n: QuickNoteRecord) => {
    setPeeking(null);
    setEditing(n);
    setEditTitle(n.title);
    setEditContent(n.content);
    setEditTags(parseTags(n.tagsJson).join(" "));
    setEditProjectId(n.projectId ?? "");
    setEditPinned(n.pinned === 1);
    setPreviewMd(false);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const tags = editTags
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await updateNote({
        id: editing.id,
        title: editTitle.trim(),
        content: editContent,
        projectId: editProjectId || null,
        pinned: editPinned,
        tagsJson: JSON.stringify(tags),
      });
      setEditing(null);
      toast.success("速记已更新");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const convertToTodos = async (n: QuickNoteRecord) => {
    const uncheckedLines = n.content
      .split(/\r?\n/)
      .map((line) => /^\s*[-*]\s+\[\s\]\s+(.+)$/.exec(line)?.[1]?.trim())
      .filter((x): x is string => !!x);

    try {
      if (uncheckedLines.length > 0) {
        for (const item of uncheckedLines) {
          await createTodo({ title: item, projectId: n.projectId });
        }
        toast.success(`已从清单提取 ${uncheckedLines.length} 条待办`);
      } else {
        const title = n.title.trim() || n.content.split(/\r?\n/)[0]?.trim() || "来自速记的待办";
        await createTodo({
          title,
          note: n.content,
          projectId: n.projectId,
        });
        toast.success("已转为 1 条待办事项");
      }
    } catch (e) {
      toast.error(String(e));
    }
  };

  const convertToKnowledge = async (n: QuickNoteRecord) => {
    try {
      const doc = await createDoc({
        projectId: n.projectId,
        title: n.title.trim() || n.content.trim().slice(0, 24) || "未命名文档",
        icon: "📝",
        contentJson: JSON.stringify(markdownToTipTapDoc(n.content)),
        plainText: n.content,
      });
      setPeeking(null);
      toast.success("已按 Markdown 结构转为知识库文档");
      navigate(`/knowledge?doc=${doc.id}`);
    } catch (e) {
      toast.error(String(e));
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[17px] font-semibold">速记</h1>
            <p className="text-xs text-[var(--text-muted)]">
              单击速览、双击卡片直接编辑；支持清单提取待办与保留格式转知识库文档。
            </p>
          </div>
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={cn(
                "rounded-md p-1.5 cursor-pointer",
                viewMode === "grid" ? "bg-[var(--bg-muted)] text-[var(--text-primary)]" : "text-[var(--text-muted)]"
              )}
              title="卡片视图"
            >
              <LayoutGrid className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "rounded-md p-1.5 cursor-pointer",
                viewMode === "list" ? "bg-[var(--bg-muted)] text-[var(--text-primary)]" : "text-[var(--text-muted)]"
              )}
              title="列表视图"
            >
              <List className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[var(--bg-surface)] p-5">
        <div className="mx-auto flex max-w-5xl flex-col gap-5">
          {/* Quick capture composer */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center gap-2">
              <input
                value={capTitle}
                onChange={(e) => setCapTitle(e.target.value)}
                placeholder="标题（可选）"
                className="flex-1 bg-transparent text-[13.5px] font-medium placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCapPinned((v) => !v)}
                className={cn(
                  "flex size-7 items-center justify-center rounded-md cursor-pointer",
                  capPinned ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                )}
                title="置顶速记"
              >
                <Pin className="size-3.5" />
              </button>
            </div>
            <textarea
              rows={3}
              value={capContent}
              onChange={(e) => setCapContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleCapture();
                }
              }}
              placeholder="输入内容（支持 Markdown 及 - [ ] 清单，Ctrl+Enter 快速保存）…"
              className="mt-2 w-full resize-none bg-transparent text-[13px] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={capTags}
                  onChange={(e) => setCapTags(e.target.value)}
                  placeholder="标签（空格或逗号分隔）"
                  className="h-7 w-44 text-xs"
                />
                <select
                  value={capProjectId}
                  onChange={(e) => setCapProjectId(e.target.value)}
                  className="h-7 max-w-[160px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                >
                  <option value="">不关联项目</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button variant="primary" size="sm" onClick={handleCapture}>
                <Plus className="size-3.5" />
                记录速记
              </Button>
            </div>
          </div>

          {/* Search & filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索速记内容…"
                className="pl-8"
              />
            </div>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="h-8 max-w-[160px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
            >
              <option value="all">全部项目</option>
              <option value="none">未关联项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {allTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTagFilter("all")}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs cursor-pointer",
                    tagFilter === "all"
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                  )}
                >
                  全部标签
                </button>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagFilter(tag)}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs cursor-pointer",
                      tagFilter === tag
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                    )}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notes list / grid */}
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-[var(--text-muted)]">
              <StickyNote className="size-10 opacity-35" />
              <p className="text-sm">暂无速记，在上方输入内容即可快速记录</p>
            </div>
          ) : (
            <div
              className={
                viewMode === "grid"
                  ? "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
                  : "flex flex-col gap-2"
              }
            >
              {filtered.map((n) => {
                const tags = parseTags(n.tagsJson);
                const isInline = inlineId === n.id;

                if (isInline) {
                  return (
                    <div
                      key={n.id}
                      className="flex flex-col gap-2 rounded-xl border border-[var(--accent)] bg-[var(--bg-canvas)] p-3 shadow-sm"
                    >
                      <input
                        value={inlineTitle}
                        onChange={(e) => setInlineTitle(e.target.value)}
                        placeholder="标题（可选）"
                        className="bg-transparent text-[13.5px] font-semibold outline-none"
                      />
                      <textarea
                        autoFocus
                        rows={5}
                        value={inlineContent}
                        onChange={(e) => setInlineContent(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            saveInlineEdit();
                          } else if (e.key === "Escape") {
                            setInlineId(null);
                          }
                        }}
                        className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setInlineId(null)}>
                          <X className="size-3.5" />
                          取消
                        </Button>
                        <Button size="sm" variant="primary" onClick={saveInlineEdit}>
                          <Check className="size-3.5" />
                          保存
                        </Button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={n.id}
                    onClick={() => setPeeking(n)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startInlineEdit(n);
                    }}
                    className={cn(
                      "group flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 transition-colors hover:border-[var(--border-strong)] cursor-pointer",
                      n.pinned === 1 && "border-[var(--accent)]/40 bg-[var(--accent-soft)]/25"
                    )}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-1 text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {n.title || "无标题速记"}
                        </h3>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateNote({ id: n.id, pinned: n.pinned === 0 });
                          }}
                          className={cn(
                            "shrink-0 rounded p-1 cursor-pointer",
                            n.pinned === 1
                              ? "text-[var(--accent)]"
                              : "text-[var(--text-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--bg-hover)]"
                          )}
                          title={n.pinned === 1 ? "取消置顶" : "置顶"}
                        >
                          <Pin className="size-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 line-clamp-5 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                        {n.content}
                      </p>
                    </div>

                    <div className="flex flex-col gap-2">
                      {(tags.length > 0 || (n.projectId && projectMap.has(n.projectId))) && (
                        <div className="flex flex-wrap gap-1">
                          {n.projectId && projectMap.has(n.projectId) && (
                            <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                              {projectMap.get(n.projectId)}
                            </span>
                          )}
                          {tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}

                      <div
                        className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                          {formatRelativeTime(n.updatedAt)}
                        </span>
                        <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[11px]"
                            title="提取未完成清单项或整条转为待办"
                            onClick={() => convertToTodos(n)}
                          >
                            <CheckSquare className="size-3" />
                            转待办
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-1.5 text-[11px]"
                            title="转为知识库文档"
                            onClick={() => convertToKnowledge(n)}
                          >
                            <BookUp className="size-3" />
                            转知识库
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-6"
                            onClick={() => startInlineEdit(n)}
                            title="直接编辑"
                          >
                            <Edit3 className="size-3" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-6"
                            title="移入回收站"
                            onClick={() => {
                              softDeleteNote(n.id);
                              toast.success("已移入回收站");
                            }}
                          >
                            <Trash2 className="size-3 text-[var(--text-muted)] hover:text-red-500" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* NotePeek rendered preview dialog */}
      <Dialog
        open={!!peeking}
        onClose={() => setPeeking(null)}
        title={peeking?.title || "速记速览"}
        maxWidth="max-w-2xl"
        footer={
          peeking ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(peeking.content);
                  toast.success("已复制内容");
                }}
              >
                <Copy className="size-3.5" />
                复制
              </Button>
              <Button variant="outline" onClick={() => convertToTodos(peeking)}>
                <CheckSquare className="size-3.5" />
                转待办
              </Button>
              <Button variant="outline" onClick={() => convertToKnowledge(peeking)}>
                <BookUp className="size-3.5" />
                转知识库
              </Button>
              <Button variant="primary" onClick={() => openEdit(peeking)}>
                <Edit3 className="size-3.5" />
                编辑
              </Button>
            </>
          ) : undefined
        }
      >
        {peeking && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span>更新于 {formatRelativeTime(peeking.updatedAt)}</span>
              {peeking.projectId && projectMap.has(peeking.projectId) && (
                <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                  {projectMap.get(peeking.projectId)}
                </span>
              )}
              {parseTags(peeking.tagsJson).map((tag) => (
                <span key={tag} className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5">
                  #{tag}
                </span>
              ))}
            </div>
            <div
              className="df-prose max-h-[56vh] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(marked.parse(peeking.content) as string),
              }}
            />
          </div>
        )}
      </Dialog>

      {/* Edit dialog */}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title="编辑速记"
        maxWidth="max-w-2xl"
        footer={
          <>
            {editing && (
              <Button variant="outline" onClick={() => convertToKnowledge(editing)} className="mr-auto">
                <BookUp className="size-3.5" />
                转为知识库文档
              </Button>
            )}
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSaveEdit}>
              保存
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="标题"
              className="flex-1"
            />
            <Button
              size="sm"
              variant={previewMd ? "subtle" : "outline"}
              onClick={() => setPreviewMd((v) => !v)}
            >
              <Eye className="size-3.5" />
              {previewMd ? "返回编辑" : "Markdown 预览"}
            </Button>
          </div>
          {previewMd ? (
            <div
              className="df-prose min-h-[220px] max-h-[45vh] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(marked.parse(editContent) as string),
              }}
            />
          ) : (
            <textarea
              rows={10}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[12.5px] leading-relaxed outline-none focus:border-[var(--accent)]"
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Input
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              placeholder="标签（空格或逗号分隔）"
            />
            <select
              value={editProjectId}
              onChange={(e) => setEditProjectId(e.target.value)}
              className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
            >
              <option value="">不关联项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={editPinned}
              onChange={(e) => setEditPinned(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            置顶显示
          </label>
        </div>
      </Dialog>
    </div>
  );
}
