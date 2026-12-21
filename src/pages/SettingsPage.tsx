import { useCallback, useEffect, useState } from "react";
import {
  DatabaseBackup,
  FolderCog,
  FolderTree,
  HardDrive,
  Monitor,
  RotateCcw,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type BackupFileInfo,
  type DataLocationInfo,
} from "@/lib/ipc";
import { formatBytes, formatDateTime, safeJsonParse } from "@/lib/format";
import { DEFAULT_UI_SCALE, useUiStore, type CanvasMouseMode, type ThemeMode } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { LiquidTabs } from "@/components/ui/LiquidGlass";

const DEFAULT_STD_DIRS = [
  "01_参考资料",
  "02_过程文件",
  "03_沟通记录",
  "04_交付成果",
  "04_交付成果/正式版",
];

export function SettingsPage() {
  const {
    theme,
    setTheme,
    uiScale,
    setUiScale,
    closeToTray,
    setCloseToTray,
    canvasMouseMode,
    setCanvasMouseMode,
    refreshDesktopSettings,
    platformOs,
  } = useUiStore();
  const { templates, saveTemplate, loadSnapshot } = useProjectStore();
  const { rules, setRules, loadRules } = useFileStore();
  const loadTodos = useTodoStore((s) => s.loadTodos);
  const loadArchives = useArchiveStore((s) => s.loadArchives);

  const stdTpl = templates.find((t) => t.id === "tpl-general") ?? templates[0] ?? null;

  const [dataLoc, setDataLoc] = useState<DataLocationInfo | null>(null);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [autostart, setAutostart] = useState(false);

  const [prefixesText, setPrefixesText] = useState(rules.prefixes.join(", "));
  const [extsText, setExtsText] = useState(rules.exts.join(", "));
  const [tplLines, setTplLines] = useState(DEFAULT_STD_DIRS.join("\n"));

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

  const reloadAllStores = useCallback(
    () =>
      Promise.all([
        loadSnapshot(),
        loadTodos(),
        loadArchives(),
        loadRules(),
        refreshDesktopSettings(),
        refreshDataInfo(),
      ]),
    [loadSnapshot, loadTodos, loadArchives, loadRules, refreshDesktopSettings, refreshDataInfo]
  );

  useEffect(() => {
    refreshDataInfo();
  }, [refreshDataInfo]);

  useEffect(() => {
    setPrefixesText(rules.prefixes.join(", "));
    setExtsText(rules.exts.join(", "));
  }, [rules]);

  useEffect(() => {
    if (stdTpl) {
      const arr = safeJsonParse<string[]>(stdTpl.treeJson, DEFAULT_STD_DIRS);
      setTplLines(arr.join("\n"));
    }
  }, [stdTpl]);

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
      await reloadAllStores();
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
      await reloadAllStores();
      toast.success("已切换数据目录");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleResetDefaultDir = async () => {
    if (!window.confirm("确认切回系统默认数据目录吗？（将把当前数据复制回默认目录）")) return;
    try {
      await ipc.dataResetDefault(true);
      await reloadAllStores();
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
    try {
      await setRules({ prefixes, exts });
      toast.success("文件过滤规则已保存");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleSaveStdTemplate = async () => {
    const paths = tplLines
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\/+|\/+$/g, ""))
      .filter(Boolean);
    if (paths.length === 0) {
      toast.error("请至少填写一条目录路径");
      return;
    }
    try {
      await saveTemplate({
        id: stdTpl?.id ?? "tpl-general",
        name: "标准项目目录",
        description: "项目内一键套用的标准目录结构",
        treeJson: JSON.stringify(paths),
      });
      toast.success("标准目录模板已保存");
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight">设置</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-muted)]">
            Deskflow 完全离线运行，所有项目数据与配置均仅存储在你的本地磁盘中。
          </p>
        </div>

        {/* Appearance */}
        <section className="lg-card p-5">
          <div className="mb-3.5 flex items-center gap-2 text-[15px] font-semibold">
            <Monitor className="size-4.5 text-[var(--accent)]" />
            <span>外观与桌面行为</span>
          </div>

          <div className="flex flex-col gap-4 text-[13.5px]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="font-medium text-[var(--text-primary)]">主题模式</div>
                <div className="text-[12.5px] text-[var(--text-muted)]">选择浅色、深色或跟随系统</div>
              </div>
              <LiquidTabs<ThemeMode>
                value={theme}
                onChange={setTheme}
                items={[
                  { value: "light", label: "浅色" },
                  { value: "dark", label: "深色" },
                  { value: "system", label: "跟随系统" },
                ]}
              />
            </div>

            <div className="flex flex-col gap-2.5 border-t border-[var(--border-subtle)] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[var(--text-primary)]">界面字号 / 缩放</div>
                  <div className="text-[12.5px] text-[var(--text-muted)]">
                    支持 90%–150% 自由调节，快捷键{" "}
                    <kbd className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11.5px]">
                      {platformOs === "macos" ? "⌘" : "Ctrl"} + / - / 0
                    </kbd>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 w-7 p-0 text-sm"
                    title="缩小界面"
                    disabled={uiScale <= 0.9}
                    onClick={() => setUiScale(uiScale - 0.05)}
                  >
                    −
                  </Button>
                  <button
                    type="button"
                    title="点击恢复默认 (110%)"
                    onClick={() => setUiScale(DEFAULT_UI_SCALE)}
                    className="min-w-[56px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 px-2.5 py-1 text-center text-xs font-medium tabular-nums text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {Math.round(uiScale * 100)}%
                  </button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 w-7 p-0 text-sm"
                    title="放大界面"
                    disabled={uiScale >= 1.5}
                    onClick={() => setUiScale(uiScale + 0.05)}
                  >
                    +
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {[
                  { val: "0.95", label: "紧凑 95%" },
                  { val: "1.1", label: "默认 110%" },
                  { val: "1.2", label: "舒适 120%" },
                  { val: "1.3", label: "大号 130%" },
                  { val: "1.4", label: "超大 140%" },
                ].map((preset) => {
                  const active = Math.abs(uiScale - Number(preset.val)) < 0.01;
                  return (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => setUiScale(Number(preset.val))}
                      className={
                        active
                          ? "rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)] ring-1 ring-[var(--accent)]/40 cursor-pointer"
                          : "rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/45 px-3 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      }
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-3.5">
              <div className="min-w-[220px] flex-1">
                <div className="font-medium text-[var(--text-primary)]">画布鼠标操作模式</div>
                <div className="text-[12.5px] text-[var(--text-muted)]">
                  设置项目导图画布的默认交互方式，也可在画布左下角随时切换；框选模式下按住中键或空格拖动画布
                </div>
              </div>
              <LiquidTabs<CanvasMouseMode>
                value={canvasMouseMode}
                onChange={setCanvasMouseMode}
                items={[
                  { value: "select", label: "左键框选 · 中键拖动" },
                  { value: "pan", label: "左键拖动 · Shift 框选" },
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-3.5">
              <div>
                <div className="font-medium text-[var(--text-primary)]">界面字体</div>
                <div className="text-[12.5px] text-[var(--text-muted)]">
                  内置免费开源离线字体，无任何商用版权限制
                </div>
              </div>
              <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/55 px-3 py-1 text-xs text-[var(--text-secondary)]">
                Inter + 思源黑体 (Noto Sans SC · SIL OFL)
              </span>
            </div>

            <label className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3.5 cursor-pointer">
              <div>
                <div className="font-medium text-[var(--text-primary)]">
                  关闭主窗口时最小化到系统托盘
                </div>
                <div className="text-[12.5px] text-[var(--text-muted)]">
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

            <label className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3.5 cursor-pointer">
              <div>
                <div className="font-medium text-[var(--text-primary)]">开机自动启动</div>
                <div className="text-[12.5px] text-[var(--text-muted)]">登录系统后自动在后台启动 Deskflow</div>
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

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3.5">
              <div>
                <div className="font-medium text-[var(--text-primary)]">全局唤出快捷键</div>
                <div className="text-[12.5px] text-[var(--text-muted)]">
                  任意界面快速显示 / 隐藏 Deskflow 并打开全局检索
                </div>
              </div>
              <kbd className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2.5 py-1 font-mono text-xs">
                {platformOs === "macos" ? "Cmd + Shift + Space" : "Ctrl + Shift + Space"}
              </kbd>
            </div>
          </div>
        </section>

        {/* Single Standard Folder Template */}
        <section className="lg-card p-5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <FolderTree className="size-4.5 text-[var(--accent)]" />
              <span>标准项目目录模板</span>
            </div>
            <Button size="sm" variant="primary" onClick={handleSaveStdTemplate}>
              <Save className="size-3.5" />
              保存模板
            </Button>
          </div>
          <p className="mb-2.5 text-[12.5px] text-[var(--text-muted)]">
            在任意项目内点击「套用模板」将直接按以下结构创建文件夹（新建项目时默认不自动创建）。每行一条相对路径，支持 `/` 多级目录。
          </p>
          <Textarea
            rows={5}
            value={tplLines}
            onChange={(e) => setTplLines(e.target.value)}
            className="rounded-xl bg-white/60 font-mono text-[13px] dark:bg-white/5"
          />
        </section>

        {/* Data & Backup */}
        <section className="lg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[15px] font-semibold">
              <HardDrive className="size-4.5 text-[var(--accent)]" />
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
            <div className="rounded-xl border border-[var(--border-subtle)] bg-white/55 p-3.5 text-[13px] dark:bg-white/4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">当前数据目录</span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  数据库大小 {formatBytes(dataLoc.dbSize)}
                </span>
              </div>
              <div className="mt-1 break-all font-mono text-[13px] text-[var(--text-primary)]">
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
            <div className="mb-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
              本地历史备份 ({backups.length})
            </div>
            {backups.length === 0 ? (
              <div className="text-[12.5px] text-[var(--text-muted)]">
                暂无备份文件，建议定期点击「立即备份」。
              </div>
            ) : (
              <div className="flex max-h-44 flex-col gap-1.5 overflow-y-auto">
                {backups.map((b) => (
                  <div
                    key={b.path}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-white/55 px-3 py-2 text-[13px] dark:bg-white/4"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium">{b.name}</div>
                      <div className="text-[12px] text-[var(--text-muted)]">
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

        {/* Hidden File Filter Rules */}
        <section className="lg-card p-5 text-[13px]">
          <div className="mb-2.5 text-[15px] font-semibold">默认隐藏文件规则</div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12.5px] text-[var(--text-muted)]">隐藏前缀（逗号分隔）</label>
              <Input
                value={prefixesText}
                onChange={(e) => setPrefixesText(e.target.value)}
                placeholder="., ~$"
                className="rounded-xl bg-white/60 text-[13px] dark:bg-white/5"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12.5px] text-[var(--text-muted)]">隐藏后缀（逗号分隔）</label>
              <Input
                value={extsText}
                onChange={(e) => setExtsText(e.target.value)}
                placeholder="tmp, bak, ds_store"
                className="rounded-xl bg-white/60 text-[13px] dark:bg-white/5"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end">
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
    </div>
  );
}
