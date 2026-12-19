import { convertFileSrc } from "@tauri-apps/api/core";
import { classifyExt } from "@/lib/fileTypes";

export function MediaPreviewer({ path, name, ext }: { path: string; name: string; ext: string }) {
  const cat = classifyExt(ext);
  const src = convertFileSrc(path);

  if (cat === "video") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-black/90 p-2">
        <video
          src={src}
          controls
          className="max-h-full max-w-full rounded outline-none"
          preload="metadata"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-5 py-10">
      <div className="text-center">
        <div className="text-sm font-medium text-[var(--text-primary)]">{name}</div>
        <div className="mt-0.5 text-xs text-[var(--text-muted)]">本地音频播放器</div>
      </div>
      <audio src={src} controls className="w-full" preload="metadata" />
    </div>
  );
}
