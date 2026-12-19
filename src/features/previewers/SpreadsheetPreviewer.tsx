import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

const PAGE_SIZE = 200;

export function SpreadsheetPreviewer({ path }: { path: string }) {
  const [sheets, setSheets] = useState<{ name: string; rows: string[][] }[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSheets([]);
    setActiveSheet(0);
    setQuery("");
    setPage(0);

    ipc
      .fsReadBytes(path)
      .then((buf) => {
        if (cancelled) return;
        const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
        const parsed = wb.SheetNames.map((name) => {
          const ws = wb.Sheets[name];
          const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            defval: "",
            blankrows: false,
          });
          return {
            name,
            rows: aoa.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : [])),
          };
        });
        setSheets(parsed);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [path]);

  const current = sheets[activeSheet];

  const filteredRows = useMemo(() => {
    if (!current) return [];
    const q = query.trim().toLowerCase();
    if (!q) return current.rows;
    return current.rows.filter((r) => r.some((cell) => cell.toLowerCase().includes(q)));
  }, [current, query]);

  const totalCols = useMemo(() => {
    let max = 0;
    for (const r of filteredRows.slice(0, 500)) {
      if (r.length > max) max = r.length;
    }
    return Math.min(max, 60);
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在解析表格…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
        表格解析失败：{error}
      </div>
    );
  }
  if (sheets.length === 0) {
    return <div className="py-8 text-center text-xs text-[var(--text-muted)]">表格中没有数据</div>;
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Sheet tabs */}
      {sheets.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {sheets.map((sh, i) => (
            <button
              key={sh.name}
              type="button"
              onClick={() => {
                setActiveSheet(i);
                setPage(0);
              }}
              className={`shrink-0 rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                activeSheet === i
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--text-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {sh.name}
            </button>
          ))}
        </div>
      )}

      {/* Search + paging bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="在当前工作表内筛选行…"
            className="h-7 pl-8 text-xs"
          />
        </div>
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
          {filteredRows.length} 行 × {totalCols} 列
        </span>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        <table className="min-w-full border-collapse text-xs">
          <tbody>
            {visibleRows.map((row, ri) => {
              const absRow = safePage * PAGE_SIZE + ri + 1;
              return (
                <tr
                  key={absRow}
                  className={
                    absRow === 1 && !query.trim()
                      ? "bg-[var(--bg-muted)] font-medium"
                      : "hover:bg-[var(--bg-hover)]"
                  }
                >
                  <td className="sticky left-0 border-b border-r border-[var(--border-subtle)] bg-[var(--bg-muted)] px-2 py-1 text-right text-[10.5px] tabular-nums text-[var(--text-muted)]">
                    {absRow}
                  </td>
                  {Array.from({ length: totalCols }).map((_, ci) => (
                    <td
                      key={ci}
                      className="max-w-[260px] truncate border-b border-r border-[var(--border-subtle)] px-2 py-1 whitespace-nowrap"
                      title={row[ci] ?? ""}
                    >
                      {row[ci] ?? ""}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
          <Button
            size="icon"
            variant="ghost"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="tabular-nums">
            第 {safePage + 1} / {totalPages} 页
          </span>
          <Button
            size="icon"
            variant="ghost"
            disabled={safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
