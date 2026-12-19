import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";

export function TitleBar() {
  const { platformOs } = useUiStore();
  const projects = useProjectStore((s) => s.projects);
  const { pathname } = useLocation();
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

  const breadcrumb = (() => {
    if (pathname === "/") return "工作台";
    if (pathname === "/projects") return "项目";
    if (pathname.startsWith("/projects/")) {
      const pid = pathname.split("/")[2];
      const p = projects.find((x) => x.id === pid);
      return p ? `项目 › ${p.name}` : "项目详情";
    }
    if (pathname.startsWith("/todos")) return "待办";
    if (pathname.startsWith("/archives")) return "归档";
    if (pathname.startsWith("/trash")) return "回收站";
    if (pathname.startsWith("/settings")) return "设置";
    return "Deskflow";
  })();

  const handleMinimize = () => getCurrentWindow().minimize().catch(() => {});
  const handleToggleMax = () => getCurrentWindow().toggleMaximize().catch(() => {});
  const handleClose = () => getCurrentWindow().close().catch(() => {});

  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-between px-3 select-none"
    >
      <div className="flex items-center gap-2.5" data-tauri-drag-region>
        {isMac && (
          <div className="mr-1 flex items-center gap-1.5">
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
        <span
          data-tauri-drag-region
          className="text-[12.5px] font-medium text-[var(--text-secondary)]"
        >
          {breadcrumb}
        </span>
      </div>

      {!isMac && (
        <div className="flex items-center">
          <button
            type="button"
            title="最小化"
            onClick={handleMinimize}
            className="flex h-7 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Minus className="size-3.5" />
          </button>
          <button
            type="button"
            title={maximized ? "还原" : "最大化"}
            onClick={handleToggleMax}
            className="flex h-7 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {maximized ? <Copy className="size-3" /> : <Square className="size-3" />}
          </button>
          <button
            type="button"
            title="关闭"
            onClick={handleClose}
            className="flex h-7 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-red-500 hover:text-white cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}
