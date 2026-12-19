import { useEffect, useRef, useState } from "react";
import { renderAsync } from "docx-preview";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { Button } from "@/components/ui/Button";

export function DocxPreviewer({ path }: { path: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.85);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    if (containerRef.current) containerRef.current.innerHTML = "";

    ipc
      .fsReadBytes(path)
      .then(async (buf) => {
        if (cancelled || !containerRef.current) return;
        await renderAsync(buf, containerRef.current, undefined, {
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          breakPages: true,
          useBase64URL: true,
        });
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [path]);

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5">
        <Button
          size="icon"
          variant="ghost"
          title="缩小"
          onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
        >
          <ZoomOut className="size-3.5" />
        </Button>
        <span className="w-12 text-center text-xs tabular-nums text-[var(--text-secondary)]">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          size="icon"
          variant="ghost"
          title="放大"
          onClick={() => setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))}
        >
          <ZoomIn className="size-3.5" />
        </Button>
      </div>

      {loading && (
        <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
          <Loader2 className="size-4 animate-spin" />
          <span>正在渲染 Word 文档…</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
          Word 预览失败：{error}
        </div>
      )}

      <div className="flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[#e9e7e2] dark:bg-[#1a1917] p-3">
        <div
          ref={containerRef}
          className="origin-top-left docx-preview-host"
          style={{
            transform: `scale(${zoom})`,
            width: `${Math.round(100 / zoom)}%`,
          }}
        />
      </div>
    </div>
  );
}
