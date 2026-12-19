import { NavLink } from "react-router-dom";
import {
  BookOpen,
  CheckSquare,
  FolderKanban,
  Inbox,
  Library,
  Settings,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useNoteStore } from "@/stores/useNoteStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useDeskStore } from "@/stores/useDeskStore";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);

  const pendingDeskCount = useDeskStore((s) => s.items.filter((i) => i.status === "new").length);
  const openTodoCount = useTodoStore((s) => s.todos.filter((t) => t.done === 0).length);

  const trashedCount =
    useProjectStore((s) => s.trashedProjects.length) +
    useTodoStore((s) => s.trashedTodos.length) +
    useNoteStore((s) => s.trashedNotes.length) +
    useKnowledgeStore((s) => s.trashedDocs.length) +
    useLibraryStore((s) => s.trashedItems.length);

  const mainNav = [
    { to: "/projects", label: "项目工作台", icon: FolderKanban, count: 0 },
    { to: "/desk", label: "案头收发台", icon: Inbox, count: pendingDeskCount, highlight: true },
    { to: "/todos", label: "待办清单", icon: CheckSquare, count: openTodoCount },
    { to: "/notes", label: "速记便签", icon: StickyNote, count: 0 },
    { to: "/knowledge", label: "知识库", icon: BookOpen, count: 0 },
    { to: "/library", label: "资料库", icon: Library, count: 0 },
  ];

  return (
    <aside
      data-no-print="true"
      className={cn(
        "flex shrink-0 flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2.5 transition-all duration-150",
        collapsed ? "w-14 px-1.5" : "w-52 px-2.5"
      )}
    >
      <nav className="flex flex-col gap-0.5">
        {mainNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  "group relative flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
                  isActive
                    ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              {!collapsed && (
                <>
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.count > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums",
                        item.highlight
                          ? "bg-[var(--accent)] font-medium text-white"
                          : "bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                      )}
                    >
                      {item.count > 99 ? "99+" : item.count}
                    </span>
                  )}
                </>
              )}
              {collapsed && item.count > 0 && (
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[var(--accent)]" />
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="flex flex-col gap-0.5 border-t border-[var(--border-subtle)] pt-2">
        <NavLink
          to="/trash"
          title={collapsed ? "回收站" : undefined}
          className={({ isActive }) =>
            cn(
              "flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
              isActive
                ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            )
          }
        >
          <Trash2 className="size-4 shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 truncate">回收站</span>
              {trashedCount > 0 && (
                <span className="rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                  {trashedCount}
                </span>
              )}
            </>
          )}
        </NavLink>

        <NavLink
          to="/settings"
          title={collapsed ? "设置与备份" : undefined}
          className={({ isActive }) =>
            cn(
              "flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
              isActive
                ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            )
          }
        >
          <Settings className="size-4 shrink-0" />
          {!collapsed && <span className="flex-1 truncate">设置与备份</span>}
        </NavLink>
      </div>
    </aside>
  );
}
