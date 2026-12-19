import { ipc, type FsEntry } from "./ipc";

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(binary);
}

export async function collectRelativeFolderTree(
  rootDir: string,
  maxDepth = 3,
  maxDirs = 200
): Promise<string[]> {
  const out: string[] = [];

  const walk = async (dir: string, relPrefix: string, depth: number) => {
    if (depth >= maxDepth || out.length >= maxDirs) return;
    let entries: FsEntry[] = [];
    try {
      entries = await ipc.fsListDir(dir, false);
    } catch {
      return;
    }
    const subdirs = entries.filter((e) => e.isDir && !e.name.startsWith("."));
    for (const d of subdirs) {
      if (out.length >= maxDirs) break;
      const rel = relPrefix ? `${relPrefix}/${d.name}` : d.name;
      out.push(rel);
      await walk(d.path, rel, depth + 1);
    }
  };

  await walk(rootDir, "", 0);
  return out;
}

export async function collectFilesRecursive(
  rootDir: string,
  isHidden?: (name: string, ext: string, isHidden: boolean) => boolean,
  maxDepth = 2,
  maxFiles = 150
): Promise<FsEntry[]> {
  const out: FsEntry[] = [];

  const walk = async (dir: string, depth: number) => {
    if (depth > maxDepth || out.length >= maxFiles) return;
    let entries: FsEntry[] = [];
    try {
      entries = await ipc.fsListDir(dir, true);
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= maxFiles) break;
      if (isHidden ? isHidden(e.name, e.ext, e.isHidden) : e.isHidden) continue;
      if (e.isDir) {
        if (depth < maxDepth) await walk(e.path, depth + 1);
      } else {
        out.push(e);
      }
    }
  };

  await walk(rootDir, 0);
  return out;
}
