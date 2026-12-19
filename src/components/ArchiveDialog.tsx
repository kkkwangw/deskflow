import { useEffect, useRef, useState } from "react";
import { Archive, Folder, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ArchiveRecord } from "@/lib/ipc";
import { safeJsonParse } from "@/lib/format";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Input, Textarea } from "./ui/Input";

export interface ArchiveTarget {
  projectId: string;
  projectName: string;
  sourcePath: string;
  sourceName: string;
  isDir: boolean;
}

export function ArchiveDialog({
  open,
  onClose,
  target,
  editing,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  target?: ArchiveTarget | null;
  editing?: ArchiveRecord | null;
  onSuccess?: (rec: ArchiveRecord) => void;
}) {
  const { createArchive, updateArchive } = useArchiveStore();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setNote(editing.note);
      setTagsText(safeJsonParse<string[]>(editing.tagsJson, []).join(", "));
    } else if (target) {
      setTitle(target.sourceName);
      setNote("");
      setTagsText("");
    }
  }, [open, target, editing]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busyRef.current) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error("请输入归档名称");
      return;
    }
    const tags = Array.from(
      new Set(
        tagsText
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    busyRef.current = true;
    setBusy(true);
    try {
      if (editing) {
        const rec = await updateArchive({
          id: editing.id,
          title: cleanTitle,
          note: note.trim(),
          tagsJson: JSON.stringify(tags),
        });
        toast.success("归档信息已更新");
        onSuccess?.(rec);
        onClose();
      } else if (target) {
        const rec = await createArchive({
          projectId: target.projectId,
          projectName: target.projectName,
          sourcePath: target.sourcePath,
          title: cleanTitle,
          note: note.trim(),
          tagsJson: JSON.stringify(tags),
        });
        toast.success(`已为「${target.sourceName}」建立归档索引`);
        onSuccess?.(rec);
        onClose();
      }
    } catch (err) {
      toast.error(`归档失败：${String(err)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const displayProject = editing?.projectName || target?.projectName || "";
  const displayPath = editing?.sourcePath || target?.sourcePath || "";

  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={editing ? "编辑归档信息" : target?.isDir ? "归档目录" : "归档文件"}
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full items-center justify-between">
          <span className="text-[11px] text-[var(--text-muted)]">
            按 Ctrl / ⌘ + Enter 确认
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => handleSubmit()}>
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Archive className="size-3.5" />
              )}
              {busy ? "保存归档中…" : editing ? "保存修改" : "确认归档"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            handleSubmit();
          }
        }}
        className="flex flex-col gap-3.5"
      >
        {!editing && (
          <div className="rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/60 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            将为此{target?.isDir ? "目录" : "文件"}建立归档索引并保存说明，原项目目录和本地文件保持不变，不复制也不隐藏。
          </div>
        )}

        <div className="flex flex-col gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 px-3 py-2 text-xs">
          {displayProject && (
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <Folder className="size-3.5 shrink-0 text-amber-500" />
              <span>所属项目：{displayProject}</span>
            </div>
          )}
          {displayPath && (
            <div className="truncate font-mono text-[11px] text-[var(--text-muted)]" title={displayPath}>
              来源：{displayPath}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            归档名称
          </label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：v2.0 最终定稿版"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            归档信息 / 说明
          </label>
          <Textarea
            autoFocus
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="记录本次归档的版本说明、定稿原因、客户确认或关键备注…"
            className="rounded-xl bg-white/70 dark:bg-white/5"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            标签（可选，空格或逗号分隔）
          </label>
          <Input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="例如：定稿 2026Q4 交付"
          />
        </div>
      </form>
    </Dialog>
  );
}
