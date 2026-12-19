import { NavLink, useNavigate } from "react-router-dom";
import {
  Archive,
  CheckSquare,
  FolderKanban,
  LayoutDashboard,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
} from "lucide-react";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { cn } from "@/lib/utils";
import deskflowIcon from "@/assets/deskflow-icon.png";
import { prefetchProjectDetail } from "@/lib/prefetch";
import { usePointerSpecular } from "./ui/LiquidGlass";

export function Sidebar({ onCreateProject }: { onCreateProject: () => void }) {
  const navigate = useNavigate();
  const specular = usePointerSpecular<HTMLButtonElement>();

  const {
    sidebarCollapsed: collapsed,
    toggleSidebar,
    setCommandPaletteOpen,
    theme,
    setTheme,
    platformOs,
  } = useUiStore();

  const projects = useProjectStore((s) => s.projects);
  const trashedProjects = useProjectStore((s) => s.trashedProjects.length);
  const todos = useTodoStore((s) => s.todos);
  const trashedTodos = useTodoStore((s) => s.trashedTodos.length);
  const archives = useArchiveStore((s) => s.archives);
  const trashedArchives = useArchiveStore((s) => s.trashedArchives.length);

  const openTodoCount = todos.filter((t) => t.done === 0).length;
  const trashedCount = trashedProjects + trashedTodos + trashedArchives;

  const recentProjects = [...projects]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);

  const isMac = platformOs === "macos";
  const isDarkNow =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches);

  const mainNav = [
    { to: "/", label: "工作台", icon: LayoutDashboard, end: true, count: 0 },
    { to: "/projects", label: "项目", icon: FolderKanban, end: false, count: projects.length },
    { to: "/todos", label: "待办", icon: CheckSquare, end: false, count: openTodoCount },
    { to: "/archives", label: "归档", icon: Archive, end: false, count: archives.length },
  ];

  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col justify-between py-2.5 transition-all duration-200 select-none",
        collapsed ? "w-14 px-2" : "w-56 px-3"
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {/* Brand header inside sidebar */}
        <div
          className={cn(
            "flex items-center px-1",
            collapsed ? "flex-col gap-2" : "justify-between"
          )}
        >
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex items-center gap-2 cursor-pointer"
            title="Deskflow"
          >
            <img
              src={deskflowIcon}
              alt="Deskflow"
              draggable={false}
              className="size-7 shrink-0 rounded-lg shadow-sm"
            />
            {!collapsed && (
              <span className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                Deskflow
              </span>
            )}
          </button>

          <div className="flex items-center gap-0.5">
            {!collapsed && (
              <button
                type="button"
                title="新建项目"
                onClick={onCreateProject}
                className="flex size-6.5 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Plus className="size-4" />
              </button>
            )}
            <button
              type="button"
              title={collapsed ? "展开侧边栏" : "折叠侧边栏"}
              onClick={toggleSidebar}
              className="flex size-6.5 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelLeft className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Sleek Liquid Glass Search bar */}
        {!collapsed ? (
          <button
            type="button"
            onPointerMove={specular}
            onClick={() => setCommandPaletteOpen(true)}
            className="lg-pill flex h-8 w-full items-center justify-between rounded-xl px-2.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Search className="size-3.5" />
              <span>搜索…</span>
            </span>
            <kbd className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {isMac ? "⌘K" : "Ctrl K"}
            </kbd>
          </button>
        ) : (
          <button
            type="button"
            title="搜索 (Ctrl+K)"
            onClick={() => setCommandPaletteOpen(true)}
            className="lg-pill flex size-8 mx-auto items-center justify-center rounded-xl text-[var(--text-secondary)] cursor-pointer"
          >
            <Search className="size-3.5" />
          </button>
        )}

        {/* Primary nav */}
        <nav className="mt-0.5 flex flex-col gap-0.5">
          {mainNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    "group flex h-8.5 items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-all duration-150",
                    collapsed && "justify-center px-0",
                    isActive
                      ? "bg-white/80 font-medium text-[var(--text-primary)] shadow-[0_2px_10px_-4px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.9)] dark:bg-white/11 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  )
                }
              >
                <Icon className="size-4 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.count > 0 && (
                      <span className="rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {item.count > 99 ? "99+" : item.count}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Recent projects list */}
        {!collapsed && recentProjects.length > 0 && (
          <div className="mt-3 flex min-h-0 flex-1 flex-col border-t border-[var(--border-subtle)] pt-3">
            <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[var(--text-muted)]">
              最近项目
            </div>
            <div className="flex flex-col gap-0.5 overflow-y-auto">
              {recentProjects.map((p) => (
                <NavLink
                  key={p.id}
                  to={`/projects/${p.id}`}
                  onMouseEnter={prefetchProjectDetail}
                  className={({ isActive }) =>
                    cn(
                      "flex h-7.5 items-center gap-2 rounded-lg px-2.5 text-[12.5px] transition-colors",
                      isActive
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    )
                  }
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-current opacity-55" />
                  <span className="truncate">{p.name}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-2 flex flex-col gap-1 border-t border-[var(--border-subtle)] pt-2">
        <NavLink
          to="/trash"
          title={collapsed ? "回收站" : undefined}
          className={({ isActive }) =>
            cn(
              "flex h-8 items-center gap-2.5 rounded-xl px-2.5 text-[12.5px] transition-colors",
              collapsed && "justify-center px-0",
              isActive
                ? "bg-white/75 font-medium text-[var(--text-primary)] shadow-xs dark:bg-white/10"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            )
          }
        >
          <Trash2 className="size-3.5 shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 truncate">回收站</span>
              {trashedCount > 0 && (
                <span className="rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                  {trashedCount}
                </span>
              )}
            </>
          )}
        </NavLink>

        <div className={cn("flex items-center gap-1", collapsed ? "flex-col" : "justify-between")}>
          <NavLink
            to="/settings"
            title={collapsed ? "设置" : undefined}
            className={({ isActive }) =>
              cn(
                "flex h-8 items-center gap-2 rounded-xl px-2.5 text-[12.5px] transition-colors",
                collapsed ? "w-full justify-center px-0" : "flex-1",
                isActive
                  ? "bg-white/75 font-medium text-[var(--text-primary)] shadow-xs dark:bg-white/10"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              )
            }
          >
            <Settings className="size-3.5 shrink-0" />
            {!collapsed && <span className="truncate">设置</span>}
          </NavLink>

          <button
            type="button"
            onPointerMove={specular}
            onClick={() => setTheme(isDarkNow ? "light" : "dark")}
            title={isDarkNow ? "切换为浅色外观" : "切换为深色外观"}
            className="lg-pill flex size-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {isDarkNow ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </button>
        </div>
      </div>
    </aside>
  );
}
