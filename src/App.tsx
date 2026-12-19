import { useEffect, useRef } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster, toast } from "sonner";
import { ipc } from "@/lib/ipc";
import { useUiStore } from "@/stores/useUiStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileStore } from "@/stores/useFileStore";
import { useTodoStore } from "@/stores/useTodoStore";
import { useNoteStore } from "@/stores/useNoteStore";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useDeskStore } from "@/stores/useDeskStore";
import { TitleBar } from "@/components/TitleBar";
import { Sidebar } from "@/components/Sidebar";
import { CommandPalette } from "@/components/CommandPalette";
import { QuickPreviewDrawer } from "@/components/QuickPreviewDrawer";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { ProjectDetailPage } from "@/pages/ProjectDetailPage";
import { DeskPage } from "@/pages/DeskPage";
import { TodosPage } from "@/pages/TodosPage";
import { NotesPage } from "@/pages/NotesPage";
import { KnowledgePage } from "@/pages/KnowledgePage";
import { LibraryPage } from "@/pages/LibraryPage";
import { TrashPage } from "@/pages/TrashPage";
import { SettingsPage } from "@/pages/SettingsPage";

export function App() {
  const initPlatformAndTheme = useUiStore((s) => s.initPlatformAndTheme);
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const loadSnapshot = useProjectStore((s) => s.loadSnapshot);
  const loadRules = useFileStore((s) => s.loadRules);
  const bumpFsTick = useFileStore((s) => s.bumpFsTick);
  const loadTodos = useTodoStore((s) => s.loadTodos);
  const loadNotes = useNoteStore((s) => s.loadNotes);
  const loadDocs = useKnowledgeStore((s) => s.loadDocs);
  const loadLibrary = useLibraryStore((s) => s.loadItems);
  const loadDesk = useDeskStore((s) => s.loadAll);
  const handleDeskIncoming = useDeskStore((s) => s.handleIncoming);
  const ingestLaunchPaths = useDeskStore((s) => s.ingestLaunchPaths);

  const remindedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    initPlatformAndTheme();
    loadSnapshot();
    loadRules();
    loadTodos();
    loadNotes();
    loadDocs();
    loadLibrary();
    loadDesk().then(() => {
      ingestLaunchPaths().then((n) => {
        if (n > 0) toast.success(`已从系统右键接收 ${n} 个文件到案头`);
      });
    });

    const u1 = ipc.onFsChanged(() => bumpFsTick());
    const u2 = ipc.onQuickSearch(() => setCommandPaletteOpen(true));
    const u3 = ipc.onDeskIncoming((events) => {
      handleDeskIncoming(events).then((n) => {
        if (n > 0) toast.info(`案头收件台收到 ${n} 个新文件`);
      });
    });

    return () => {
      u1.then((fn) => fn()).catch(() => {});
      u2.then((fn) => fn()).catch(() => {});
      u3.then((fn) => fn()).catch(() => {});
    };
  }, [
    initPlatformAndTheme,
    loadSnapshot,
    loadRules,
    loadTodos,
    loadNotes,
    loadDocs,
    loadLibrary,
    loadDesk,
    ingestLaunchPaths,
    handleDeskIncoming,
    bumpFsTick,
    setCommandPaletteOpen,
  ]);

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
    const timer = window.setInterval(checkReminders, 30000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <HashRouter>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <TitleBar />
        <div className="flex flex-1 overflow-hidden">
          <Sidebar />
          <main className="min-w-0 flex-1 overflow-hidden">
            <Routes>
              <Route path="/" element={<Navigate to="/projects" replace />} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/:id" element={<ProjectDetailPage />} />
              <Route path="/desk" element={<DeskPage />} />
              <Route path="/todos" element={<TodosPage />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/knowledge" element={<KnowledgePage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/trash" element={<TrashPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Routes>
          </main>
          <QuickPreviewDrawer />
        </div>
        <CommandPalette />
        <Toaster position="bottom-right" richColors closeButton />
      </div>
    </HashRouter>
  );
}
export default App;
