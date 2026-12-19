import { create } from "zustand";
import {
  ipc,
  type CreateTodoInput,
  type TodoWithFiles,
  type UpdateTodoInput,
} from "@/lib/ipc";

interface TodoState {
  todos: TodoWithFiles[];
  trashedTodos: TodoWithFiles[];
  loading: boolean;
  loadTodos: () => Promise<void>;
  createTodo: (input: CreateTodoInput) => Promise<TodoWithFiles>;
  updateTodo: (input: UpdateTodoInput) => Promise<TodoWithFiles>;
  toggleTodo: (id: string, done: boolean) => Promise<void>;
  softDeleteTodo: (id: string) => Promise<void>;
  restoreTodo: (id: string) => Promise<void>;
  hardDeleteTodo: (id: string) => Promise<void>;
  addTodoFile: (todoId: string, filePath: string) => Promise<void>;
  removeTodoFile: (fileId: string) => Promise<void>;
}

export const useTodoStore = create<TodoState>((set, get) => ({
  todos: [],
  trashedTodos: [],
  loading: false,

  loadTodos: async () => {
    set({ loading: true });
    try {
      const all = await ipc.todosList(true);
      set({
        todos: all.filter((t) => !t.deletedAt),
        trashedTodos: all.filter((t) => !!t.deletedAt),
      });
    } finally {
      set({ loading: false });
    }
  },

  createTodo: async (input) => {
    const rec = await ipc.todoCreate(input);
    await get().loadTodos();
    return rec;
  },

  updateTodo: async (input) => {
    const rec = await ipc.todoUpdate(input);
    await get().loadTodos();
    return rec;
  },

  toggleTodo: async (id, done) => {
    await ipc.todoToggle(id, done);
    await get().loadTodos();
  },

  softDeleteTodo: async (id) => {
    await ipc.todoSoftDelete(id);
    await get().loadTodos();
  },

  restoreTodo: async (id) => {
    await ipc.todoRestore(id);
    await get().loadTodos();
  },

  hardDeleteTodo: async (id) => {
    await ipc.todoHardDelete(id);
    await get().loadTodos();
  },

  addTodoFile: async (todoId, filePath) => {
    await ipc.todoFileAdd(todoId, filePath);
    await get().loadTodos();
  },

  removeTodoFile: async (fileId) => {
    await ipc.todoFileRemove(fileId);
    await get().loadTodos();
  },
}));
