import { create } from "zustand";
import {
  ipc,
  type ArchiveRecord,
  type CreateArchiveInput,
  type UpdateArchiveInput,
} from "@/lib/ipc";

interface ArchiveState {
  archives: ArchiveRecord[];
  trashedArchives: ArchiveRecord[];
  loading: boolean;
  loadArchives: () => Promise<void>;
  createArchive: (input: CreateArchiveInput) => Promise<ArchiveRecord>;
  updateArchive: (input: UpdateArchiveInput) => Promise<ArchiveRecord>;
  softDeleteArchive: (id: string) => Promise<void>;
  restoreArchive: (id: string) => Promise<void>;
  hardDeleteArchive: (id: string) => Promise<void>;
}

export const useArchiveStore = create<ArchiveState>((set, get) => ({
  archives: [],
  trashedArchives: [],
  loading: false,

  loadArchives: async () => {
    set({ loading: true });
    try {
      const all = await ipc.archivesList(true);
      set({
        archives: all.filter((a) => !a.deletedAt),
        trashedArchives: all.filter((a) => !!a.deletedAt),
      });
    } finally {
      set({ loading: false });
    }
  },

  createArchive: async (input) => {
    const rec = await ipc.archiveCreate(input);
    await get().loadArchives();
    return rec;
  },

  updateArchive: async (input) => {
    const rec = await ipc.archiveUpdate(input);
    await get().loadArchives();
    return rec;
  },

  softDeleteArchive: async (id) => {
    await ipc.archiveSoftDelete(id);
    await get().loadArchives();
  },

  restoreArchive: async (id) => {
    await ipc.archiveRestore(id);
    await get().loadArchives();
  },

  hardDeleteArchive: async (id) => {
    await ipc.archiveHardDelete(id);
    await get().loadArchives();
  },
}));
