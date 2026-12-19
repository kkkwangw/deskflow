import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useNoteStore } from "@/stores/useNoteStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { Button } from "@/components/ui/Button";

type TrashTab = "projects" | "todos" | "notes" | "knowledge" | "library";

export function TrashPage() {
  const [tab, setTab] = useState<TrashTab>("projects");

  const { trashedProjects, restoreProject, hardDeleteProject } = useProjectStore();
  const { trashedTodos, restoreTodo, hardDeleteTodo } = useTodoStore();
  const { trashedNotes, restoreNote, hardDeleteNote } = useNoteStore();
  const { trashedDocs, restoreDoc, hardDeleteDoc } = useKnowledgeStore();
  const { trashedItems, restoreItem, hardDeleteItem } = useLibraryStore();

  const tabs: { id: TrashTab; label: string; count: number }[] = [
    { id: "projects", label: "项目", count: trashedProjects.length },
    { id: "todos", label: "待办", count: trashedTodos.length },
    { id: "notes", label: "速记", count: trashedNotes.length },
    { id: "knowledge", label: "知识库", count: trashedDocs.length },
    { id: "library", label: "资料库", count: trashedItems.length },
  ];

  const rows: {
    id: string;
    title: string;
    subtitle: string;
    deletedAt: string | null;
    onRestore: () => Promise<void>;
    onHardDelete: () => Promise<void>;
  }[] = (() => {
    switch (tab) {
      case "projects":
        return trashedProjects.map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: p.code || "项目记录（本地硬盘文件夹不受影响）",
          deletedAt: p.deletedAt,
          onRestore: async () => {
            await restoreProject(p.id);
            toast.success(`已恢复项目「${p.name}」`);
          },
          onHardDelete: async () => {
            if (!window.confirm(`确认彻底删除项目「${p.name}」的数据库记录吗？（本地文件夹不会被删除）`)) return;
            await hardDeleteProject(p.id);
            toast.success(`已彻底删除「${p.name}」`);
          },
        }));
      case "todos":
        return trashedTodos.map((t) => ({
          id: t.id,
          title: t.title,
          subtitle: t.note || "待办事项",
          deletedAt: t.deletedAt,
          onRestore: async () => {
            await restoreTodo(t.id);
            toast.success("已恢复待办");
          },
          onHardDelete: async () => {
            if (!window.confirm(`确认彻底删除待办「${t.title}」吗？`)) return;
            await hardDeleteTodo(t.id);
            toast.success("已彻底删除待办");
          },
        }));
      case "notes":
        return trashedNotes.map((n) => ({
          id: n.id,
          title: n.title || n.content.slice(0, 32) || "无标题速记",
          subtitle: n.content.slice(0, 60),
          deletedAt: n.deletedAt,
          onRestore: async () => {
            await restoreNote(n.id);
            toast.success("已恢复速记");
          },
          onHardDelete: async () => {
            if (!window.confirm("确认彻底删除这条速记吗？")) return;
            await hardDeleteNote(n.id);
            toast.success("已彻底删除速记");
          },
        }));
      case "knowledge":
        return trashedDocs.map((d) => ({
          id: d.id,
          title: `${d.icon || "📄"} ${d.title}`,
          subtitle: d.plainText.slice(0, 60) || "知识库文档",
          deletedAt: d.deletedAt,
          onRestore: async () => {
            await restoreDoc(d.id);
            toast.success(`已恢复文档「${d.title}」`);
          },
          onHardDelete: async () => {
            if (!window.confirm(`确认彻底删除文档「${d.title}」吗？`)) return;
            await hardDeleteDoc(d.id);
            toast.success("已彻底删除文档");
          },
        }));
      case "library":
        return trashedItems.map((it) => ({
          id: it.id,
          title: it.title,
          subtitle: [it.category, it.code].filter(Boolean).join(" · ") || "资料库条目",
          deletedAt: it.deletedAt,
          onRestore: async () => {
            await restoreItem(it.id);
            toast.success(`已恢复资料「${it.title}」`);
          },
          onHardDelete: async () => {
            if (!window.confirm(`确认彻底删除资料「${it.title}」的记录吗？（不会删除硬盘文件）`)) return;
            await hardDeleteItem(it.id);
            toast.success("已彻底删除资料");
          },
        }));
    }
  })();

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
        <h1 className="text-[17px] font-semibold">回收站</h1>
        <p className="text-xs text-[var(--text-muted)]">
          统一管理软删除的项目、待办、速记、知识库文档与资料库条目；本地磁盘上的原始文件均不受影响。
        </p>
        <div className="mt-3 flex items-center gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors cursor-pointer",
                tab === t.id
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              )}
            >
              <span>{t.label}</span>
              <span className="tabular-nums text-[11px] opacity-75">{t.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[var(--bg-surface)] p-5">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[var(--text-muted)]">
            <Trash2 className="size-10 opacity-40" />
            <p className="text-sm">当前分类回收站是空的</p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            {rows.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--text-primary)]">{r.title}</div>
                  <div className="truncate text-xs text-[var(--text-muted)]">
                    {r.subtitle} · 删除于 {formatRelativeTime(r.deletedAt)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" variant="outline" onClick={r.onRestore}>
                    <RotateCcw className="size-3.5" />
                    还原
                  </Button>
                  <Button size="sm" variant="danger" onClick={r.onHardDelete}>
                    彻底删除
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
