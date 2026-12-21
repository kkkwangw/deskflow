import { create } from "zustand";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ipc, type FsEntry } from "@/lib/ipc";

export type ThemeMode = "light" | "dark" | "system";
export type CanvasEdgeStyle = "bezier" | "step";
export type CanvasMouseMode = "select" | "pan";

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
const EDGE_STYLE_STORAGE_KEY = "deskflow:canvasEdgeStyle";
const CANVAS_MOUSE_MODE_STORAGE_KEY = "deskflow:canvasMouseMode";
const UI_SCALE_STORAGE_KEY = "deskflow:uiScale";
export const DEFAULT_UI_SCALE = 1.1;

let mediaListenerAttached = false;

export function clampUiScale(scale: number): number {
  if (!Number.isFinite(scale)) return DEFAULT_UI_SCALE;
  return Math.round(Math.max(0.9, Math.min(1.5, scale)) * 100) / 100;
}

function loadStoredScale(): number {
  try {
    const raw = localStorage.getItem(UI_SCALE_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 2) {
        return clampUiScale(parsed);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_UI_SCALE;
}

function applyUiScale(scale: number) {
  const clamped = clampUiScale(scale);
  getCurrentWebview()
    .setZoom(clamped)
    .catch(() => {
      document.documentElement.style.fontSize = `${(16 * clamped).toFixed(1)}px`;
    });
}

function loadStoredEdgeStyle(): CanvasEdgeStyle {
  try {
    const v = localStorage.getItem(EDGE_STYLE_STORAGE_KEY);
    if (v === "bezier" || v === "step") return v;
  } catch {
    // ignore
  }
  return "bezier";
}

function loadStoredCanvasMouseMode(): CanvasMouseMode {
  try {
    const v = localStorage.getItem(CANVAS_MOUSE_MODE_STORAGE_KEY);
    if (v === "select" || v === "pan") return v;
  } catch {
    // ignore
  }
  return "select";
}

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
  uiScale: number;
  platformOs: "windows" | "macos" | "linux";
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  previewTarget: PreviewTarget | null;
  previewWidth: number;
  previewFullscreen: boolean;
  closeToTray: boolean;
  canvasEdgeStyle: CanvasEdgeStyle;
  canvasMouseMode: CanvasMouseMode;
  setTheme: (mode: ThemeMode) => void;
  setUiScale: (scale: number) => void;
  setCanvasEdgeStyle: (style: CanvasEdgeStyle) => void;
  setCanvasMouseMode: (mode: CanvasMouseMode) => void;
  initPlatformAndTheme: () => Promise<void>;
  setSidebarCollapsed: (v: boolean) => void;
  toggleSidebar: () => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setPreviewTarget: (target: PreviewTarget | FsEntry | null, projectId?: string) => void;
  setPreviewWidth: (w: number) => void;
  setPreviewFullscreen: (v: boolean) => void;
  setCloseToTray: (v: boolean) => Promise<void>;
  refreshDesktopSettings: () => Promise<void>;
}

export const useUiStore = create<UiState>((set) => ({
  theme: loadStoredTheme(),
  uiScale: loadStoredScale(),
  platformOs: "windows",
  sidebarCollapsed: false,
  commandPaletteOpen: false,
  previewTarget: null,
  previewWidth: 420,
  previewFullscreen: false,
  closeToTray: false,
  canvasEdgeStyle: loadStoredEdgeStyle(),
  canvasMouseMode: loadStoredCanvasMouseMode(),

  setUiScale: (scale) => {
    const clamped = clampUiScale(scale);
    try {
      localStorage.setItem(UI_SCALE_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    applyUiScale(clamped);
    set({ uiScale: clamped });
    ipc.settingsSet("ui.scale", clamped).catch(() => {});
  },

  setCanvasEdgeStyle: (style) => {
    try {
      localStorage.setItem(EDGE_STYLE_STORAGE_KEY, style);
    } catch {
      // ignore
    }
    set({ canvasEdgeStyle: style });
  },

  setCanvasMouseMode: (mode) => {
    try {
      localStorage.setItem(CANVAS_MOUSE_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    set({ canvasMouseMode: mode });
    ipc.settingsSet("canvas.mouseMode", mode).catch(() => {});
  },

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
    const hasLocalTheme = (() => {
      try {
        return localStorage.getItem(THEME_STORAGE_KEY) !== null;
      } catch {
        return false;
      }
    })();
    const hasLocalScale = (() => {
      try {
        return localStorage.getItem(UI_SCALE_STORAGE_KEY) !== null;
      } catch {
        return false;
      }
    })();
    const hasLocalCanvasMouseMode = (() => {
      try {
        return localStorage.getItem(CANVAS_MOUSE_MODE_STORAGE_KEY) !== null;
      } catch {
        return false;
      }
    })();

    applyThemeClass(loadStoredTheme());
    applyUiScale(loadStoredScale());

    if (!mediaListenerAttached) {
      mediaListenerAttached = true;
      const media = window.matchMedia?.("(prefers-color-scheme: dark)");
      media?.addEventListener?.("change", () => {
        if (loadStoredTheme() === "system") applyThemeClass("system");
      });
    }

    try {
      const [plat, settings] = await Promise.all([
        ipc.platformInfo(),
        ipc.settingsGetAll(),
      ]);
      const os = plat.os === "macos" ? "macos" : plat.os === "linux" ? "linux" : "windows";
      const closeToTray = settings["desktop.closeToTray"] === true;

      const patch: Partial<UiState> = { platformOs: os, closeToTray };

      if (!hasLocalTheme) {
        const savedTheme = settings["ui.theme"];
        if (savedTheme === "light" || savedTheme === "dark" || savedTheme === "system") {
          applyThemeClass(savedTheme);
          patch.theme = savedTheme;
        }
      }

      if (!hasLocalScale) {
        const savedScale = settings["ui.scale"];
        if (typeof savedScale === "number" && Number.isFinite(savedScale)) {
          const clamped = clampUiScale(savedScale);
          applyUiScale(clamped);
          patch.uiScale = clamped;
        }
      }

      if (!hasLocalCanvasMouseMode) {
        const savedMode = settings["canvas.mouseMode"];
        if (savedMode === "select" || savedMode === "pan") {
          patch.canvasMouseMode = savedMode;
        }
      }

      set(patch);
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
  refreshDesktopSettings: async () => {
    try {
      const settings = await ipc.settingsGetAll();
      const patch: Partial<UiState> = { closeToTray: settings["desktop.closeToTray"] === true };
      const savedMode = settings["canvas.mouseMode"];
      if (savedMode === "select" || savedMode === "pan") {
        try {
          localStorage.setItem(CANVAS_MOUSE_MODE_STORAGE_KEY, savedMode);
        } catch {
          // ignore
        }
        patch.canvasMouseMode = savedMode;
      }
      set(patch);
    } catch {
      // ignore
    }
  },
}));
