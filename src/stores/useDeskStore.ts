import { create } from "zustand";
import {
  ipc,
  type AddDeskItemInput,
  type DeskIncomingEvent,
  type DeskItemRecord,
  type DetectedChannel,
  type ShellMenuStatus,
} from "@/lib/ipc";

export interface DeskChannelConfig {
  id: string;
  kind: string;
  label: string;
  path: string;
  account?: string | null;
  watch: boolean;
}

export interface DeskFilterPrefs {
  category: string;
}

interface DeskState {
  items: DeskItemRecord[];
  channels: DeskChannelConfig[];
  filterPrefs: DeskFilterPrefs;
  shellStatus: ShellMenuStatus;
  loading: boolean;
  scanning: boolean;
  loadAll: () => Promise<void>;
  loadItems: () => Promise<void>;
  saveChannels: (channels: DeskChannelConfig[]) => Promise<void>;
  syncWatcher: (channels?: DeskChannelConfig[]) => Promise<void>;
  detectChannels: () => Promise<DetectedChannel[]>;
  scanAllChannels: (days?: number) => Promise<number>;
  scanSingleChannel: (channel: DeskChannelConfig, days?: number) => Promise<number>;
  addItems: (inputs: AddDeskItemInput[]) => Promise<DeskItemRecord[]>;
  handleIncoming: (events: DeskIncomingEvent[]) => Promise<number>;
  ingestLaunchPaths: () => Promise<number>;
  archiveItem: (
    id: string,
    targetProjectId: string | null,
    destDir: string,
    moveFile: boolean
  ) => Promise<void>;
  updateStatus: (id: string, status: string) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  clearPlaced: () => Promise<void>;
  setFilterCategory: (category: string) => Promise<void>;
  toggleShellMenu: (enabled: boolean) => Promise<void>;
}

export const useDeskStore = create<DeskState>((set, get) => ({
  items: [],
  channels: [],
  filterPrefs: { category: "all" },
  shellStatus: { supported: false, enabled: false },
  loading: false,
  scanning: false,

  loadAll: async () => {
    set({ loading: true });
    try {
      const [items, settings, shellStatus] = await Promise.all([
        ipc.deskList("all"),
        ipc.settingsGetAll().catch(() => ({} as Record<string, unknown>)),
        ipc.deskShellStatus().catch(() => ({ supported: false, enabled: false })),
      ]);
      const rawChannels = settings["desk.channels"];
      const channels = Array.isArray(rawChannels) ? (rawChannels as DeskChannelConfig[]) : [];
      const rawFilters = settings["desk.filters"];
      const filterPrefs =
        rawFilters && typeof rawFilters === "object" && "category" in rawFilters
          ? { category: String((rawFilters as { category: unknown }).category ?? "all") }
          : { category: "all" };
      set({ items, channels, filterPrefs, shellStatus });
      await get().syncWatcher(channels);
    } finally {
      set({ loading: false });
    }
  },

  loadItems: async () => {
    const items = await ipc.deskList("all");
    set({ items });
  },

  saveChannels: async (channels) => {
    set({ channels });
    await ipc.settingsSet("desk.channels", channels);
    await get().syncWatcher(channels);
  },

  syncWatcher: async (override) => {
    const list = override ?? get().channels;
    const roots = list.filter((c) => c.watch && c.path.trim()).map((c) => c.path.trim());
    try {
      await ipc.deskWatchChannels(roots);
    } catch {
      // ignore invalid directory watch errors
    }
  },

  detectChannels: async () => {
    return ipc.deskDetectChannels();
  },

  scanSingleChannel: async (channel, days = 7) => {
    const sinceMs = Date.now() - days * 24 * 3600 * 1000;
    const files = await ipc.deskScanChannel(channel.path, sinceMs, 300);
    if (files.length === 0) return 0;
    const added = await ipc.deskAddItems(
      files.map((f) => ({
        path: f.path,
        name: f.name,
        size: f.size,
        isDir: f.isDir,
        sourceKind: channel.kind,
        sourceLabel: channel.label,
        receivedAt: f.modified ? new Date(f.modified).toISOString() : undefined,
      }))
    );
    await get().loadItems();
    return added.length;
  },

  scanAllChannels: async (days = 7) => {
    const list = get().channels;
    if (list.length === 0) return 0;
    set({ scanning: true });
    let count = 0;
    try {
      for (const ch of list) {
        count += await get().scanSingleChannel(ch, days);
      }
      return count;
    } finally {
      set({ scanning: false });
    }
  },

  addItems: async (inputs) => {
    const created = await ipc.deskAddItems(inputs);
    await get().loadItems();
    return created;
  },

  handleIncoming: async (events) => {
    if (events.length === 0) return 0;
    const channels = get().channels;
    const inputs: AddDeskItemInput[] = events.map((ev) => {
      const ch = channels.find(
        (c) => ev.root.toLowerCase() === c.path.toLowerCase() || ev.path.toLowerCase().startsWith(c.path.toLowerCase())
      );
      return {
        path: ev.path,
        name: ev.name,
        size: ev.size,
        isDir: ev.isDir,
        sourceKind: ch?.kind ?? "watch",
        sourceLabel: ch?.label ?? "目录监听",
        receivedAt: ev.modified ? new Date(ev.modified).toISOString() : undefined,
      };
    });
    const created = await ipc.deskAddItems(inputs);
    if (created.length > 0) await get().loadItems();
    return created.length;
  },

  ingestLaunchPaths: async () => {
    try {
      const paths = await ipc.deskTakeLaunchPaths();
      if (paths.length === 0) return 0;
      const created = await ipc.deskAddItems(
        paths.map((p) => ({
          path: p,
          sourceKind: "shell",
          sourceLabel: "右键发送",
        }))
      );
      if (created.length > 0) await get().loadItems();
      return created.length;
    } catch {
      return 0;
    }
  },

  archiveItem: async (id, targetProjectId, destDir, moveFile) => {
    await ipc.deskArchiveItem(id, targetProjectId, destDir, moveFile);
    await get().loadItems();
  },

  updateStatus: async (id, status) => {
    await ipc.deskUpdateStatus(id, status);
    await get().loadItems();
  },

  deleteItem: async (id) => {
    await ipc.deskDeleteItem(id);
    await get().loadItems();
  },

  clearPlaced: async () => {
    await ipc.deskClearPlaced();
    await get().loadItems();
  },

  setFilterCategory: async (category) => {
    const next = { category };
    set({ filterPrefs: next });
    await ipc.settingsSet("desk.filters", next).catch(() => {});
  },

  toggleShellMenu: async (enabled) => {
    const status = await ipc.deskShellSet(enabled);
    set({ shellStatus: status });
  },
}));
