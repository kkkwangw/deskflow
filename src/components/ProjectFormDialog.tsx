import { useEffect, useState } from "react";
import { FolderPlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type CustomFieldDef,
  type ProjectRecord,
  type ProjectTypeRecord,
} from "@/lib/ipc";
import { safeJsonParse } from "@/lib/format";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Input, Select, Textarea } from "./ui/Input";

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
  const { projects, types, stages, templates, createProject, updateProject } = useProjectStore();

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [parentId, setParentId] = useState<string>("");
  const [typeId, setTypeId] = useState<string>("");
  const [stageId, setStageId] = useState<string>("");
  const [status, setStatus] = useState<string>("active");
  const [progress, setProgress] = useState<number>(0);
  const [summary, setSummary] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [rootPath, setRootPath] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setCode(editing.code);
      setParentId(editing.parentId ?? "");
      setTypeId(editing.typeId);
      setStageId(editing.stageId ?? "");
      setStatus(editing.status);
      setProgress(editing.progress);
      setSummary(editing.summary);
      setTagsText(safeJsonParse<string[]>(editing.tagsJson, []).join(", "));
      setStartDate(editing.startDate ?? "");
      setDueDate(editing.dueDate ?? "");
      setExtra(safeJsonParse<Record<string, string>>(editing.extraJson, {}));
      setRootPath("");
      setTemplateId("");
    } else {
      const defType = types[0]?.id ?? "type-general";
      const defStages = stages.filter((s) => s.typeId === defType);
      setName("");
      setCode("");
      setParentId(defaultParentId ?? "");
      setTypeId(defType);
      setStageId(defStages[0]?.id ?? "");
      setStatus("active");
      setProgress(0);
      setSummary("");
      setTagsText("");
      setStartDate("");
      setDueDate("");
      setExtra({});
      setRootPath("");
      setTemplateId("");
    }
  }, [open, editing, defaultParentId, types, stages]);

  const currentType = types.find((t) => t.id === typeId);
  const typeStages = stages.filter((s) => s.typeId === typeId);
  const fieldDefs = safeJsonParse<CustomFieldDef[]>(currentType?.fieldsSchemaJson, []);

  const handleTypeChange = (nextTypeId: string) => {
    setTypeId(nextTypeId);
    const nextStages = stages.filter((s) => s.typeId === nextTypeId);
    setStageId(nextStages[0]?.id ?? "");
  };

  const pickRootFolder = async () => {
    const dir = await ipc.pickDirectory("选择绑定到项目的本地文件夹");
    if (dir) setRootPath(dir);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const extraJson = JSON.stringify(extra);

      if (editing) {
        await updateProject({
          id: editing.id,
          parentId: parentId || null,
          typeId,
          stageId: stageId || null,
          name: name.trim(),
          code: code.trim(),
          summary: summary.trim(),
          status,
          progress,
          tagsJson,
          extraJson,
          startDate: startDate || null,
          dueDate: dueDate || null,
        });
        toast.success("项目已更新");
        onClose();
      } else {
        const created = await createProject({
          parentId: parentId || null,
          typeId,
          stageId: stageId || null,
          name: name.trim(),
          code: code.trim(),
          summary: summary.trim(),
          status,
          progress,
          tagsJson,
          extraJson,
          startDate: startDate || null,
          dueDate: dueDate || null,
          rootPath: rootPath.trim() || undefined,
          templateId: templateId || undefined,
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
      title={editing ? "编辑项目" : defaultParentId ? "新建子项目" : "新建项目"}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={saving} onClick={handleSubmit}>
            {saving ? "保存中…" : editing ? "保存修改" : "创建项目"}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              项目名称 *
            </label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：2026 个人工具台开发"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              项目编号
            </label>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="如 PRJ-001"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              项目类型
            </label>
            <Select
              className="w-full"
              value={typeId}
              onChange={(e) => handleTypeChange(e.target.value)}
            >
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              当前阶段
            </label>
            <Select
              className="w-full"
              value={stageId}
              onChange={(e) => setStageId(e.target.value)}
            >
              <option value="">无阶段</option>
              {typeStages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              所属父项目
            </label>
            <Select
              className="w-full"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
            >
              <option value="">顶层项目</option>
              {parentCandidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              状态
            </label>
            <Select
              className="w-full"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="active">进行中</option>
              <option value="paused">已搁置</option>
              <option value="done">已完成</option>
              <option value="archived">已归档</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              开始日期
            </label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              截止日期
            </label>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
            <span>进度</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={progress}
            onChange={(e) => setProgress(Number(e.target.value))}
            className="w-full accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            标签（逗号或空格分隔）
          </label>
          <Input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="例如：重点, 2026, 自用"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            项目简介
          </label>
          <Textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="记录项目背景、目标或备注…"
          />
        </div>

        {fieldDefs.length > 0 && (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
              自定义字段（{currentType?.name}）
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {fieldDefs.map((f) => (
                <div key={f.key}>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    {f.label}
                  </label>
                  {f.type === "select" && f.options ? (
                    <Select
                      className="w-full"
                      value={extra[f.key] ?? ""}
                      onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}
                    >
                      <option value="">未选择</option>
                      {f.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                      value={extra[f.key] ?? ""}
                      onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {!editing && (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
              可选：创建时绑定本地目录并生成结构
            </div>
            <div className="flex gap-2">
              <Input
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="本地项目文件夹路径（可稍后再绑定）"
              />
              <Button variant="outline" onClick={pickRootFolder}>
                <FolderPlus className="size-3.5" />
                浏览…
              </Button>
            </div>
            {rootPath.trim() && templates.length > 0 && (
              <div className="mt-2.5">
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  自动套用文件夹模板
                </label>
                <Select
                  className="w-full"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                >
                  <option value="">不套用模板（仅绑定目录）</option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} — {tpl.description}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}

export function TypeAndStageManagerDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    types,
    stages,
    saveProjectType,
    deleteProjectType,
    saveStage,
    deleteStage,
  } = useProjectStore();

  const [selectedTypeId, setSelectedTypeId] = useState<string>("");
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeColor, setNewTypeColor] = useState("#4f46e5");
  const [newStageName, setNewStageName] = useState("");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<"text" | "number" | "date">("text");

  useEffect(() => {
    if (open && types.length > 0 && !types.some((t) => t.id === selectedTypeId)) {
      setSelectedTypeId(types[0].id);
    }
  }, [open, types, selectedTypeId]);

  const activeType: ProjectTypeRecord | undefined =
    types.find((t) => t.id === selectedTypeId) ?? types[0];
  const activeStages = stages.filter((s) => s.typeId === activeType?.id);
  const activeFields = safeJsonParse<CustomFieldDef[]>(activeType?.fieldsSchemaJson, []);

  const handleAddType = async () => {
    if (!newTypeName.trim()) return;
    try {
      const created = await saveProjectType({
        name: newTypeName.trim(),
        color: newTypeColor,
      });
      setNewTypeName("");
      setSelectedTypeId(created.id);
      toast.success(`已添加项目类型「${created.name}」`);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleAddStage = async () => {
    if (!activeType || !newStageName.trim()) return;
    try {
      await saveStage({
        typeId: activeType.id,
        name: newStageName.trim(),
        sortOrder: activeStages.length + 1,
      });
      setNewStageName("");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleAddField = async () => {
    if (!activeType || !newFieldLabel.trim()) return;
    const key = `f_${Date.now().toString(36)}`;
    const next = [...activeFields, { key, label: newFieldLabel.trim(), type: newFieldType }];
    try {
      await saveProjectType({
        id: activeType.id,
        name: activeType.name,
        icon: activeType.icon,
        color: activeType.color,
        fieldsSchemaJson: JSON.stringify(next),
        sortOrder: activeType.sortOrder,
      });
      setNewFieldLabel("");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleRemoveField = async (key: string) => {
    if (!activeType) return;
    const next = activeFields.filter((f) => f.key !== key);
    await saveProjectType({
      id: activeType.id,
      name: activeType.name,
      icon: activeType.icon,
      color: activeType.color,
      fieldsSchemaJson: JSON.stringify(next),
      sortOrder: activeType.sortOrder,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="项目类型、阶段与自定义字段"
      description="按不同业务类型配置阶段流程与扩展字段，无数量限制。"
      maxWidth="max-w-2xl"
      footer={<Button onClick={onClose}>完成</Button>}
    >
      <div className="grid grid-cols-5 gap-4">
        {/* Left: Project types */}
        <div className="col-span-2 flex flex-col gap-2 border-r border-[var(--border-subtle)] pr-4">
          <div className="text-xs font-medium text-[var(--text-secondary)]">项目类型</div>
          <div className="flex flex-col gap-1">
            {types.map((t) => (
              <div
                key={t.id}
                onClick={() => setSelectedTypeId(t.id)}
                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs cursor-pointer ${
                  activeType?.id === t.id
                    ? "bg-[var(--bg-active)] font-medium"
                    : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <span
                    className="size-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: t.color }}
                  />
                  {t.name}
                </span>
                {types.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteProjectType(t.id).catch((err) => toast.error(String(err)));
                    }}
                    className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <input
              type="color"
              value={newTypeColor}
              onChange={(e) => setNewTypeColor(e.target.value)}
              className="h-8 w-8 shrink-0 rounded border border-[var(--border-subtle)] bg-transparent p-0.5 cursor-pointer"
            />
            <Input
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="新类型名称"
              onKeyDown={(e) => e.key === "Enter" && handleAddType()}
            />
            <Button size="icon" variant="primary" onClick={handleAddType}>
              <Plus className="size-4" />
            </Button>
          </div>
        </div>

        {/* Right: Stages & Fields */}
        <div className="col-span-3 flex flex-col gap-4">
          {activeType && (
            <>
              <div>
                <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                  「{activeType.name}」的阶段列表
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeStages.map((s) => (
                    <span
                      key={s.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
                    >
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.name}
                      <button
                        type="button"
                        onClick={() => deleteStage(s.id).catch((err) => toast.error(String(err)))}
                        className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <Input
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    placeholder="添加新阶段，如「归档复盘」"
                    onKeyDown={(e) => e.key === "Enter" && handleAddStage()}
                  />
                  <Button size="sm" onClick={handleAddStage}>
                    添加阶段
                  </Button>
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                  自定义字段
                </div>
                <div className="flex flex-col gap-1.5">
                  {activeFields.map((f) => (
                    <div
                      key={f.key}
                      className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs"
                    >
                      <span>
                        {f.label}{" "}
                        <span className="text-[11px] text-[var(--text-muted)]">({f.type})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveField(f.key)}
                        className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <Input
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    placeholder="新字段名，如「合同编号」"
                    onKeyDown={(e) => e.key === "Enter" && handleAddField()}
                  />
                  <Select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as "text" | "number" | "date")}
                  >
                    <option value="text">文本</option>
                    <option value="number">数字</option>
                    <option value="date">日期</option>
                  </Select>
                  <Button size="sm" onClick={handleAddField}>
                    添加字段
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
