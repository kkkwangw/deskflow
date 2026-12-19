import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { ipc, type KnowledgeDocSummary } from "@/lib/ipc";
import {
  encodeUtf8Base64,
  markdownToTipTapDoc,
  tiptapDocToMarkdown,
  type TipTapJson,
} from "@/lib/fsHelpers";
import { cn } from "@/lib/utils";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { KnowledgeEditor } from "@/features/knowledge/KnowledgeEditor";

export function KnowledgePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { docs, createDoc } = useKnowledgeStore();
  const projects = useProjectStore((s) => s.projects);

  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get("doc"));
  const [projectFilter, setProjectFilter] = useState<string>(searchParams.get("project") ?? "all");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const p = searchParams.get("project");
    if (p) setProjectFilter(p);
    const d = searchParams.get("doc");
    if (d) setSelectedId(d);
  }, [searchParams]);

  const selectDoc = (id: string | null) => {
    setSelectedId(id);
    if (id) {
      const next = new URLSearchParams(searchParams);
      next.set("doc", id);
      setSearchParams(next, { replace: true });
    }
  };

  const filteredDocs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (projectFilter !== "all") {
        if (projectFilter === "global" && d.projectId) return false;
        if (projectFilter !== "global" && d.projectId !== projectFilter) return false;
      }
      if (q && !d.title.toLowerCase().includes(q) && !d.plainText.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [docs, projectFilter, query]);

  const docIdsSet = useMemo(() => new Set(filteredDocs.map((d) => d.id)), [filteredDocs]);

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, KnowledgeDocSummary[]>();
    for (const d of filteredDocs) {
      const parentKey = d.parentId && docIdsSet.has(d.parentId) ? d.parentId : null;
      const list = map.get(parentKey) ?? [];
      list.push(d);
      map.set(parentKey, list);
    }
    return map;
  }, [filteredDocs, docIdsSet]);

  const handleCreate = async (parentId?: string) => {
    try {
      const pid =
        projectFilter !== "all" && projectFilter !== "global" ? projectFilter : null;
      const created = await createDoc({
        projectId: pid,
        parentId: parentId ?? null,
        title: parentId ? "新建子文档" : "未命名文档",
        icon: "📄",
      });
      if (parentId) {
        setCollapsed((c) => ({ ...c, [parentId]: false }));
      }
      selectDoc(created.id);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleImportMarkdown = async () => {
    const paths = await ipc.pickFiles("导入 Markdown / 文本文件到知识库", [
      { name: "Markdown / 文本", extensions: ["md", "markdown", "txt"] },
    ]);
    if (paths.length === 0) return;

    const pid =
      projectFilter !== "all" && projectFilter !== "global" ? projectFilter : null;
    setBusy(true);
    let firstId: string | null = null;
    let count = 0;
    try {
      for (const p of paths) {
        const res = await ipc.fsReadText(p, 2 * 1024 * 1024);
        const fileName = p.split(/[\\/]/).pop() || "导入文档.md";
        const docTitle = fileName.replace(/\.(md|markdown|txt)$/i, "") || "导入文档";
        const docJson = markdownToTipTapDoc(res.content);
        const created = await createDoc({
          projectId: pid,
          title: docTitle,
          icon: "📘",
          contentJson: JSON.stringify(docJson),
          plainText: res.content,
        });
        if (!firstId) firstId = created.id;
        count++;
      }
      if (firstId) selectDoc(firstId);
      toast.success(`已成功导入 ${count} 篇文档`);
    } catch (e) {
      toast.error(`导入失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBatchExport = async () => {
    if (filteredDocs.length === 0) {
      toast.info("当前列表中没有可导出的文档");
      return;
    }
    const dir = await ipc.pickDirectory("选择批量导出 Markdown 的目标目录");
    if (!dir) return;
    const sep = dir.includes("\\") ? "\\" : "/";
    setBusy(true);
    let count = 0;
    try {
      for (const summary of filteredDocs) {
        const full = await ipc.kbGet(summary.id);
        let parsed: TipTapJson = { type: "doc", content: [{ type: "paragraph" }] };
        try {
          parsed = JSON.parse(full.contentJson) as TipTapJson;
        } catch {
          // keep empty doc
        }
        const md = tiptapDocToMarkdown(full.title, parsed);
        const safe = (full.title || "document").replace(/[\\/:*?"<>|]/g, "_");
        const dest = `${dir.replace(/[\\/]+$/, "")}${sep}${safe}.md`;
        await ipc.fsWriteBytes(dest, encodeUtf8Base64(md));
        count++;
      }
      toast.success(`已批量导出 ${count} 篇 Markdown 文档`);
    } catch (e) {
      toast.error(`批量导出失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const renderTree = (parentId: string | null, depth = 0) => {
    const list = childrenMap.get(parentId) ?? [];
    return list.map((d) => {
      const kids = childrenMap.get(d.id) ?? [];
      const isCollapsed = collapsed[d.id] ?? false;
      return (
        <div key={d.id}>
          <div
            style={{ paddingLeft: 6 + depth * 14 }}
            className={cn(
              "group flex h-8 items-center gap-1 rounded-lg pr-1.5 text-xs transition-colors cursor-pointer",
              selectedId === d.id
                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            )}
            onClick={() => selectDoc(d.id)}
          >
            {kids.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsed((c) => ({ ...c, [d.id]: !isCollapsed }));
                }}
                className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-active)] cursor-pointer"
              >
                {isCollapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
              </button>
            ) : (
              <span className="size-4 shrink-0" />
            )}
            <span className="shrink-0 text-[13px]">{d.icon || "📄"}</span>
            <span className="min-w-0 flex-1 truncate">{d.title}</span>
            <button
              type="button"
              title="新建子文档"
              onClick={(e) => {
                e.stopPropagation();
                handleCreate(d.id);
              }}
              className="hidden size-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] group-hover:flex cursor-pointer"
            >
              <FilePlus2 className="size-3" />
            </button>
          </div>
          {kids.length > 0 && !isCollapsed && renderTree(d.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Doc tree sidebar */}
      <aside
        data-no-print="true"
        className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
      >
        <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] p-3">
          <div className="flex items-center justify-between">
            <h1 className="text-[14.5px] font-semibold">知识库</h1>
            <Button size="sm" variant="primary" className="h-7 px-2 text-xs" onClick={() => handleCreate()}>
              <Plus className="size-3.5" />
              新建
            </Button>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              className="h-7 flex-1 text-[11px]"
              onClick={handleImportMarkdown}
              title="导入本地 Markdown 或 TXT 文件"
            >
              <Upload className="size-3" />
              导入 MD
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              className="h-7 flex-1 text-[11px]"
              onClick={handleBatchExport}
              title="批量导出当前筛选文档为 Markdown"
            >
              <Download className="size-3" />
              批量导出
            </Button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文档…"
              className="h-7 pl-7 text-xs"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs outline-none"
          >
            <option value="all">全部文档</option>
            <option value="global">仅全局文档</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {filteredDocs.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-[var(--text-muted)]">
              暂无文档，点击上方「新建」或「导入 MD」开始
            </p>
          ) : (
            renderTree(null)
          )}
        </div>
      </aside>

      {/* Editor area */}
      <div className="min-w-0 flex-1 overflow-hidden bg-[var(--bg-surface)]">
        {selectedId ? (
          <KnowledgeEditor
            docId={selectedId}
            onSelectDoc={(id) => selectDoc(id)}
            onDeleted={() => selectDoc(null)}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
            <BookOpen className="size-11 opacity-30" />
            <p className="text-sm">选择左侧文档，或新建一篇富文本知识库文档</p>
            <div className="flex items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => handleCreate()}>
                <Plus className="size-3.5" />
                新建文档
              </Button>
              <Button variant="outline" size="sm" onClick={handleImportMarkdown}>
                <Upload className="size-3.5" />
                导入 Markdown
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
