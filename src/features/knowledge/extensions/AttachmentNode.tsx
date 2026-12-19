import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ExternalLink, Eye, FolderSearch, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ipc } from "@/lib/ipc";
import { formatBytes } from "@/lib/format";
import { useUiStore } from "@/stores/useUiStore";
import { FileTypeIcon } from "@/components/FileTypeIcon";

function extOf(name: string) {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function AttachmentView({ node, deleteNode, selected }: NodeViewProps) {
  const setPreviewTarget = useUiStore((s) => s.setPreviewTarget);
  const path = String(node.attrs.path ?? "");
  const name = String(node.attrs.name ?? path.split(/[\\/]/).pop() ?? "附件");
  const size = Number(node.attrs.size ?? 0);
  const ext = extOf(name);

  return (
    <NodeViewWrapper
      as="div"
      contentEditable={false}
      className={`my-2 flex items-center justify-between gap-3 rounded-xl border bg-[var(--bg-canvas)] px-3 py-2 select-none ${
        selected ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/30" : "border-[var(--border-subtle)]"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <FileTypeIcon ext={ext} className="size-5 shrink-0" />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">{name}</div>
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {size > 0 ? formatBytes(size) : "本地附件"}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1" data-no-print="true">
        <button
          type="button"
          onClick={() =>
            setPreviewTarget({ name, path, isDir: false, size, modified: null, ext })
          }
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
          title="预览"
        >
          <Eye className="size-3.5" />
          预览
        </button>
        <button
          type="button"
          onClick={() => ipc.fsOpen(path).catch((e) => toast.error(String(e)))}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          title="系统默认打开"
        >
          <ExternalLink className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => ipc.fsReveal(path).catch((e) => toast.error(String(e)))}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          title="在文件夹中定位"
        >
          <FolderSearch className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={deleteNode}
          className="flex size-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          title="移除附件卡片"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const AttachmentNode = Node.create({
  name: "attachmentBlock",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      path: { default: "" },
      name: { default: "" },
      size: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-attachment-block="true"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-attachment-block": "true" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(AttachmentView);
  },
});
