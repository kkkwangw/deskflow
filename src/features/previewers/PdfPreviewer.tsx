import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ListTree,
  Loader2,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { ipc } from "@/lib/ipc";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface OutlineItem {
  title: string;
  pageNumber: number | null;
  items: OutlineItem[];
}

interface SearchMatch {
  pageNumber: number;
  snippet: string;
}

export function PdfPreviewer({ path }: { path: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.15);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [showOutline, setShowOutline] = useState(false);

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setPageNum(1);
    setPageInput("1");
    setNumPages(0);
    setOutline([]);
    setMatches([]);
    setActiveMatchIdx(0);

    ipc
      .fsReadBytes(path, 128 * 1024 * 1024)
      .then(async (buf) => {
        if (cancelled) return;
        const task = pdfjsLib.getDocument({
          data: new Uint8Array(buf),
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
        });
        loadingTask = task;
        const doc = await task.promise;
        if (cancelled) {
          await task.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);

        // Load document outline/TOC if present
        try {
          const rawOutline = await doc.getOutline();
          if (rawOutline && rawOutline.length > 0) {
            const resolveItems = async (items: typeof rawOutline): Promise<OutlineItem[]> => {
              const out: OutlineItem[] = [];
              for (const item of items) {
                let pageNumber: number | null = null;
                try {
                  let dest = item.dest;
                  if (typeof dest === "string") {
                    dest = await doc.getDestination(dest);
                  }
                  if (Array.isArray(dest) && dest[0]) {
                    const idx = await doc.getPageIndex(dest[0] as Parameters<typeof doc.getPageIndex>[0]);
                    pageNumber = idx + 1;
                  }
                } catch {
                  pageNumber = null;
                }
                out.push({
                  title: item.title,
                  pageNumber,
                  items: item.items?.length ? await resolveItems(item.items) : [],
                });
              }
              return out;
            };
            const resolved = await resolveItems(rawOutline);
            if (!cancelled) setOutline(resolved);
          }
        } catch {
          // Ignore malformed outlines
        }
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [path]);

  useEffect(() => {
    setPageInput(String(pageNum));
  }, [pageNum]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    setRendering(true);
    pdfDoc
      .getPage(pageNum)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const outputViewport = page.getViewport({ scale: scale * dpr });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(outputViewport.width);
        canvas.height = Math.floor(outputViewport.height);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: outputViewport,
        });
        return renderTask.promise;
      })
      .catch((err) => {
        if (!cancelled && err?.name !== "RenderingCancelledException") {
          setError(String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, pageNum, scale]);

  const goPage = (p: number) => {
    if (!numPages) return;
    const clamped = Math.max(1, Math.min(numPages, p));
    setPageNum(clamped);
  };

  const handleCopyPageText = async () => {
    if (!pdfDoc) return;
    try {
      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      await navigator.clipboard.writeText(text);
      toast.success(text ? `已复制第 ${pageNum} 页文本` : "当前页未检测到可选文本");
    } catch (e) {
      toast.error(`提取文本失败：${e}`);
    }
  };

  const runSearch = async () => {
    const q = searchQuery.trim().toLowerCase();
    if (!pdfDoc || !q) {
      setMatches([]);
      setActiveMatchIdx(0);
      return;
    }
    setSearching(true);
    try {
      const found: SearchMatch[] = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const tc = await page.getTextContent();
        const text = tc.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        const idx = text.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const start = Math.max(0, idx - 18);
          const end = Math.min(text.length, idx + q.length + 28);
          found.push({
            pageNumber: i,
            snippet: text.slice(start, end).trim(),
          });
        }
      }
      setMatches(found);
      setActiveMatchIdx(0);
      if (found.length > 0) {
        goPage(found[0].pageNumber);
      } else {
        toast.info("未在 PDF 文本中找到匹配项");
      }
    } catch (e) {
      toast.error(`搜索失败：${e}`);
    } finally {
      setSearching(false);
    }
  };

  const jumpMatch = (dir: -1 | 1) => {
    if (matches.length === 0) return;
    const next = (activeMatchIdx + dir + matches.length) % matches.length;
    setActiveMatchIdx(next);
    goPage(matches[next].pageNumber);
  };

  const renderOutline = (items: OutlineItem[], depth = 0) => (
    <div className="flex flex-col gap-0.5">
      {items.map((item, i) => (
        <div key={`${depth}-${i}-${item.title}`}>
          <button
            type="button"
            disabled={!item.pageNumber}
            onClick={() => item.pageNumber && goPage(item.pageNumber)}
            style={{ paddingLeft: 8 + depth * 12 }}
            className="flex w-full items-center justify-between gap-2 rounded py-1 pr-2 text-left text-xs hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <span className="truncate">{item.title}</span>
            {item.pageNumber && (
              <span className="shrink-0 tabular-nums text-[10.5px] text-[var(--text-muted)]">
                {item.pageNumber}
              </span>
            )}
          </button>
          {item.items.length > 0 && renderOutline(item.items, depth + 1)}
        </div>
      ))}
    </div>
  );

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在离线加载 PDF 文档…</span>
      </div>
    );
  }

  if (error || !pdfDoc) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
        无法预览 PDF：{error}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5">
        <div className="flex items-center gap-1">
          {outline.length > 0 && (
            <Button
              size="icon"
              variant={showOutline ? "subtle" : "ghost"}
              title="切换目录"
              onClick={() => setShowOutline((v) => !v)}
            >
              <ListTree className="size-3.5" />
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            title="上一页"
            disabled={pageNum <= 1}
            onClick={() => goPage(pageNum - 1)}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <input
            type="text"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              const n = parseInt(pageInput, 10);
              if (Number.isFinite(n)) goPage(n);
              else setPageInput(String(pageNum));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const n = parseInt(pageInput, 10);
                if (Number.isFinite(n)) goPage(n);
              }
            }}
            className="h-6 w-10 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center text-xs tabular-nums outline-none focus:border-[var(--accent)]"
          />
          <span className="text-xs tabular-nums text-[var(--text-muted)]">/ {numPages}</span>
          <Button
            size="icon"
            variant="ghost"
            title="下一页"
            disabled={pageNum >= numPages}
            onClick={() => goPage(pageNum + 1)}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            title="缩小"
            onClick={() => setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))))}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="w-10 text-center text-xs tabular-nums text-[var(--text-secondary)]">
            {Math.round(scale * 100)}%
          </span>
          <Button
            size="icon"
            variant="ghost"
            title="放大"
            onClick={() => setScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))))}
          >
            <ZoomIn className="size-3.5" />
          </Button>
          <Button
            size="icon"
            variant={showSearch ? "subtle" : "ghost"}
            title="在 PDF 中搜索"
            onClick={() => setShowSearch((v) => !v)}
          >
            <Search className="size-3.5" />
          </Button>
          <Button size="sm" variant="ghost" title="提取本页文本并复制" onClick={handleCopyPageText}>
            <Copy className="size-3.5" />
            <span className="hidden sm:inline">提取本页文本</span>
          </Button>
        </div>
      </div>

      {/* Search bar */}
      {showSearch && (
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
            placeholder="输入关键字回车搜索全文…"
            className="h-7 flex-1 text-xs"
          />
          <Button size="sm" variant="outline" onClick={runSearch} disabled={searching}>
            {searching ? <Loader2 className="size-3 animate-spin" /> : "查找"}
          </Button>
          {matches.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <span className="tabular-nums">
                {activeMatchIdx + 1}/{matches.length}
              </span>
              <Button size="icon" variant="ghost" onClick={() => jumpMatch(-1)} title="上一个">
                <ChevronLeft className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" onClick={() => jumpMatch(1)} title="下一个">
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Main area */}
      <div className="flex min-h-0 flex-1 gap-2">
        {showOutline && outline.length > 0 && (
          <div className="w-48 shrink-0 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
            <div className="mb-1.5 px-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              文档目录
            </div>
            {renderOutline(outline)}
          </div>
        )}
        <div className="relative flex flex-1 items-start justify-center overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[#e8e6e0] p-3 dark:bg-[#1a1917]">
          {rendering && (
            <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-1 rounded bg-black/55 px-2 py-0.5 text-[11px] text-white">
              <Loader2 className="size-3 animate-spin" />
              渲染中
            </div>
          )}
          <canvas ref={canvasRef} className="rounded-sm bg-white shadow-sm" />
        </div>
      </div>
    </div>
  );
}
