import { useEffect, useState } from "react";
import { Calendar, FolderPlus, Tag } from "lucide-react";
import { toast } from "sonner";
import { ipc, type ProjectRecord } from "@/lib/ipc";
import { safeJsonParse } from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Input } from "./ui/Input";

interface ProjectFormDialogProps {
  open: boolean;
  onClose: () => void;
  editing?: ProjectRecord | null;
  defaultParentId?: string | null;
  onCreated?: (project: ProjectRecord) => void;
}

export function ProjectFormDialog({
  open,
  onClose,
  editing,
  defaultParentId = null,
  onCreated,
}: ProjectFormDialogProps) {
  const { projects, templates, createProject, updateProject } = useProjectStore();

  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [parentId, setParentId] = useState("");
  const [status, setStatus] = useState("active");
  const [progress, setProgress] = useState(0);
  const [dueDate, setDueDate] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [rootPath, setRootPath] = useState("");
  const [applyStandardTpl, setApplyStandardTpl] = useState(false);
  const [saving, setSaving] = useState(false);

  const standardTemplate =
    templates.find((t) => t.id === "tpl-general") ?? templates[0] ?? null;

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setSummary(editing.summary);
      setParentId(editing.parentId ?? "");
      setStatus(editing.status);
      setProgress(editing.progress);
      setDueDate(editing.dueDate ?? "");
      setTagsText(safeJsonParse<string[]>(editing.tagsJson, []).join(", "));
      setRootPath("");
      setApplyStandardTpl(false);
    } else {
      setName("");
      setSummary("");
      setParentId(defaultParentId ?? "");
      setStatus("active");
      setProgress(0);
      setDueDate("");
      setTagsText("");
      setRootPath("");
      setApplyStandardTpl(false);
    }
  }, [open, editing, defaultParentId]);

  const pickRootFolder = async () => {
    const dir = await ipc.pickDirectory("选择关联的项目本地文件夹");
    if (dir) setRootPath(dir);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      toast.error("请输入项目名称");
      return;
    }
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const tagsJson = JSON.stringify(Array.from(new Set(tags)));

      if (editing) {
        await updateProject({
          id: editing.id,
          parentId: parentId || null,
          name: name.trim(),
          summary: summary.trim(),
          status,
          progress,
          tagsJson,
          dueDate: dueDate || null,
        });
        toast.success("项目已更新");
        onClose();
      } else {
        const created = await createProject({
          parentId: parentId || null,
          typeId: "type-general",
          stageId: null,
          name: name.trim(),
          summary: summary.trim(),
          status,
          progress,
          tagsJson,
          dueDate: dueDate || null,
          rootPath: rootPath.trim() || undefined,
          templateId:
            rootPath.trim() && applyStandardTpl && standardTemplate
              ? standardTemplate.id
              : undefined,
        });
        toast.success(`已创建项目「${created.name}」`);
        onClose();
        onCreated?.(created);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  const parentCandidates = projects.filter((p) => !editing || p.id !== editing.id);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      hideHeader
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full items-center justify-between">
          <span className="text-[11px] text-[var(--text-muted)]">
            {editing ? "修改会立即保存到本地" : "按 Ctrl / ⌘ + Enter 快速创建"}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" disabled={saving} onClick={() => handleSubmit()}>
              {saving ? "保存中…" : editing ? "保存修改" : "创建项目"}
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
        className="flex flex-col gap-3"
      >
        {/* Minimal breadcrumb */}
        <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
          <span className="rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 font-medium text-[var(--text-secondary)]">
            Deskflow
          </span>
          <span>›</span>
          <span>{editing ? "编辑项目" : defaultParentId ? "新建子项目" : "新建项目"}</span>
        </div>

        {/* Clean borderless title & notes */}
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="项目名称"
          className="w-full bg-transparent text-[20px] font-semibold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/60 focus:outline-none"
        />

        <textarea
          rows={2}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="添加备注或项目简介…"
          className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-[var(--text-secondary)] placeholder:text-[var(--text-muted)]/60 focus:outline-none"
        />

        {/* Compact inline pill controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            title="项目状态"
            className="h-7 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 px-2.5 text-xs text-[var(--text-primary)] outline-none cursor-pointer"
          >
            <option value="active">进行中</option>
            <option value="paused">已搁置</option>
            <option value="done">已完成</option>
            <option value="archived">已归档</option>
          </select>

          <label className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 px-2.5 text-xs text-[var(--text-secondary)]">
            <Calendar className="size-3" />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="bg-transparent text-xs outline-none cursor-pointer"
            />
          </label>

          {parentCandidates.length > 0 && (
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              title="所属父项目"
              className="h-7 max-w-[160px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 px-2.5 text-xs text-[var(--text-secondary)] outline-none cursor-pointer"
            >
              <option value="">顶层项目</option>
              {parentCandidates.map((p) => (
                <option key={p.id} value={p.id}>
                  归属：{p.name}
                </option>
              ))}
            </select>
          )}

          <label className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 px-2.5 text-xs text-[var(--text-secondary)]">
            <Tag className="size-3" />
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="标签（空格分隔）"
              className="w-28 bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
            />
          </label>
        </div>

        {/* Progress slider (only when editing) */}
        {editing && (
          <div className="mt-1 flex items-center gap-3 rounded-xl bg-[var(--bg-muted)]/55 px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)]">进度</span>
            <input
              type="range"
              min={0}
              max={100}
              value={progress}
              onChange={(e) => setProgress(Number(e.target.value))}
              className="flex-1 accent-[var(--accent)] cursor-pointer"
            />
            <span className="w-9 text-right tabular-nums font-medium">{progress}%</span>
          </div>
        )}

        {/* Local folder bind (only on create) */}
        {!editing && (
          <div className="mt-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/40 p-3">
            <div className="flex items-center gap-2">
              <Input
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="可选：绑定本地项目文件夹路径"
                className="flex-1 rounded-xl bg-white/70 dark:bg-white/5"
              />
              <Button size="sm" variant="outline" onClick={pickRootFolder}>
                <FolderPlus className="size-3.5" />
                选择目录
              </Button>
            </div>
            {rootPath.trim() && standardTemplate && (
              <label className="mt-2 inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyStandardTpl}
                  onChange={(e) => setApplyStandardTpl(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                自动套用标准项目目录结构（默认不创建）
              </label>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
