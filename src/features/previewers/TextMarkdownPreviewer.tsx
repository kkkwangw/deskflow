import { useEffect, useState } from "react";
import { Code2, Copy, Eye, Loader2 } from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { toast } from "sonner";
import { ipc, type TextPreviewResult } from "@/lib/ipc";
import { classifyExt } from "@/lib/fileTypes";
import { formatBytes } from "@/lib/format";
import { Button } from "@/components/ui/Button";

export function TextMarkdownPreviewer({ path, ext }: { path: string; ext: string }) {
  const isMd = classifyExt(ext) === "markdown";
  const [data, setData] = useState<TextPreviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"render" | "source">(isMd ? "render" : "source");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMode(classifyExt(ext) === "markdown" ? "render" : "source");
    ipc
      .fsReadText(path, 512 * 1024)
      .then((res) => !cancelled && setData(res))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [path, ext]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在读取文本…</span>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
        {error ?? "无法读取文件内容"}
      </div>
    );
  }

  const lines = data.content.split(/\r?\n/);
  const renderedHtml = isMd
    ? DOMPurify.sanitize(marked.parse(data.content, { async: false }) as string)
    : "";

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span className="truncate">
          {data.truncated
            ? `仅预览前 ${formatBytes(512 * 1024)}（共 ${formatBytes(data.totalSize)}）`
            : `${lines.length} 行 · ${formatBytes(data.totalSize)}`}
        </span>
        <div className="flex items-center gap-1">
          {isMd && (
            <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
              <button
                type="button"
                onClick={() => setMode("render")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] cursor-pointer ${
                  mode === "render"
                    ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <Eye className="size-3" />
                渲染
              </button>
              <button
                type="button"
                onClick={() => setMode("source")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] cursor-pointer ${
                  mode === "source"
                    ? "bg-[var(--bg-active)] font-medium text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <Code2 className="size-3" />
                源码
              </button>
            </div>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              navigator.clipboard.writeText(data.content);
              toast.success("已复制文本内容");
            }}
          >
            <Copy className="size-3.5" />
            复制
          </Button>
        </div>
      </div>

      {isMd && mode === "render" ? (
        <div
          className="df-prose flex-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-[13.5px] leading-relaxed"
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      ) : (
        <div className="flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[12px] leading-5">
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-[var(--bg-hover)]">
                  <td className="w-10 select-none border-r border-[var(--border-subtle)] pr-2 text-right align-top text-[11px] tabular-nums text-[var(--text-muted)]">
                    {i + 1}
                  </td>
                  <td className="whitespace-pre-wrap break-all pl-3 pr-2 text-[var(--text-primary)]">
                    {line || " "}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
