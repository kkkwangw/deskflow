import { useEffect, useMemo, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { ipc, type ArchiveListResult } from "@/lib/ipc";
import { formatBytes } from "@/lib/format";
import { Input } from "@/components/ui/Input";
import { FileTypeIcon } from "@/components/FileTypeIcon";

export function ArchivePreviewer({ path }: { path: string }) {
  const [data, setData] = useState<ArchiveListResult | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setQuery("");
    ipc
      .fsListArchive(path)
      .then((res) => !cancelled && setData(res))
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [path]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const list = q ? data.entries.filter((e) => e.path.toLowerCase().includes(q)) : data.entries;
    return [...list].sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.path.localeCompare(b.path));
  }, [data, query]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在读取压缩包目录…</span>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
        无法读取压缩包：{error}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
        <span className="font-medium">{data.format} 压缩包</span>
        <span className="tabular-nums text-[var(--text-muted)]">
          共 {data.totalEntries} 项 · 解压后 {formatBytes(data.totalSize)}
        </span>
      </div>

      {data.note && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          {data.note}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="筛选包内文件名或路径…"
          className="h-7 pl-8 text-xs"
        />
      </div>

      <div className="flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">无匹配条目</div>
        ) : (
          filtered.map((entry, idx) => {
            const clean = entry.path.replace(/\/$/, "");
            const parts = clean.split("/");
            const name = parts[parts.length - 1] || clean;
            const ext = entry.isDir ? "" : name.includes(".") ? name.split(".").pop() ?? "" : "";
            return (
              <div
                key={`${entry.path}-${idx}`}
                className="flex h-8 items-center gap-2 border-b border-[var(--border-subtle)] px-3 text-xs hover:bg-[var(--bg-hover)]"
              >
                <FileTypeIcon ext={ext} isDir={entry.isDir} className="size-3.5" />
                <span className="min-w-0 flex-1 truncate" title={entry.path}>
                  {entry.path}
                </span>
                <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-muted)]">
                  {entry.isDir ? "目录" : formatBytes(entry.size)}
                </span>
              </div>
            );
          })
        )}
      </div>

      {data.truncated && (
        <div className="text-[11px] text-[var(--text-muted)]">条目过多，仅展示前 5000 项。</div>
      )}
    </div>
  );
}
