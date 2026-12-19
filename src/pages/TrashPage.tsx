import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatRelativeTime } from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { Button } from "@/components/ui/Button";
import { LiquidTabs } from "@/components/ui/LiquidGlass";

type TrashTab = "projects" | "todos" | "archives";

export function TrashPage() {
  const [tab, setTab] = useState<TrashTab>("projects");

  const { projects, trashedProjects, restoreProject, hardDeleteProject } = useProjectStore();
  const { trashedTodos, restoreTodo, hardDeleteTodo } = useTodoStore();
  const { trashedArchives, restoreArchive, hardDeleteArchive } = useArchiveStore();

  const tabs: { id: TrashTab; label: string; count: number }[] = [
    { id: "projects", label: "项目", count: trashedProjects.length },
    { id: "todos", label: "待办", count: trashedTodos.length },
    { id: "archives", label: "归档", count: trashedArchives.length },
  ];

  const projectNameOf = (pid: string | null) => {
    if (!pid) return null;
    const active = projects.find((p) => p.id === pid);
    if (active) return active.name;
    const trashed = trashedProjects.find((p) => p.id === pid);
    return trashed ? `${trashed.name}（已删除）` : null;
  };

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
      case "archives":
        return trashedArchives.map((a) => ({
          id: a.id,
          title: a.title,
          subtitle:
            [projectNameOf(a.projectId) || a.projectName, a.note.slice(0, 40)]
              .filter(Boolean)
              .join(" · ") || "归档索引",
          deletedAt: a.deletedAt,
          onRestore: async () => {
            await restoreArchive(a.id);
            toast.success(`已恢复归档「${a.title}」`);
          },
          onHardDelete: async () => {
            if (
              !window.confirm(
                `确认彻底删除归档索引「${a.title}」吗？（仅清除索引记录，不会删除本地任何文件）`
              )
            ) {
              return;
            }
            await hardDeleteArchive(a.id);
            toast.success("已彻底删除归档索引");
          },
        }));
    }
  })();

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight">回收站</h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            统一管理软删除的项目、待办与归档索引；本地硬盘文件均不受影响。
          </p>
        </div>
        <LiquidTabs<TrashTab>
          value={tab}
          onChange={setTab}
          items={tabs.map((t) => ({
            value: t.id,
            label: (
              <span className="inline-flex items-center gap-1.5">
                <span>{t.label}</span>
                <span className="tabular-nums text-[10.5px] opacity-65">{t.count}</span>
              </span>
            ),
          }))}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[var(--text-muted)]">
            <Trash2 className="size-10 opacity-35" />
            <p className="text-sm">当前分类回收站是空的</p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
            {rows.map((r) => (
              <div
                key={r.id}
                className="lg-card flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[var(--text-primary)]">{r.title}</div>
                  <div className="truncate text-xs text-[var(--text-muted)]">
                    {r.subtitle} · 删除于 {formatRelativeTime(r.deletedAt)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await r.onRestore();
                      } catch (e) {
                        toast.error(`还原失败：${String(e)}`);
                      }
                    }}
                  >
                    <RotateCcw className="size-3.5" />
                    还原
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      try {
                        await r.onHardDelete();
                      } catch (e) {
                        toast.error(`删除失败：${String(e)}`);
                      }
                    }}
                  >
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
