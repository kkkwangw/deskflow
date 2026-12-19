import { create } from "zustand";
import {
  ipc,
  type CreateProjectInput,
  type FolderTemplateRecord,
  type ProjectLocationRecord,
  type ProjectRecord,
  type ProjectTypeRecord,
  type StageRecord,
  type UpdateProjectInput,
} from "@/lib/ipc";

interface ProjectState {
  projects: ProjectRecord[];
  trashedProjects: ProjectRecord[];
  locations: ProjectLocationRecord[];
  types: ProjectTypeRecord[];
  stages: StageRecord[];
  templates: FolderTemplateRecord[];
  loading: boolean;
  loaded: boolean;
  loadSnapshot: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<ProjectRecord>;
  updateProject: (input: UpdateProjectInput) => Promise<ProjectRecord>;
  softDeleteProject: (id: string) => Promise<void>;
  restoreProject: (id: string) => Promise<void>;
  hardDeleteProject: (id: string) => Promise<void>;
  addLocation: (projectId: string, path: string, label?: string) => Promise<ProjectLocationRecord>;
  removeLocation: (id: string) => Promise<void>;
  setPrimaryLocation: (projectId: string, locationId: string) => Promise<void>;
  saveProjectType: (input: {
    id?: string;
    name: string;
    icon?: string;
    color?: string;
    fieldsSchemaJson?: string;
    sortOrder?: number;
  }) => Promise<ProjectTypeRecord>;
  deleteProjectType: (id: string) => Promise<void>;
  saveStage: (input: {
    id?: string;
    typeId: string;
    name: string;
    color?: string;
    sortOrder?: number;
  }) => Promise<StageRecord>;
  deleteStage: (id: string) => Promise<void>;
  saveTemplate: (input: {
    id?: string;
    name: string;
    description?: string;
    treeJson: string;
  }) => Promise<FolderTemplateRecord>;
  deleteTemplate: (id: string) => Promise<void>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  trashedProjects: [],
  locations: [],
  types: [],
  stages: [],
  templates: [],
  loading: false,
  loaded: false,

  loadSnapshot: async () => {
    set({ loading: true });
    try {
      const snap = await ipc.projectsSnapshot(true);
      const active = snap.projects.filter((p) => !p.deletedAt);
      const trashed = snap.projects.filter((p) => !!p.deletedAt);
      set({
        projects: active,
        trashedProjects: trashed,
        locations: snap.locations,
        types: snap.types,
        stages: snap.stages,
        templates: snap.templates,
        loaded: true,
      });
    } finally {
      set({ loading: false });
    }
  },

  createProject: async (input) => {
    const rec = await ipc.projectCreate(input);
    await get().loadSnapshot();
    return rec;
  },

  updateProject: async (input) => {
    const rec = await ipc.projectUpdate(input);
    await get().loadSnapshot();
    return rec;
  },

  softDeleteProject: async (id) => {
    await ipc.projectSoftDelete(id);
    await get().loadSnapshot();
  },

  restoreProject: async (id) => {
    await ipc.projectRestore(id);
    await get().loadSnapshot();
  },

  hardDeleteProject: async (id) => {
    await ipc.projectHardDelete(id);
    await get().loadSnapshot();
  },

  addLocation: async (projectId, path, label) => {
    const loc = await ipc.projectLocationAdd(projectId, path, label);
    await get().loadSnapshot();
    return loc;
  },

  removeLocation: async (id) => {
    await ipc.projectLocationRemove(id);
    await get().loadSnapshot();
  },

  setPrimaryLocation: async (projectId, locationId) => {
    await ipc.projectLocationSetPrimary(projectId, locationId);
    await get().loadSnapshot();
  },

  saveProjectType: async (input) => {
    const rec = await ipc.projectTypeSave(input);
    await get().loadSnapshot();
    return rec;
  },

  deleteProjectType: async (id) => {
    await ipc.projectTypeDelete(id);
    await get().loadSnapshot();
  },

  saveStage: async (input) => {
    const rec = await ipc.stageSave(input);
    await get().loadSnapshot();
    return rec;
  },

  deleteStage: async (id) => {
    await ipc.stageDelete(id);
    await get().loadSnapshot();
  },

  saveTemplate: async (input) => {
    const rec = await ipc.folderTemplateSave(input);
    await get().loadSnapshot();
    return rec;
  },

  deleteTemplate: async (id) => {
    await ipc.folderTemplateDelete(id);
    await get().loadSnapshot();
  },
}));
