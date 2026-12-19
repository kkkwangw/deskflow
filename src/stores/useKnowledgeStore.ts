import { create } from "zustand";
import {
  ipc,
  type CreateKnowledgeDocInput,
  type KnowledgeDocRecord,
  type KnowledgeDocSummary,
  type UpdateKnowledgeDocInput,
} from "@/lib/ipc";

interface KnowledgeState {
  docs: KnowledgeDocSummary[];
  trashedDocs: KnowledgeDocSummary[];
  loading: boolean;
  loadDocs: () => Promise<void>;
  createDoc: (input: CreateKnowledgeDocInput) => Promise<KnowledgeDocRecord>;
  updateDoc: (input: UpdateKnowledgeDocInput) => Promise<KnowledgeDocRecord>;
  softDeleteDoc: (id: string) => Promise<void>;
  restoreDoc: (id: string) => Promise<void>;
  hardDeleteDoc: (id: string) => Promise<void>;
}

export const useKnowledgeStore = create<KnowledgeState>((set, get) => ({
  docs: [],
  trashedDocs: [],
  loading: false,

  loadDocs: async () => {
    set({ loading: true });
    try {
      const all = await ipc.kbList(true);
      set({
        docs: all.filter((d) => !d.deletedAt),
        trashedDocs: all.filter((d) => !!d.deletedAt),
      });
    } finally {
      set({ loading: false });
    }
  },

  createDoc: async (input) => {
    const rec = await ipc.kbCreate(input);
    await get().loadDocs();
    return rec;
  },

  updateDoc: async (input) => {
    const rec = await ipc.kbUpdate(input);
    set((s) => ({
      docs: s.docs.map((d) =>
        d.id === rec.id
          ? {
              ...d,
              projectId: rec.projectId,
              parentId: rec.parentId,
              title: rec.title,
              icon: rec.icon,
              plainText: rec.plainText,
              updatedAt: rec.updatedAt,
            }
          : d
      ),
    }));
    return rec;
  },

  softDeleteDoc: async (id) => {
    await ipc.kbSoftDelete(id);
    await get().loadDocs();
  },

  restoreDoc: async (id) => {
    await ipc.kbRestore(id);
    await get().loadDocs();
  },

  hardDeleteDoc: async (id) => {
    await ipc.kbHardDelete(id);
    await get().loadDocs();
  },
}));
