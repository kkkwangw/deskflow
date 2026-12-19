import { useEffect, useState } from "react";
import JSZip from "jszip";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { ipc } from "@/lib/ipc";
import { Button } from "@/components/ui/Button";

interface SlideData {
  index: number;
  paragraphs: string[];
  tables: string[][][];
  images: string[];
}

function getLocalText(node: Element): string {
  const texts = Array.from(node.getElementsByTagName("a:t"));
  return texts.map((t) => t.textContent ?? "").join("").trim();
}

export function PptxPreviewer({ path }: { path: string }) {
  const [slides, setSlides] = useState<SlideData[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const blobUrls: string[] = [];
    setLoading(true);
    setError(null);
    setSlides([]);
    setActive(0);

    ipc
      .fsReadBytes(path)
      .then(async (buf) => {
        if (cancelled) return;
        const zip = await JSZip.loadAsync(buf);
        const slideFiles = Object.keys(zip.files)
          .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
          .sort((a, b) => {
            const na = Number(/slide(\d+)/i.exec(a)?.[1] ?? 0);
            const nb = Number(/slide(\d+)/i.exec(b)?.[1] ?? 0);
            return na - nb;
          });

        const parser = new DOMParser();
        const parsedSlides: SlideData[] = [];

        for (let i = 0; i < slideFiles.length; i++) {
          const sf = slideFiles[i];
          const xmlText = await zip.file(sf)!.async("text");
          const doc = parser.parseFromString(xmlText, "application/xml");

          // Paragraphs (outside tables)
          const paragraphs: string[] = [];
          const spElements = Array.from(doc.getElementsByTagName("p:sp"));
          for (const sp of spElements) {
            const ps = Array.from(sp.getElementsByTagName("a:p"));
            for (const p of ps) {
              const txt = getLocalText(p);
              if (txt) paragraphs.push(txt);
            }
          }

          // Tables
          const tables: string[][][] = [];
          const tblElements = Array.from(doc.getElementsByTagName("a:tbl"));
          for (const tbl of tblElements) {
            const rows = Array.from(tbl.getElementsByTagName("a:tr")).map((tr) =>
              Array.from(tr.getElementsByTagName("a:tc")).map((tc) => getLocalText(tc))
            );
            if (rows.length > 0) tables.push(rows);
          }

          // Images via slide _rels
          const images: string[] = [];
          const baseName = sf.split("/").pop()!;
          const relsPath = `ppt/slides/_rels/${baseName}.rels`;
          const relsFile = zip.file(relsPath);
          if (relsFile) {
            const relsXml = await relsFile.async("text");
            const rdoc = parser.parseFromString(relsXml, "application/xml");
            const rels = Array.from(rdoc.getElementsByTagName("Relationship"));
            for (const rel of rels) {
              const type = rel.getAttribute("Type") ?? "";
              const target = rel.getAttribute("Target") ?? "";
              if (!type.endsWith("/image") || !target) continue;
              const norm = target.startsWith("/")
                ? target.slice(1)
                : target.replace(/^\.\.\//, "ppt/");
              const imgFile = zip.file(norm);
              if (imgFile) {
                const blob = await imgFile.async("blob");
                const url = URL.createObjectURL(blob);
                blobUrls.push(url);
                images.push(url);
              }
            }
          }

          parsedSlides.push({
            index: i + 1,
            paragraphs,
            tables,
            images,
          });
        }

        if (!cancelled) setSlides(parsedSlides);
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
      for (const u of blobUrls) URL.revokeObjectURL(u);
    };
  }, [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (slides.length === 0) return;
      if (e.key === "ArrowRight") setActive((a) => Math.min(slides.length - 1, a + 1));
      if (e.key === "ArrowLeft") setActive((a) => Math.max(0, a - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slides.length]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在解析演示文稿…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
        PPTX 解析失败：{error}
      </div>
    );
  }
  if (slides.length === 0) {
    return <div className="py-8 text-center text-xs text-[var(--text-muted)]">未解析到幻灯片内容</div>;
  }

  const cur = slides[active];

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="flex items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5 text-xs">
        <Button
          size="icon"
          variant="ghost"
          disabled={active === 0}
          onClick={() => setActive((a) => Math.max(0, a - 1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="tabular-nums font-medium">
          幻灯片 {cur.index} / {slides.length}
        </span>
        <Button
          size="icon"
          variant="ghost"
          disabled={active >= slides.length - 1}
          onClick={() => setActive((a) => Math.min(slides.length - 1, a + 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>

      {/* Slide Stage */}
      <div className="flex-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
        <div className="min-h-[280px] rounded-xl border border-[var(--border-strong)] bg-white p-5 text-[#272623] shadow-sm">
          {cur.paragraphs.length > 0 && (
            <div className="flex flex-col gap-2">
              {cur.paragraphs.map((p, i) => (
                <p
                  key={i}
                  className={
                    i === 0
                      ? "text-base font-bold text-[#1f1e1b] border-b border-zinc-200 pb-2"
                      : "text-[13px] leading-relaxed text-[#37352f]"
                  }
                >
                  {p}
                </p>
              ))}
            </div>
          )}

          {cur.tables.map((tbl, ti) => (
            <div key={ti} className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse border border-zinc-300 text-xs">
                <tbody>
                  {tbl.map((row, ri) => (
                    <tr key={ri} className={ri === 0 ? "bg-zinc-100 font-medium" : ""}>
                      {row.map((cell, ci) => (
                        <td key={ci} className="border border-zinc-300 px-2 py-1">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {cur.images.length > 0 && (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {cur.images.map((src, ii) => (
                <img
                  key={ii}
                  src={src}
                  alt={`slide-${cur.index}-img-${ii}`}
                  className="max-h-60 w-full rounded border border-zinc-200 object-contain"
                />
              ))}
            </div>
          )}

          {cur.paragraphs.length === 0 &&
            cur.tables.length === 0 &&
            cur.images.length === 0 && (
              <div className="flex h-40 items-center justify-center text-xs text-zinc-400">
                （此页仅含矢量图形或为空白页）
              </div>
            )}
        </div>
      </div>

      {/* Thumbnail strip */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {slides.map((s, idx) => (
          <button
            key={s.index}
            type="button"
            onClick={() => setActive(idx)}
            className={`w-20 shrink-0 rounded-md border px-2 py-1.5 text-left text-[10.5px] cursor-pointer ${
              idx === active
                ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium"
                : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <div className="font-mono">#{s.index}</div>
            <div className="truncate">{s.paragraphs[0] ?? "幻灯片"}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
