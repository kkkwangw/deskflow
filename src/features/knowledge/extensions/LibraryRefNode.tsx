import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useNavigate } from "react-router-dom";
import { Eye, Library, Trash2 } from "lucide-react";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useUiStore } from "@/stores/useUiStore";

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  current: { label: "现行", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  replaced: { label: "已替代", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  archived: { label: "已归档", cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300" },
};

function extOf(p: string) {
  const name = p.split(/[\\/]/).pop() || p;
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function LibraryRefView({ node, deleteNode, selected }: NodeViewProps) {
  const navigate = useNavigate();
  const libraryId = String(node.attrs.libraryId ?? "");
  const item = useLibraryStore((s) => s.items.find((i) => i.id === libraryId));
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);

  const badge = item ? STATUS_BADGE[item.status] ?? STATUS_BADGE.current : null;

  return (
    <NodeViewWrapper
      as="div"
      contentEditable={false}
      className={`my-2 flex items-center justify-between gap-3 rounded-xl border bg-[var(--bg-canvas)] px-3 py-2 select-none ${
        selected ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/30" : "border-[var(--border-subtle)]"
      }`}
    >
      <button
        type="button"
        onClick={() => navigate(`/library?item=${libraryId}`)}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
      >
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
          <Library className="size-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
              {item ? item.title : "已删除或未找到的资料库引用"}
            </span>
            {badge && (
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                {badge.label}
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {item ? `${item.category}${item.code ? ` · ${item.code}` : ""}` : libraryId}
          </div>
        </div>
      </button>
      <div className="flex shrink-0 items-center gap-1" data-no-print="true">
        {item?.filePath && (
          <button
            type="button"
            onClick={() =>
              setPreviewTarget({
                name: item.filePath.split(/[\\/]/).pop() || item.title,
                path: item.filePath,
                isDir: false,
                size: 0,
                modified: null,
                ext: extOf(item.filePath),
              })
            }
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
            title="预览资料文件"
          >
            <Eye className="size-3.5" />
            预览
          </button>
        )}
        <button
          type="button"
          onClick={deleteNode}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="移除引用"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const LibraryRefNode = Node.create({
  name: "libraryRefBlock",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      libraryId: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-library-ref-block="true"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-library-ref-block": "true" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(LibraryRefView);
  },
});
