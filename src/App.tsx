import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Toaster, toast } from "sonner";
import { ipc } from "@/lib/ipc";
import { prefetchProjectDetail } from "@/lib/prefetch";
import { DEFAULT_UI_SCALE, useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useArchiveStore } from "@/stores/useArchiveStore";
import { TitleBar } from "@/components/TitleBar";
import { Sidebar } from "@/components/Sidebar";
import { CommandPalette } from "@/components/CommandPalette";
import { QuickPreviewDrawer } from "@/components/QuickPreviewDrawer";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DashboardPage } from "@/pages/DashboardPage";

const ProjectsPage = lazy(() =>
  import("@/pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage }))
);
const ProjectDetailPage = lazy(() =>
  import("@/pages/ProjectDetailPage").then((m) => ({ default: m.ProjectDetailPage }))
);
const TodosPage = lazy(() =>
  import("@/pages/TodosPage").then((m) => ({ default: m.TodosPage }))
);
const ArchivesPage = lazy(() =>
  import("@/pages/ArchivesPage").then((m) => ({ default: m.ArchivesPage }))
);
const TrashPage = lazy(() =>
  import("@/pages/TrashPage").then((m) => ({ default: m.TrashPage }))
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);

function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);

  return (
    <div className="lg-shell flex h-screen w-screen flex-col overflow-hidden text-[var(--text-primary)]">
      <TitleBar />
      <div className="flex min-h-0 flex-1 overflow-hidden pr-2.5 pb-2.5 pl-1">
        <Sidebar onCreateProject={() => setQuickCreateOpen(true)} />
        <main className="lg-stage flex min-w-0 flex-1 overflow-hidden rounded-2xl">
          <div className="min-w-0 flex-1 overflow-hidden">
            <ErrorBoundary resetKey={pathname} title="当前视图加载出错">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                    加载中…
                  </div>
                }
              >
                <Routes>
                  <Route
                    path="/"
                    element={<DashboardPage onCreateProject={() => setQuickCreateOpen(true)} />}
                  />
                  <Route path="/projects" element={<ProjectsPage />} />
                  <Route path="/projects/:id" element={<ProjectDetailPage />} />
                  <Route path="/todos" element={<TodosPage />} />
                  <Route path="/archives" element={<ArchivesPage />} />
                  <Route path="/trash" element={<TrashPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </div>
          <QuickPreviewDrawer />
        </main>
      </div>
      <CommandPalette />
      <ProjectFormDialog
        open={quickCreateOpen}
        onClose={() => setQuickCreateOpen(false)}
        onCreated={(p) => navigate(`/projects/${p.id}`)}
      />
      <Toaster position="bottom-right" richColors closeButton />
    </div>
  );
}

export function App() {
  const initPlatformAndTheme = useUiStore((s) => s.initPlatformAndTheme);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const loadSnapshot = useProjectStore((s) => s.loadSnapshot);
  const loadRules = useFileStore((s) => s.loadRules);
  const bumpFsTick = useFileStore((s) => s.bumpFsTick);
  const loadTodos = useTodoStore((s) => s.loadTodos);
  const loadArchives = useArchiveStore((s) => s.loadArchives);

  const remindedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initPlatformAndTheme();
    loadSnapshot();
    loadRules();
    loadTodos();
    loadArchives();

    const u1 = ipc.onFsChanged(() => bumpFsTick());
    const u2 = ipc.onQuickSearch(() => setCommandPaletteOpen(true));
    let cancelPrefetch: (() => void) | undefined;
    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(() => prefetchProjectDetail(), { timeout: 1500 });
      cancelPrefetch = () => window.cancelIdleCallback(idleId);
    } else {
      const prefetchTimer = window.setTimeout(() => prefetchProjectDetail(), 600);
      cancelPrefetch = () => window.clearTimeout(prefetchTimer);
    }

    return () => {
      cancelPrefetch?.();
      u1.then((fn) => fn()).catch(() => {});
      u2.then((fn) => fn()).catch(() => {});
    };
  }, [
    initPlatformAndTheme,
    loadSnapshot,
    loadRules,
    loadTodos,
    loadArchives,
    bumpFsTick,
    setCommandPaletteOpen,
  ]);

  // Global UI scale shortcuts: Ctrl/Cmd + (+/-/0)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const { uiScale, setUiScale } = useUiStore.getState();
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setUiScale(uiScale + 0.05);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        setUiScale(uiScale - 0.05);
      } else if (e.key === "0") {
        e.preventDefault();
        setUiScale(DEFAULT_UI_SCALE);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // 30-second local reminder check for undone todos with remindAt <= now
  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      const todos = useTodoStore.getState().todos;
      for (const t of todos) {
        if (t.done === 1 || !t.remindAt) continue;
        const ts = new Date(t.remindAt).getTime();
        if (Number.isNaN(ts) || ts > now) continue;
        const key = `${t.id}:${t.remindAt}`;
        if (remindedRef.current.has(key)) continue;
        remindedRef.current.add(key);
        toast.info(`待办提醒：${t.title}`, {
          description: t.note || "已到达设定的提醒时间",
          duration: 12000,
        });
      }
    };
    const initial = window.setTimeout(checkReminders, 2000);
    const timer = window.setInterval(checkReminders, 30000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <HashRouter>
      <AppShell />
    </HashRouter>
  );
}

export default App;
