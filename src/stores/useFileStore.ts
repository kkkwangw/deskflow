import { create } from "zustand";
import { ipc, type OpenDocInfo } from "@/lib/ipc";
import { normalizePath } from "@/lib/format";

export interface HiddenFilterRules {
  prefixes: string[];
  exts: string[];
}

const DEFAULT_RULES: HiddenFilterRules = {
  prefixes: [".", "~$"],
  exts: ["tmp", "bak", "ds_store"],
};

interface FileState {
  showHidden: boolean;
  rules: HiddenFilterRules;
  openDocs: Record<string, OpenDocInfo>;
  fsTick: number;
  setShowHidden: (v: boolean) => void;
  setRules: (rules: HiddenFilterRules) => Promise<void>;
  loadRules: () => Promise<void>;
  refreshOpenDocs: (dirs: string[]) => Promise<void>;
  bumpFsTick: () => void;
  isHiddenByRule: (name: string, ext: string, isSysHidden: boolean) => boolean;
}

export const useFileStore = create<FileState>((set, get) => ({
  showHidden: false,
  rules: DEFAULT_RULES,
  openDocs: {},
  fsTick: 0,

  setShowHidden: (showHidden) => set({ showHidden }),

  loadRules: async () => {
    try {
      const settings = await ipc.settingsGetAll();
      const raw = settings["files.hiddenRules"] as Partial<HiddenFilterRules> | undefined;
      if (raw && Array.isArray(raw.prefixes) && Array.isArray(raw.exts)) {
        set({ rules: { prefixes: raw.prefixes, exts: raw.exts } });
      }
    } catch {
      // ignore
    }
  },

  setRules: async (rules) => {
    set({ rules });
    await ipc.settingsSet("files.hiddenRules", rules);
  },

  refreshOpenDocs: async (dirs) => {
    const valid = dirs.filter(Boolean);
    if (!valid.length) {
      set({ openDocs: {} });
      return;
    }
    try {
      const list = await ipc.fsOpenDocs(valid);
      const map: Record<string, OpenDocInfo> = {};
      for (const item of list) {
        map[normalizePath(item.path)] = item;
      }
      set({ openDocs: map });
    } catch {
      // ignore
    }
  },

  bumpFsTick: () => set((s) => ({ fsTick: s.fsTick + 1 })),

  isHiddenByRule: (name, ext, isSysHidden) => {
    if (get().showHidden) return false;
    if (isSysHidden) return true;
    const lower = name.toLowerCase();
    const { prefixes, exts } = get().rules;
    if (prefixes.some((p) => p && lower.startsWith(p.toLowerCase()))) return true;
    if (ext && exts.some((e) => e && ext.toLowerCase() === e.toLowerCase().replace(/^\./, "")))
      return true;
    return false;
  },
}));
