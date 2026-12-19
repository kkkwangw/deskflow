import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Moon, Search, Square, Copy, Sun, X, PanelLeft } from "lucide-react";
import { useUiStore } from "@/stores/useUiStore";

export function TitleBar() {
  const { theme, setTheme, platformOs, toggleSidebar, setCommandPaletteOpen } = useUiStore();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    const unlisten = win.onResized(() => {
      win.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => {
      unlisten.then((fn) => fn()).catch(() => {});
    };
  }, []);

  const isMac = platformOs === "macos";
  const isDarkNow =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  const cycleTheme = () => {
    setTheme(isDarkNow ? "light" : "dark");
  };

  const handleMinimize = () => getCurrentWindow().minimize().catch(() => {});
  const handleToggleMax = () => getCurrentWindow().toggleMaximize().catch(() => {});
  const handleClose = () => getCurrentWindow().close().catch(() => {});

  return (
    <header
      data-tauri-drag-region
      className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5"
    >
      <div className="flex items-center gap-2" data-tauri-drag-region>
        {isMac && (
          <div className="mr-2 flex items-center gap-1.5 pl-1">
            <button
              type="button"
              title="关闭"
              onClick={handleClose}
              className="size-3 rounded-full bg-[#ff5f57] hover:brightness-90 cursor-pointer"
            />
            <button
              type="button"
              title="最小化"
              onClick={handleMinimize}
              className="size-3 rounded-full bg-[#febc2e] hover:brightness-90 cursor-pointer"
            />
            <button
              type="button"
              title="缩放"
              onClick={handleToggleMax}
              className="size-3 rounded-full bg-[#28c840] hover:brightness-90 cursor-pointer"
            />
          </div>
        )}

        <button
          type="button"
          title="折叠/展开侧边栏"
          onClick={toggleSidebar}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <PanelLeft className="size-4" />
        </button>

        <div className="flex items-center gap-1.5 px-1" data-tauri-drag-region>
          <span className="flex size-5 items-center justify-center rounded bg-[var(--accent)] text-[11px] font-bold text-white">
            D
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
            Deskflow
          </span>
        </div>
      </div>

      {/* Center Command Search Pill */}
      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        className="flex h-7 w-full max-w-sm items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] cursor-pointer transition-colors"
      >
        <span className="flex items-center gap-1.5">
          <Search className="size-3.5" />
          <span>搜索项目、文件或执行命令…</span>
        </span>
        <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-mono">
          {isMac ? "⌘K" : "Ctrl+K"}
        </kbd>
      </button>

      {/* Right actions */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          title={isDarkNow ? "切换到浅色外观" : "切换到深色外观"}
          onClick={cycleTheme}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {isDarkNow ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>

        {!isMac && (
          <div className="ml-1 flex items-center">
            <button
              type="button"
              title="最小化"
              onClick={handleMinimize}
              className="flex h-8 w-9 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Minus className="size-3.5" />
            </button>
            <button
              type="button"
              title={maximized ? "还原" : "最大化"}
              onClick={handleToggleMax}
              className="flex h-8 w-9 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {maximized ? <Copy className="size-3" /> : <Square className="size-3" />}
            </button>
            <button
              type="button"
              title="关闭"
              onClick={handleClose}
              className="flex h-8 w-9 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-red-500 hover:text-white cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
