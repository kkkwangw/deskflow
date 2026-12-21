import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderInput, FolderPlus, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { ipc, type FsEntry } from "@/lib/ipc";
import { basename, dirname, normalizePath } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useFileStore } from "@/stores/useFileStore";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Input } from "./ui/Input";

export interface MoveTargetItem {
  name: string;
  path: string;
  isDir: boolean;
}

export function MoveToFolderDialog({
  open,
  onClose,
  item,
  items,
  roots,
  onMoved,
}: {
  open: boolean;
  onClose: () => void;
  item?: MoveTargetItem | null;
  items?: MoveTargetItem[];
  roots: { path: string; label: string }[];
  onMoved?: (
    movedPaths: string[],
    originalDir: string,
    destDir: string,
    movedSources: MoveTargetItem[]
  ) => void;
}) {
  const targetItems = useMemo(
    () => (items && items.length > 0 ? items : item ? [item] : []),
    [items, item]
  );
  const isHiddenByRule = useFileStore((s) => s.isHiddenByRule);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [childrenMap, setChildrenMap] = useState<Record<string, FsEntry[]>>({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [selectedDir, setSelectedDir] = useState<string>("");
  const [filterQuery, setFilterQuery] = useState("");
  const [creatingSub, setCreatingSub] = useState(false);
  const [newSubName, setNewSubName] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const loadSubDirs = useCallback(
    async (dirPath: string) => {
      const key = normalizePath(dirPath);
      setLoadingMap((m) => ({ ...m, [key]: true }));
      try {
        const list = await ipc.fsListDir(dirPath, true);
        const dirs = list
          .filter((e) => e.isDir && !isHiddenByRule(e.name, e.ext, e.isHidden))
          .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
        setChildrenMap((prev) => ({ ...prev, [key]: dirs }));
      } catch {
        setChildrenMap((prev) => ({ ...prev, [key]: [] }));
      } finally {
        setLoadingMap((m) => ({ ...m, [key]: false }));
      }
    },
    [isHiddenByRule]
  );

  const rootsRef = useRef(roots);
  rootsRef.current = roots;
  const loadSubDirsRef = useRef(loadSubDirs);
  loadSubDirsRef.current = loadSubDirs;
  const targetItemsRef = useRef(targetItems);
  targetItemsRef.current = targetItems;
  const rootsKey = useMemo(() => roots.map((r) => r.path).join("\n"), [roots]);
  const itemKey = useMemo(() => targetItems.map((it) => it.path).join("\n"), [targetItems]);

  useEffect(() => {
    if (!open || !itemKey) return;
    const currentRoots = rootsRef.current;
    const currentItems = targetItemsRef.current;
    setFilterQuery("");
    setCreatingSub(false);
    setNewSubName("");
    setChildrenMap({});
    const initialExpanded = new Set(currentRoots.map((r) => normalizePath(r.path)));
    setExpanded(initialExpanded);
    const isValidRoot = (rootPath: string) => {
      const normRoot = normalizePath(rootPath);
      const hitsSelf = currentItems.some(
        (it) => it.isDir && (normRoot === normalizePath(it.path) || normRoot.startsWith(`${normalizePath(it.path)}/`))
      );
      if (hitsSelf) return false;
      const allInRoot =
        currentItems.length > 0 &&
        currentItems.every((it) => normalizePath(dirname(it.path)) === normRoot);
      return !allInRoot;
    };
    const firstValid = currentRoots.find((r) => isValidRoot(r.path)) ?? currentRoots[0];
    setSelectedDir(firstValid?.path ?? "");
    for (const r of currentRoots) {
      loadSubDirsRef.current(r.path);
    }
  }, [open, itemKey, rootsKey]);

  const isSelfBranch = useCallback(
    (dirPath: string): boolean => {
      if (targetItems.length === 0) return false;
      const normDir = normalizePath(dirPath);
      return targetItems.some((it) => {
        if (!it.isDir) return false;
        const normSrc = normalizePath(it.path);
        return normDir === normSrc || normDir.startsWith(`${normSrc}/`);
      });
    },
    [targetItems]
  );

  const getDisabledReason = useCallback(
    (dirPath: string): string | null => {
      if (targetItems.length === 0) return null;
      const normDir = normalizePath(dirPath);
      if (isSelfBranch(dirPath)) {
        return "不能移入自身";
      }
      if (targetItems.every((it) => normalizePath(dirname(it.path)) === normDir)) {
        return "当前所在";
      }
      return null;
    },
    [targetItems, isSelfBranch]
  );

  const toggleExpand = (dirPath: string) => {
    const key = normalizePath(dirPath);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        if (!childrenMap[key]) {
          loadSubDirs(dirPath);
        }
      }
      return next;
    });
  };

  const handleCreateSubDir = async () => {
    const clean = newSubName.trim();
    if (!selectedDir || !clean || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const created = await ipc.fsCreateDir(selectedDir, clean);
      await loadSubDirs(selectedDir);
      setExpanded((prev) => new Set([...prev, normalizePath(selectedDir)]));
      setSelectedDir(created.path);
      setNewSubName("");
      setCreatingSub(false);
      toast.success(`已新建目录「${created.name}」`);
    } catch (e) {
      toast.error(String(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleConfirmMove = async () => {
    if (targetItems.length === 0 || !selectedDir || busyRef.current) return;
    if (getDisabledReason(selectedDir)) {
      toast.error("请选择有效的目标目录");
      return;
    }
    const normDest = normalizePath(selectedDir);
    const movableItems = targetItems.filter((it) => normalizePath(dirname(it.path)) !== normDest);
    if (movableItems.length === 0) {
      toast.info("所选项目均已在目标目录中");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const actualMoved: string[] = [];
      const actualSources: MoveTargetItem[] = [];
      const errors: string[] = [];
      // Move individually so every returned destination path maps 1:1 to its source
      // even if an item is skipped, renamed, or locked on Windows.
      for (const src of movableItems) {
        try {
          const moved = await ipc.fsMove([src.path], selectedDir);
          if (moved[0]) {
            actualMoved.push(moved[0]);
            actualSources.push(src);
          }
        } catch (err) {
          errors.push(`${src.name}: ${String(err)}`);
        }
      }

      if (actualMoved.length > 0) {
        const originalDir = dirname(actualSources[0].path);
        onMoved?.(actualMoved, originalDir, selectedDir, actualSources);
      }

      if (errors.length > 0) {
        toast.error(
          actualMoved.length > 0
            ? `已移动 ${actualMoved.length} 项，${errors.length} 项失败：${errors[0]}`
            : `移动失败：${errors[0]}`
        );
      } else if (actualMoved.length === 0) {
        toast.info("没有需要移动的项目");
      } else {
        toast.success(
          actualMoved.length === 1
            ? `已将「${actualSources[0].name}」移入「${basename(selectedDir)}」`
            : `已将 ${actualMoved.length} 个项目移入「${basename(selectedDir)}」`
        );
      }
      if (actualMoved.length > 0 || errors.length === 0) onClose();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const q = filterQuery.trim().toLowerCase();

  const renderNode = (
    path: string,
    label: string,
    depth: number,
    isRoot = false
  ): React.ReactNode => {
    const key = normalizePath(path);
    const isExp = expanded.has(key);
    const subDirs = childrenMap[key] ?? [];
    const isLoading = !!loadingMap[key];
    const disabledReason = getDisabledReason(path);
    const isSelected = selectedDir && normalizePath(selectedDir) === key;
    const isSelf = isSelfBranch(path);

    const matchSelf = !q || label.toLowerCase().includes(q);
    const visibleChildren =
      isExp && !isSelf
        ? subDirs.map((d) => renderNode(d.path, d.name, depth + 1, false)).filter(Boolean)
        : [];

    if (q && !isRoot && !matchSelf && visibleChildren.length === 0) {
      return null;
    }

    return (
      <div key={path}>
        <div
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => {
            if (!isSelf) setSelectedDir(path);
          }}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-xl pr-2.5 text-[12.5px] transition-colors",
            isSelf
              ? "cursor-not-allowed text-[var(--text-muted)] opacity-60"
              : isSelected
              ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)] cursor-pointer"
              : disabledReason
              ? "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          )}
        >
          {!isSelf ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(path);
              }}
              className="flex size-5 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-active)] cursor-pointer"
              title={isExp ? "收起" : "展开"}
            >
              {isLoading ? (
                <Loader2 className="size-3 animate-spin" />
              ) : isExp ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
            </button>
          ) : (
            <span className="size-5 shrink-0" />
          )}
          <Folder
            className={cn(
              "size-4 shrink-0",
              isSelected ? "text-[var(--accent)]" : "text-amber-500/90"
            )}
          />
          <span className="min-w-0 flex-1 truncate" title={path}>
            {label}
          </span>
          {disabledReason && (
            <span className="shrink-0 rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
              {disabledReason}
            </span>
          )}
        </div>
        {visibleChildren}
      </div>
    );
  };

  const canConfirm = targetItems.length > 0 && !!selectedDir && !getDisabledReason(selectedDir) && !busy;

  const dialogTitle =
    targetItems.length > 1
      ? `批量移动 ${targetItems.length} 个项目到…`
      : targetItems.length === 1
      ? `移动「${targetItems[0].name}」到…`
      : "移动到";

  return (
    <Dialog
      open={open && targetItems.length > 0}
      onClose={busy ? () => {} : onClose}
      title={dialogTitle}
      maxWidth="max-w-lg"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!selectedDir || isSelfBranch(selectedDir) || busy}
            onClick={() => {
              setCreatingSub((v) => !v);
              setNewSubName("新建文件夹");
            }}
          >
            <FolderPlus className="size-3.5 text-amber-500" />
            新建子目录
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button variant="primary" disabled={!canConfirm} onClick={handleConfirmMove}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <FolderInput className="size-3.5" />}
              移动到此处
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
          <Input
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="筛选已展开的目录名称…"
            className="rounded-full bg-white/70 pl-8 dark:bg-white/5"
          />
        </div>

        <div className="max-h-72 overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/20 p-2">
          {roots.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              当前项目尚未绑定本地目录
            </div>
          ) : (
            roots.map((r) => renderNode(r.path, r.label || basename(r.path), 0, true))
          )}
        </div>

        {creatingSub && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateSubDir();
            }}
            className="flex items-center gap-2"
          >
            <Input
              autoFocus
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              placeholder="输入新子目录名称…"
              className="flex-1"
            />
            <Button size="sm" variant="primary" type="submit" disabled={busy || !newSubName.trim()}>
              创建并选中
            </Button>
          </form>
        )}

        {selectedDir && (
          <div className="truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/35 px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]" title={selectedDir}>
            目标：{selectedDir}
          </div>
        )}
      </div>
    </Dialog>
  );
}
