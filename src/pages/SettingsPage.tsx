import { useCallback, useEffect, useState } from "react";
import {
  DatabaseBackup,
  FolderCog,
  FolderTree,
  HardDrive,
  Monitor,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type BackupFileInfo,
  type DataLocationInfo,
  type FolderTemplateRecord,
} from "@/lib/ipc";
import { formatBytes, formatDateTime, safeJsonParse } from "@/lib/format";
import { useUiStore, type ThemeMode } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Textarea } from "@/components/ui/Input";

export function SettingsPage() {
  const { theme, setTheme, closeToTray, setCloseToTray, platformOs } = useUiStore();
  const { templates, saveTemplate, deleteTemplate, loadSnapshot } = useProjectStore();
  const { rules, setRules } = useFileStore();

  const [dataLoc, setDataLoc] = useState<DataLocationInfo | null>(null);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [autostart, setAutostart] = useState(false);

  const [prefixesText, setPrefixesText] = useState(rules.prefixes.join(", "));
  const [extsText, setExtsText] = useState(rules.exts.join(", "));

  const [tplDialogOpen, setTplDialogOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<FolderTemplateRecord | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplLines, setTplLines] = useState("");

  const refreshDataInfo = useCallback(async () => {
    try {
      const [loc, list, auto] = await Promise.all([
        ipc.dataLocation(),
        ipc.dataListBackups(),
        ipc.desktopGetAutostart().catch(() => false),
      ]);
      setDataLoc(loc);
      setBackups(list);
      setAutostart(auto);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshDataInfo();
  }, [refreshDataInfo]);

  useEffect(() => {
    setPrefixesText(rules.prefixes.join(", "));
    setExtsText(rules.exts.join(", "));
  }, [rules]);

  const handleBackupNow = async () => {
    try {
      const res = await ipc.dataBackup();
      toast.success(`已创建本地备份：${res.name}`);
      refreshDataInfo();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleExportBackup = async () => {
    const dest = await ipc.pickSaveFile("导出数据库备份", "deskflow-backup.db", [
      { name: "SQLite 数据库", extensions: ["db"] },
    ]);
    if (!dest) return;
    try {
      await ipc.dataBackup(dest);
      toast.success("已导出备份文件");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleRestoreBackup = async (backupPath: string, name: string) => {
    if (
      !window.confirm(
        `确认从备份「${name}」恢复数据吗？恢复前会自动为你当前数据库保留一份安全备份。`
      )
    ) {
      return;
    }
    try {
      await ipc.dataRestore(backupPath);
      await Promise.all([loadSnapshot(), refreshDataInfo()]);
      toast.success("数据库恢复成功");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleSwitchDir = async () => {
    const dir = await ipc.pickDirectory("选择新的数据存储目录");
    if (!dir) return;
    const copyExisting = window.confirm(
      "是否将当前已有项目与数据一并迁移复制到新目录？（点「确定」迁移复制，点「取消」切换为空库/读取目标目录已有库）"
    );
    try {
      await ipc.dataSwitchDir(dir, copyExisting);
      await Promise.all([loadSnapshot(), refreshDataInfo()]);
      toast.success("已切换数据目录");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleResetDefaultDir = async () => {
    if (!window.confirm("确认切回系统默认数据目录吗？（将把当前数据复制回默认目录）")) return;
    try {
      await ipc.dataResetDefault(true);
      await Promise.all([loadSnapshot(), refreshDataInfo()]);
      toast.success("已切回默认数据目录");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleSaveRules = async () => {
    const prefixes = prefixesText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exts = extsText
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^\./, ""))
      .filter(Boolean);
    await setRules({ prefixes, exts });
    toast.success("文件过滤规则已保存");
  };

  const openTplEditor = (tpl?: FolderTemplateRecord) => {
    if (tpl) {
      setEditingTpl(tpl);
      setTplName(tpl.name);
      setTplDesc(tpl.description);
      const arr = safeJsonParse<string[]>(tpl.treeJson, []);
      setTplLines(arr.join("\n"));
    } else {
      setEditingTpl(null);
      setTplName("");
      setTplDesc("");
      setTplLines("01_输入资料\n02_工作文件\n03_成果输出\n03_成果输出/终稿");
    }
    setTplDialogOpen(true);
  };

  const handleSaveTpl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim()) {
      toast.error("请输入模板名称");
      return;
    }
    const paths = tplLines
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\/+|\/+$/g, ""))
      .filter(Boolean);
    if (paths.length === 0) {
      toast.error("请至少填写一条文件夹路径");
      return;
    }
    try {
      await saveTemplate({
        id: editingTpl?.id,
        name: tplName.trim(),
        description: tplDesc.trim(),
        treeJson: JSON.stringify(paths),
      });
      setTplDialogOpen(false);
      toast.success("文件夹模板已保存");
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-surface)] p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <div>
          <h1 className="text-lg font-semibold">设置与数据管理</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Deskflow 完全离线运行，所有项目数据与配置均存储在你的本地磁盘中。
          </p>
        </div>

        {/* Appearance */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Monitor className="size-4 text-[var(--accent)]" />
            <span>外观与桌面行为</span>
          </div>

          <div className="flex flex-col gap-3 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-[var(--text-primary)]">主题模式</div>
                <div className="text-[var(--text-muted)]">选择浅色、柔和深色或跟随系统</div>
              </div>
              <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                {(
                  [
                    { id: "light", label: "浅色" },
                    { id: "dark", label: "深色" },
                    { id: "system", label: "跟随系统" },
                  ] as { id: ThemeMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`rounded-md px-3 py-1 cursor-pointer ${
                      theme === opt.id
                        ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 cursor-pointer">
              <div>
                <div className="font-medium text-[var(--text-primary)]">关闭主窗口时最小化到系统托盘</div>
                <div className="text-[var(--text-muted)]">
                  开启后点击关闭按钮不会退出软件，可通过托盘图标重新唤出
                </div>
              </div>
              <input
                type="checkbox"
                checked={closeToTray}
                onChange={(e) => setCloseToTray(e.target.checked)}
                className="size-4 accent-[var(--accent)] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 cursor-pointer">
              <div>
                <div className="font-medium text-[var(--text-primary)]">开机自动启动</div>
                <div className="text-[var(--text-muted)]">
                  登录系统后自动在后台启动 Deskflow
                </div>
              </div>
              <input
                type="checkbox"
                checked={autostart}
                onChange={async (e) => {
                  try {
                    const next = await ipc.desktopSetAutostart(e.target.checked);
                    setAutostart(next);
                  } catch (err) {
                    toast.error(String(err));
                  }
                }}
                className="size-4 accent-[var(--accent)] cursor-pointer"
              />
            </label>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
              <div>
                <div className="font-medium text-[var(--text-primary)]">全局唤出快捷键</div>
                <div className="text-[var(--text-muted)]">
                  任意界面快速显示/隐藏 Deskflow 并打开全局检索
                </div>
              </div>
              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px]">
                {platformOs === "macos" ? "Cmd + Shift + Space" : "Ctrl + Shift + Space"}
              </kbd>
            </div>
          </div>
        </section>

        {/* Data & Backup */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="size-4 text-[var(--accent)]" />
              <span>数据目录与备份恢复</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={handleExportBackup}>
                导出备份到…
              </Button>
              <Button size="sm" variant="primary" onClick={handleBackupNow}>
                <DatabaseBackup className="size-3.5" />
                立即备份
              </Button>
            </div>
          </div>

          {dataLoc && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">当前数据目录</span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  数据库大小 {formatBytes(dataLoc.dbSize)}
                </span>
              </div>
              <div className="mt-1 break-all font-mono text-[12px] text-[var(--text-primary)]">
                {dataLoc.dataDir}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={handleSwitchDir}>
                  <FolderCog className="size-3.5" />
                  迁移 / 切换数据目录…
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => ipc.fsReveal(dataLoc.dbPath).catch(() => {})}
                >
                  在文件管理器中查看
                </Button>
                {!dataLoc.isDefault && (
                  <Button size="sm" variant="ghost" onClick={handleResetDefaultDir}>
                    恢复默认目录
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="mt-3">
            <div className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
              本地历史备份 ({backups.length})
            </div>
            {backups.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)]">
                暂无备份文件，建议定期点击「立即备份」。
              </div>
            ) : (
              <div className="flex max-h-44 flex-col gap-1.5 overflow-y-auto">
                {backups.map((b) => (
                  <div
                    key={b.path}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium">{b.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {formatBytes(b.size)} · {formatDateTime(b.createdAt)}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRestoreBackup(b.path, b.name)}
                    >
                      <RotateCcw className="size-3.5" />
                      恢复
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Folder Templates */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <FolderTree className="size-4 text-[var(--accent)]" />
              <span>文件夹模板管理</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => openTplEditor()}>
              <Plus className="size-3.5" />
              新建模板
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {templates.map((tpl) => {
              const dirs = safeJsonParse<string[]>(tpl.treeJson, []);
              return (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">{tpl.name}</div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {tpl.description || `${dirs.length} 个预设目录`} · {dirs.join(", ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openTplEditor(tpl)}>
                      编辑
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={async () => {
                        await deleteTemplate(tpl.id);
                        toast.success("已删除模板");
                      }}
                    >
                      <Trash2 className="size-3.5 text-[var(--danger)]" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Hidden File Filter Rules */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs">
          <div className="mb-2 text-sm font-semibold">默认隐藏文件规则</div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[var(--text-muted)]">隐藏前缀（逗号分隔）</label>
              <Input
                value={prefixesText}
                onChange={(e) => setPrefixesText(e.target.value)}
                placeholder="., ~$"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--text-muted)]">隐藏后缀（逗号分隔）</label>
              <Input
                value={extsText}
                onChange={(e) => setExtsText(e.target.value)}
                placeholder="tmp, bak, ds_store"
              />
            </div>
          </div>
          <div className="mt-2.5 flex justify-end">
            <Button size="sm" variant="outline" onClick={handleSaveRules}>
              保存过滤规则
            </Button>
          </div>
        </section>

        <div className="flex justify-end pb-4">
          <Button size="sm" variant="danger" onClick={() => ipc.desktopQuit()}>
            完全退出 Deskflow
          </Button>
        </div>
      </div>

      <Dialog
        open={tplDialogOpen}
        onClose={() => setTplDialogOpen(false)}
        title={editingTpl ? "编辑文件夹模板" : "新建文件夹模板"}
        description="每行填写一个相对路径，支持使用斜杠 `/` 创建多级子文件夹。"
        footer={
          <>
            <Button onClick={() => setTplDialogOpen(false)}>取消</Button>
            <Button variant="primary" onClick={handleSaveTpl}>
              保存模板
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveTpl} className="flex flex-col gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium">模板名称 *</label>
            <Input value={tplName} onChange={(e) => setTplName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">说明</label>
            <Input value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">目录列表（每行一个）</label>
            <Textarea
              rows={6}
              className="font-mono text-xs"
              value={tplLines}
              onChange={(e) => setTplLines(e.target.value)}
            />
          </div>
        </form>
      </Dialog>
    </div>
  );
}
