import { create } from "zustand";
import {
  ipc,
  type CreateNoteInput,
  type QuickNoteRecord,
  type UpdateNoteInput,
} from "@/lib/ipc";

interface NoteState {
  notes: QuickNoteRecord[];
  trashedNotes: QuickNoteRecord[];
  loading: boolean;
  loadNotes: () => Promise<void>;
  createNote: (input: CreateNoteInput) => Promise<QuickNoteRecord>;
  updateNote: (input: UpdateNoteInput) => Promise<QuickNoteRecord>;
  softDeleteNote: (id: string) => Promise<void>;
  restoreNote: (id: string) => Promise<void>;
  hardDeleteNote: (id: string) => Promise<void>;
}

export const useNoteStore = create<NoteState>((set, get) => ({
  notes: [],
  trashedNotes: [],
  loading: false,

  loadNotes: async () => {
    set({ loading: true });
    try {
      const all = await ipc.notesList(true);
      set({
        notes: all.filter((n) => !n.deletedAt),
        trashedNotes: all.filter((n) => !!n.deletedAt),
      });
    } finally {
      set({ loading: false });
    }
  },

  createNote: async (input) => {
    const rec = await ipc.noteCreate(input);
    await get().loadNotes();
    return rec;
  },

  updateNote: async (input) => {
    const rec = await ipc.noteUpdate(input);
    await get().loadNotes();
    return rec;
  },

  softDeleteNote: async (id) => {
    await ipc.noteSoftDelete(id);
    await get().loadNotes();
  },

  restoreNote: async (id) => {
    await ipc.noteRestore(id);
    await get().loadNotes();
  },

  hardDeleteNote: async (id) => {
    await ipc.noteHardDelete(id);
    await get().loadNotes();
  },
}));
