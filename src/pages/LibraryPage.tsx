import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  Edit3,
  ExternalLink,
  Eye,
  FolderSearch,
  Library,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type BacklinkDoc, type LibraryItemRecord } from "@/lib/ipc";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useUiStore } from "@/stores/useUiStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Dialog";
import { FileTypeIcon } from "@/components/FileTypeIcon";

const DEFAULT_CATEGORIES = ["规范标准", "通用模板", "参考资料", "合同范本", "技术手册"];

const STATUS_META: Record<string, { label: string; cls: string }> = {
  current: { label: "现行", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400" },
  replaced: { label: "已替代", cls: "bg-amber-500/12 text-amber-700 dark:text-amber-400" },
  archived: { label: "已归档", cls: "bg-slate-500/12 text-slate-600 dark:text-slate-300" },
};

function extOf(p: string) {
  const name = p.split(/[\\/]/).pop() || p;
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function fileNameOf(p: string) {
  return p.split(/[\\/]/).pop() || p;
}

export function LibraryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { items, createItem, updateItem, softDeleteItem } = useLibraryStore();
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);

  const [category, setCategory] = useState("全部");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("item"));
  const [backlinks, setBacklinks] = useState<BacklinkDoc[]>([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formCategory, setFormCategory] = useState("规范标准");
  const [formFilePath, setFormFilePath] = useState("");
  const [formCopyInto, setFormCopyInto] = useState(false);
  const [formStatus, setFormStatus] = useState("current");
  const [formReplacedBy, setFormReplacedBy] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formNote, setFormNote] = useState("");

  useEffect(() => {
    const id = searchParams.get("item");
    if (id) setSelectedId(id);
  }, [searchParams]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const it of items) {
      if (it.category?.trim()) set.add(it.category.trim());
    }
    return ["全部", ...Array.from(set)];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (category !== "全部" && it.category !== category) return false;
      if (statusFilter !== "all" && it.status !== statusFilter) return false;
      if (
        q &&
        !it.title.toLowerCase().includes(q) &&
        !it.code.toLowerCase().includes(q) &&
        !it.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, category, statusFilter, query]);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) ?? null,
    [items, selectedId]
  );

  useEffect(() => {
    if (!selected) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    ipc
      .libraryBacklinks(selected.id)
      .then((res) => !cancelled && setBacklinks(res))
      .catch(() => !cancelled && setBacklinks([]));
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const openCreate = () => {
    setEditingId(null);
    setFormTitle("");
    setFormCode("");
    setFormCategory(category !== "全部" ? category : "规范标准");
    setFormFilePath("");
    setFormCopyInto(false);
    setFormStatus("current");
    setFormReplacedBy("");
    setFormTags("");
    setFormNote("");
    setModalOpen(true);
  };

  const openEdit = (it: LibraryItemRecord) => {
    setEditingId(it.id);
    setFormTitle(it.title);
    setFormCode(it.code);
    setFormCategory(it.category);
    setFormFilePath(it.filePath);
    setFormCopyInto(false);
    setFormStatus(it.status);
    setFormReplacedBy(it.replacedBy ?? "");
    try {
      const arr = JSON.parse(it.tagsJson);
      setFormTags(Array.isArray(arr) ? arr.join(" ") : "");
    } catch {
      setFormTags("");
    }
    setFormNote(it.note);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!formTitle.trim()) {
      toast.error("请输入资料标题");
      return;
    }
    const tags = formTags
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editingId) {
        await updateItem({
          id: editingId,
          title: formTitle.trim(),
          code: formCode.trim(),
          category: formCategory.trim() || "参考资料",
          filePath: formFilePath.trim(),
          status: formStatus,
          replacedBy: formStatus === "replaced" ? formReplacedBy || null : null,
          tagsJson: JSON.stringify(tags),
          note: formNote,
        });
        toast.success("资料已更新");
      } else {
        const created = await createItem({
          title: formTitle.trim(),
          code: formCode.trim(),
          category: formCategory.trim() || "参考资料",
          filePath: formFilePath.trim(),
          copyIntoLibrary: formCopyInto,
          status: formStatus,
          replacedBy: formStatus === "replaced" ? formReplacedBy || undefined : undefined,
          tagsJson: JSON.stringify(tags),
          note: formNote,
        });
        setSelectedId(created.id);
        toast.success("已加入资料库");
      }
      setModalOpen(false);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const previewItemFile = (it: LibraryItemRecord) => {
    if (!it.filePath) return;
    setPreviewTarget({
      name: fileNameOf(it.filePath),
      path: it.filePath,
      isDir: false,
      size: 0,
      modified: null,
      ext: extOf(it.filePath),
    });
  };

  const replacedTarget = selected?.replacedBy
    ? items.find((i) => i.id === selected.replacedBy) ?? null
    : null;

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-surface)]">
      {/* Left category sidebar */}
      <div className="flex w-44 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
        <div className="mb-2 px-2 text-xs font-semibold text-[var(--text-secondary)]">
          资料分类
        </div>
        <div className="flex flex-col gap-0.5">
          {categories.map((cat) => {
            const count =
              cat === "全部" ? items.length : items.filter((i) => i.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={cn(
                  "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs cursor-pointer transition-colors",
                  category === cat
                    ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                )}
              >
                <span className="truncate">{cat}</span>
                <span className="tabular-nums text-[10.5px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Center list */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-[17px] font-semibold">资料库</h1>
              <p className="text-xs text-[var(--text-muted)]">
                集中管理跨项目规范、模板与参考资料，追踪替代关系与知识库反向引用。
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="size-3.5" />
              添加资料
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {[
                { id: "all", label: "全部" },
                { id: "current", label: "现行" },
                { id: "replaced", label: "已替代" },
                { id: "archived", label: "已归档" },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs cursor-pointer",
                    statusFilter === s.id
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标题、编号或备注…"
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {filtered.length === 0 ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
              <Library className="size-10 opacity-35" />
              <p className="text-xs">暂无符合条件的资料</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {filtered.map((it) => {
                const st = STATUS_META[it.status] ?? STATUS_META.current;
                const rep = it.replacedBy ? items.find((x) => x.id === it.replacedBy) : null;
                return (
                  <div
                    key={it.id}
                    onClick={() => setSelectedId(it.id)}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer",
                      selectedId === it.id
                        ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/30"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <FileTypeIcon ext={extOf(it.filePath)} className="size-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-medium">{it.title}</span>
                          {it.code && (
                            <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]">
                              {it.code}
                            </span>
                          )}
                          <span className={cn("rounded px-1.5 py-0.5 text-[10.5px] font-medium", st.cls)}>
                            {st.label}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span>{it.category}</span>
                          {rep && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedId(rep.id);
                              }}
                              className="inline-flex items-center gap-0.5 text-amber-600 hover:underline dark:text-amber-400 cursor-pointer"
                            >
                              已由「{rep.title}」替代 <ArrowRight className="size-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatRelativeTime(it.updatedAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right detail panel */}
      {selected && (
        <div className="flex w-76 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 overflow-y-auto">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-[14.5px] font-semibold leading-snug">{selected.title}</h2>
            <div className="flex shrink-0 items-center gap-1">
              <Button size="icon" variant="ghost" onClick={() => openEdit(selected)} title="编辑">
                <Edit3 className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="移入回收站"
                onClick={() => {
                  softDeleteItem(selected.id);
                  setSelectedId(null);
                  toast.success("已移入回收站");
                }}
              >
                <Trash2 className="size-3.5 text-[var(--text-muted)] hover:text-red-500" />
              </Button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {selected.code && (
              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px]">
                {selected.code}
              </span>
            )}
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[11px] font-medium",
                (STATUS_META[selected.status] ?? STATUS_META.current).cls
              )}
            >
              {(STATUS_META[selected.status] ?? STATUS_META.current).label}
            </span>
            <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
              {selected.category}
            </span>
          </div>

          {replacedTarget && (
            <button
              type="button"
              onClick={() => setSelectedId(replacedTarget.id)}
              className="mt-3 flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-700 dark:text-amber-300 cursor-pointer hover:bg-amber-500/15"
            >
              <span className="truncate">替代版本：{replacedTarget.title}</span>
              <ArrowRight className="size-3.5 shrink-0" />
            </button>
          )}

          {selected.filePath && (
            <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <div className="flex items-center gap-2">
                <FileTypeIcon ext={extOf(selected.filePath)} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium" title={selected.filePath}>
                  {fileNameOf(selected.filePath)}
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                <Button size="sm" variant="primary" className="flex-1" onClick={() => previewItemFile(selected)}>
                  <Eye className="size-3.5" />
                  预览
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  title="系统默认打开"
                  onClick={() => ipc.fsOpen(selected.filePath).catch((e) => toast.error(String(e)))}
                >
                  <ExternalLink className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  title="定位文件"
                  onClick={() => ipc.fsReveal(selected.filePath).catch((e) => toast.error(String(e)))}
                >
                  <FolderSearch className="size-3.5" />
                </Button>
              </div>
            </div>
          )}

          {selected.note && (
            <div className="mt-4">
              <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">备注说明</div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                {selected.note}
              </p>
            </div>
          )}

          {/* Backlinks */}
          <div className="mt-5 border-t border-[var(--border-subtle)] pt-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <BookOpen className="size-3.5" />
              <span>反向链接 ({backlinks.length})</span>
            </div>
            {backlinks.length === 0 ? (
              <p className="text-[11.5px] text-[var(--text-muted)]">
                暂无知识库文档引用此资料。在知识库中输入 / 可插入引用卡片。
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {backlinks.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => navigate(`/knowledge?doc=${doc.id}`)}
                    className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs hover:border-[var(--accent)]/50 cursor-pointer"
                  >
                    <span>{doc.icon || "📄"}</span>
                    <span className="truncate font-medium">{doc.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add/Edit modal */}
      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? "编辑资料" : "添加资料"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleSave}>
              保存
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">标题</label>
            <Input value={formTitle} onChange={(e) => setFormTitle(e.target.value)} placeholder="如：GB/T 设计规范 2025 版" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">编号 / 版本</label>
              <Input value={formCode} onChange={(e) => setFormCode(e.target.value)} placeholder="如：v2.1" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">分类</label>
              <input
                list="df-library-cats"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs outline-none focus:border-[var(--accent)]"
              />
              <datalist id="df-library-cats">
                {categories.filter((c) => c !== "全部").map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">关联本地文件</label>
            <div className="flex gap-2">
              <Input value={formFilePath} onChange={(e) => setFormFilePath(e.target.value)} placeholder="选择或粘贴本地文件路径" className="flex-1" />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const p = await ipc.pickFile("选择资料文件");
                  if (p) setFormFilePath(p);
                }}
              >
                浏览
              </Button>
            </div>
            {!editingId && formFilePath && (
              <label className="mt-1.5 inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formCopyInto}
                  onChange={(e) => setFormCopyInto(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                复制一份到 Deskflow 资料库目录（避免原文件被移动）
              </label>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">状态</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
              >
                <option value="current">现行</option>
                <option value="replaced">已替代</option>
                <option value="archived">已归档</option>
              </select>
            </div>
            {formStatus === "replaced" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">被哪份替代</label>
                <select
                  value={formReplacedBy}
                  onChange={(e) => setFormReplacedBy(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
                >
                  <option value="">不指定</option>
                  {items
                    .filter((i) => i.id !== editingId)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.title}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">标签</label>
            <Input value={formTags} onChange={(e) => setFormTags(e.target.value)} placeholder="空格或逗号分隔" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">备注</label>
            <textarea
              rows={3}
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
}
