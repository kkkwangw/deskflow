import { create } from "zustand";
import {
  ipc,
  type CreateLibraryItemInput,
  type LibraryItemRecord,
  type UpdateLibraryItemInput,
} from "@/lib/ipc";

interface LibraryState {
  items: LibraryItemRecord[];
  trashedItems: LibraryItemRecord[];
  loading: boolean;
  loadItems: () => Promise<void>;
  createItem: (input: CreateLibraryItemInput) => Promise<LibraryItemRecord>;
  updateItem: (input: UpdateLibraryItemInput) => Promise<LibraryItemRecord>;
  softDeleteItem: (id: string) => Promise<void>;
  restoreItem: (id: string) => Promise<void>;
  hardDeleteItem: (id: string) => Promise<void>;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  items: [],
  trashedItems: [],
  loading: false,

  loadItems: async () => {
    set({ loading: true });
    try {
      const all = await ipc.libraryList(true);
      set({
        items: all.filter((i) => !i.deletedAt),
        trashedItems: all.filter((i) => !!i.deletedAt),
      });
    } finally {
      set({ loading: false });
    }
  },

  createItem: async (input) => {
    const rec = await ipc.libraryCreate(input);
    await get().loadItems();
    return rec;
  },

  updateItem: async (input) => {
    const rec = await ipc.libraryUpdate(input);
    await get().loadItems();
    return rec;
  },

  softDeleteItem: async (id) => {
    await ipc.librarySoftDelete(id);
    await get().loadItems();
  },

  restoreItem: async (id) => {
    await ipc.libraryRestore(id);
    await get().loadItems();
  },

  hardDeleteItem: async (id) => {
    await ipc.libraryHardDelete(id);
    await get().loadItems();
  },
}));
