import { create } from "zustand";
import { ipc, type FsEntry } from "@/lib/ipc";

export type ThemeMode = "light" | "dark" | "system";

export interface PreviewTarget {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number | null;
  ext: string;
  projectId?: string;
}

const THEME_STORAGE_KEY = "deskflow:theme";

function applyThemeClass(mode: ThemeMode) {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const dark = mode === "dark" || (mode === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
}

function loadStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // ignore
  }
  return "system";
}

interface UiState {
  theme: ThemeMode;
  platformOs: "windows" | "macos" | "linux";
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  previewTarget: PreviewTarget | null;
  previewWidth: number;
  previewFullscreen: boolean;
  closeToTray: boolean;
  setTheme: (mode: ThemeMode) => void;
  initPlatformAndTheme: () => Promise<void>;
  setSidebarCollapsed: (v: boolean) => void;
  toggleSidebar: () => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setPreviewTarget: (target: PreviewTarget | FsEntry | null, projectId?: string) => void;
  setPreviewWidth: (w: number) => void;
  setPreviewFullscreen: (v: boolean) => void;
  setCloseToTray: (v: boolean) => Promise<void>;
}

export const useUiStore = create<UiState>((set) => ({
  theme: loadStoredTheme(),
  platformOs: "windows",
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  previewTarget: null,
  previewWidth: 420,
  previewFullscreen: false,
  closeToTray: false,

  setTheme: (mode) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    applyThemeClass(mode);
    set({ theme: mode });
    ipc.settingsSet("ui.theme", mode).catch(() => {});
  },

  initPlatformAndTheme: async () => {
    applyThemeClass(loadStoredTheme());
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener?.("change", () => {
      if (loadStoredTheme() === "system") applyThemeClass("system");
    });

    try {
      const [plat, settings] = await Promise.all([
        ipc.platformInfo(),
        ipc.settingsGetAll(),
      ]);
      const os = plat.os === "macos" ? "macos" : plat.os === "linux" ? "linux" : "windows";
      const closeToTray = settings["desktop.closeToTray"] === true;
      set({ platformOs: os, closeToTray });
    } catch {
      // fallback in browser preview
    }
  },

  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setPreviewTarget: (target, projectId) =>
    set({
      previewTarget: target
        ? {
            name: target.name,
            path: target.path,
            isDir: target.isDir,
            size: target.size,
            modified: target.modified,
            ext: target.ext,
            projectId: "projectId" in target ? target.projectId : projectId,
          }
        : null,
      previewFullscreen: false,
    }),
  setPreviewWidth: (w) => set({ previewWidth: Math.max(320, Math.min(780, w)) }),
  setPreviewFullscreen: (previewFullscreen) => set({ previewFullscreen }),
  setCloseToTray: async (enabled) => {
    await ipc.desktopSetCloseToTray(enabled);
    set({ closeToTray: enabled });
  },
}));
