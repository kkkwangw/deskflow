import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import {
  AlertCircle,
  Bold,
  CheckSquare,
  Code,
  Code2,
  Columns,
  Download,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Library,
  List,
  ListOrdered,
  Loader2,
  Paperclip,
  Printer,
  Rows,
  Strikethrough,
  Table2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  ipc,
  type BacklinkDoc,
  type KnowledgeDocRecord,
  type KnowledgeLinkInput,
} from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useKnowledgeStore } from "@/stores/useKnowledgeStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { CalloutNode } from "./extensions/CalloutNode";
import { AttachmentNode } from "./extensions/AttachmentNode";
import { LibraryRefNode } from "./extensions/LibraryRefNode";
import { SlashCommandMenu } from "./SlashCommandMenu";

type TipTapJson = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string }[];
  content?: TipTapJson[];
};

function extractLinksFromDoc(json: TipTapJson): KnowledgeLinkInput[] {
  const out: KnowledgeLinkInput[] = [];
  const seen = new Set<string>();
  const walk = (node: TipTapJson) => {
    if (node.type === "libraryRefBlock" && node.attrs?.libraryId) {
      const targetId = String(node.attrs.libraryId);
      const key = `library:${targetId}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ targetType: "library", targetId });
      }
    }
    if (node.content) {
      for (const c of node.content) walk(c);
    }
  };
  walk(json);
  return out;
}

function inlineToMd(nodes?: TipTapJson[]): string {
  if (!nodes) return "";
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (n.type !== "text") return "";
      let t = n.text ?? "";
      for (const m of n.marks ?? []) {
        if (m.type === "code") t = `\`${t}\``;
        else if (m.type === "bold") t = `**${t}**`;
        else if (m.type === "italic") t = `*${t}*`;
        else if (m.type === "strike") t = `~~${t}~~`;
      }
      return t;
    })
    .join("");
}

function blocksToMd(nodes?: TipTapJson[], indent = ""): string {
  if (!nodes) return "";
  return nodes
    .map((n) => {
      switch (n.type) {
        case "heading":
          return `${"#".repeat(Number(n.attrs?.level ?? 1))} ${inlineToMd(n.content)}\n`;
        case "paragraph":
          return `${indent}${inlineToMd(n.content)}\n`;
        case "bulletList":
          return (n.content ?? [])
            .map((li) => `${indent}- ${blocksToMd(li.content, `${indent}  `).trimStart()}`)
            .join("");
        case "orderedList":
          return (n.content ?? [])
            .map((li, i) => `${indent}${i + 1}. ${blocksToMd(li.content, `${indent}  `).trimStart()}`)
            .join("");
        case "taskList":
          return (n.content ?? [])
            .map((ti) => {
              const mark = ti.attrs?.checked ? "[x]" : "[ ]";
              return `${indent}- ${mark} ${blocksToMd(ti.content, `${indent}  `).trimStart()}`;
            })
            .join("");
        case "blockquote":
          return blocksToMd(n.content)
            .trimEnd()
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n") + "\n";
        case "callout":
          return `> **[${String(n.attrs?.tone ?? "info").toUpperCase()}]**\n` +
            blocksToMd(n.content)
              .trimEnd()
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n") + "\n";
        case "codeBlock":
          return `\`\`\`\n${(n.content ?? []).map((c) => c.text ?? "").join("")}\n\`\`\`\n`;
        case "horizontalRule":
          return "---\n";
        case "image":
          return `![${String(n.attrs?.alt ?? "image")}](${String(n.attrs?.src ?? "")})\n`;
        case "attachmentBlock":
          return `[附件：${String(n.attrs?.name ?? "file")}](${String(n.attrs?.path ?? "")})\n`;
        case "libraryRefBlock":
          return `[资料库引用：${String(n.attrs?.libraryId ?? "")}]\n`;
        case "table": {
          const rows = n.content ?? [];
          return (
            rows
              .map((row, ri) => {
                const cells = (row.content ?? []).map((cell) =>
                  blocksToMd(cell.content).replace(/\n+/g, " ").trim()
                );
                const line = `| ${cells.join(" | ")} |`;
                if (ri === 0) {
                  return `${line}\n| ${cells.map(() => "---").join(" | ")} |`;
                }
                return line;
              })
              .join("\n") + "\n"
          );
        }
        default:
          return n.content ? blocksToMd(n.content, indent) : "";
      }
    })
    .join("\n");
}

function safeParseContent(raw: string): TipTapJson {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.type === "doc") return parsed;
  } catch {
    // fallback
  }
  return { type: "doc", content: [{ type: "paragraph" }] };
}

export function KnowledgeEditor({
  docId,
  onSelectDoc,
  onDeleted,
}: {
  docId: string;
  onSelectDoc: (id: string) => void;
  onDeleted: () => void;
}) {
  const updateDoc = useKnowledgeStore((s) => s.updateDoc);
  const softDeleteDoc = useKnowledgeStore((s) => s.softDeleteDoc);
  const libraryItems = useLibraryStore((s) => s.items);
  const projects = useProjectStore((s) => s.projects);

  const [doc, setDoc] = useState<KnowledgeDocRecord | null>(null);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState("📄");
  const [projectId, setProjectId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty">("saved");
  const [backlinks, setBacklinks] = useState<BacklinkDoc[]>([]);

  const [slashMenu, setSlashMenu] = useState<{
    open: boolean;
    query: string;
    from: number;
    to: number;
    pos: { top: number; left: number };
  }>({ open: false, query: "", from: 0, to: 0, pos: { top: 0, left: 0 } });

  const [libPickerOpen, setLibPickerOpen] = useState(false);
  const [libQuery, setLibQuery] = useState("");
  const [pendingSlashRange, setPendingSlashRange] = useState<{ from: number; to: number } | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const hydratingRef = useRef(false);
  const latestMetaRef = useRef({ title: "", icon: "📄", projectId: "" });
  latestMetaRef.current = { title, icon, projectId };

  const editor = useEditor({
    extensions: [
      StarterKit,
      TableKit.configure({ table: { resizable: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Image.configure({ inline: false }),
      Placeholder.configure({ placeholder: "输入 / 插入标题、表格、提示框、附件或资料库引用…" }),
      CalloutNode,
      AttachmentNode,
      LibraryRefNode,
    ],
    content: { type: "doc", content: [{ type: "paragraph" }] },
    editorProps: {
      attributes: {
        class: "df-prose min-h-[420px] focus:outline-none px-1 py-2",
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (hydratingRef.current) return;
      scheduleSave(ed);
      detectSlashMenu(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      if (hydratingRef.current) return;
      detectSlashMenu(ed);
    },
  });

  const flushSave = useCallback(
    async (ed: ReturnType<typeof useEditor>, overrideMeta?: { title: string; icon: string; projectId: string }) => {
      if (!ed || !docId) return;
      const meta = overrideMeta ?? latestMetaRef.current;
      const jsonObj = ed.getJSON() as TipTapJson;
      const contentJson = JSON.stringify(jsonObj);
      const plainText = ed.getText({ blockSeparator: "\n" });
      const links = extractLinksFromDoc(jsonObj);

      setSaveState("saving");
      try {
        await updateDoc({
          id: docId,
          title: meta.title.trim() || "未命名文档",
          icon: meta.icon.trim() || "📄",
          projectId: meta.projectId || null,
          contentJson,
          plainText,
          links,
        });
        setSaveState("saved");
      } catch (e) {
        toast.error(`保存失败：${e}`);
        setSaveState("dirty");
      }
    },
    [docId, updateDoc]
  );

  const scheduleSave = useCallback(
    (ed: ReturnType<typeof useEditor>, overrideMeta?: { title: string; icon: string; projectId: string }) => {
      setSaveState("dirty");
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        flushSave(ed, overrideMeta);
      }, 600);
    },
    [flushSave]
  );

  const detectSlashMenu = (ed: NonNullable<ReturnType<typeof useEditor>>) => {
    const { from, empty } = ed.state.selection;
    if (!empty) {
      setSlashMenu((s) => (s.open ? { ...s, open: false } : s));
      return;
    }
    const $from = ed.state.selection.$from;
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
    const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);
    if (!match) {
      setSlashMenu((s) => (s.open ? { ...s, open: false } : s));
      return;
    }
    const slashOffset = match[0].lastIndexOf("/");
    const slashPos = $from.start() + ($from.parentOffset - match[0].length + slashOffset);
    try {
      const coords = ed.view.coordsAtPos(from);
      setSlashMenu({
        open: true,
        query: match[1] ?? "",
        from: slashPos,
        to: from,
        pos: {
          top: Math.min(window.innerHeight - 300, coords.bottom + 6),
          left: Math.min(window.innerWidth - 280, Math.max(12, coords.left)),
        },
      });
    } catch {
      // ignore transient view errors
    }
  };

  useEffect(() => {
    if (!editor || !docId) return;
    let cancelled = false;
    setLoading(true);
    setSlashMenu((s) => ({ ...s, open: false }));

    Promise.all([ipc.kbGet(docId), ipc.kbBacklinks(docId).catch(() => [])])
      .then(([loaded, links]) => {
        if (cancelled) return;
        hydratingRef.current = true;
        setDoc(loaded);
        setTitle(loaded.title);
        setIcon(loaded.icon || "📄");
        setProjectId(loaded.projectId ?? "");
        setBacklinks(links);
        editor.commands.setContent(safeParseContent(loaded.contentJson));
        setSaveState("saved");
        window.setTimeout(() => {
          hydratingRef.current = false;
        }, 0);
      })
      .catch((e) => {
        if (!cancelled) toast.error(`加载文档失败：${e}`);
      })
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [docId, editor]);

  const insertImageFile = async (slashRange?: { from: number; to: number }) => {
    if (!editor) return;
    const picked = await ipc.pickFile("选择要插入的图片", [
      { name: "图片", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"] },
    ]);
    if (!picked) return;
    try {
      const name = picked.split(/[\\/]/).pop() || "image.png";
      const saved = await ipc.kbSaveAttachment(docId, name, picked);
      const chain = editor.chain().focus();
      if (slashRange) chain.deleteRange(slashRange);
      chain.setImage({ src: convertFileSrc(saved.path), alt: saved.name }).run();
    } catch (e) {
      toast.error(`插入图片失败：${e}`);
    }
  };

  const insertAttachmentFile = async (slashRange?: { from: number; to: number }) => {
    if (!editor) return;
    const picked = await ipc.pickFile("选择要嵌入的附件文件");
    if (!picked) return;
    try {
      const name = picked.split(/[\\/]/).pop() || "attachment";
      const saved = await ipc.kbSaveAttachment(docId, name, picked);
      const chain = editor.chain().focus();
      if (slashRange) chain.deleteRange(slashRange);
      chain
        .insertContent({
          type: "attachmentBlock",
          attrs: { path: saved.path, name: saved.name, size: saved.size },
        })
        .run();
    } catch (e) {
      toast.error(`添加附件失败：${e}`);
    }
  };

  const runSlashAction = async (id: string) => {
    if (!editor) return;
    const range = slashMenu.open ? { from: slashMenu.from, to: slashMenu.to } : undefined;
    setSlashMenu((s) => ({ ...s, open: false }));

    if (id === "image") {
      await insertImageFile(range);
      return;
    }
    if (id === "attachment") {
      await insertAttachmentFile(range);
      return;
    }
    if (id === "library") {
      setPendingSlashRange(range ?? null);
      setLibQuery("");
      setLibPickerOpen(true);
      return;
    }

    const chain = editor.chain().focus();
    if (range) chain.deleteRange(range);

    switch (id) {
      case "p":
        chain.setParagraph().run();
        break;
      case "h1":
        chain.toggleHeading({ level: 1 }).run();
        break;
      case "h2":
        chain.toggleHeading({ level: 2 }).run();
        break;
      case "h3":
        chain.toggleHeading({ level: 3 }).run();
        break;
      case "bullet":
        chain.toggleBulletList().run();
        break;
      case "ordered":
        chain.toggleOrderedList().run();
        break;
      case "task":
        chain.toggleTaskList().run();
        break;
      case "table":
        chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        break;
      case "callout-info":
      case "callout-tip":
      case "callout-warning": {
        const tone = id.replace("callout-", "");
        chain
          .insertContent({
            type: "callout",
            attrs: { tone },
            content: [{ type: "paragraph", content: [{ type: "text", text: "在此输入提示内容…" }] }],
          })
          .run();
        break;
      }
      case "code":
        chain.toggleCodeBlock().run();
        break;
      case "hr":
        chain.setHorizontalRule().run();
        break;
    }
  };

  const insertLibraryRef = (libraryId: string) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (pendingSlashRange) {
      chain.deleteRange(pendingSlashRange);
      setPendingSlashRange(null);
    }
    chain.insertContent({ type: "libraryRefBlock", attrs: { libraryId } }).run();
    setLibPickerOpen(false);
  };

  const handleExportMd = async () => {
    if (!editor) return;
    const md = `# ${title || "未命名文档"}\n\n${blocksToMd((editor.getJSON() as TipTapJson).content)}`;
    const safeName = (title || "document").replace(/[\\/:*?"<>|]/g, "_");
    const dest = await ipc.pickSaveFile("导出 Markdown", `${safeName}.md`, [
      { name: "Markdown", extensions: ["md"] },
    ]);
    if (!dest) return;
    try {
      const bytes = new TextEncoder().encode(md);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      await ipc.fsWriteBytes(dest, btoa(binary));
      toast.success("已导出 Markdown");
    } catch (e) {
      toast.error(`导出失败：${e}`);
    }
  };

  if (loading || !doc) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin" />
        <span>正在打开文档…</span>
      </div>
    );
  }

  const inTable = editor?.isActive("table") ?? false;
  const filteredLib = libraryItems.filter((it) => {
    const q = libQuery.trim().toLowerCase();
    if (!q) return true;
    return it.title.toLowerCase().includes(q) || it.code.toLowerCase().includes(q);
  });

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* Toolbar */}
      <div
        data-no-print="true"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {editor && (
            <>
              <Button size="icon" variant={editor.isActive("heading", { level: 1 }) ? "subtle" : "ghost"} title="一级标题" onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
                <Heading1 className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("heading", { level: 2 }) ? "subtle" : "ghost"} title="二级标题" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
                <Heading2 className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("heading", { level: 3 }) ? "subtle" : "ghost"} title="三级标题" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
                <Heading3 className="size-3.5" />
              </Button>
              <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
              <Button size="icon" variant={editor.isActive("bold") ? "subtle" : "ghost"} title="加粗" onClick={() => editor.chain().focus().toggleBold().run()}>
                <Bold className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("italic") ? "subtle" : "ghost"} title="斜体" onClick={() => editor.chain().focus().toggleItalic().run()}>
                <Italic className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("strike") ? "subtle" : "ghost"} title="删除线" onClick={() => editor.chain().focus().toggleStrike().run()}>
                <Strikethrough className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("code") ? "subtle" : "ghost"} title="行内代码" onClick={() => editor.chain().focus().toggleCode().run()}>
                <Code className="size-3.5" />
              </Button>
              <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
              <Button size="icon" variant={editor.isActive("bulletList") ? "subtle" : "ghost"} title="无序列表" onClick={() => editor.chain().focus().toggleBulletList().run()}>
                <List className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("orderedList") ? "subtle" : "ghost"} title="有序列表" onClick={() => editor.chain().focus().toggleOrderedList().run()}>
                <ListOrdered className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("taskList") ? "subtle" : "ghost"} title="任务清单" onClick={() => editor.chain().focus().toggleTaskList().run()}>
                <CheckSquare className="size-3.5" />
              </Button>
              <Button size="icon" variant={editor.isActive("codeBlock") ? "subtle" : "ghost"} title="代码块" onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
                <Code2 className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="插入提示框"
                onClick={() =>
                  editor
                    .chain()
                    .focus()
                    .insertContent({
                      type: "callout",
                      attrs: { tone: "info" },
                      content: [{ type: "paragraph", content: [{ type: "text", text: "提示说明…" }] }],
                    })
                    .run()
                }
              >
                <AlertCircle className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="插入表格 3×3"
                onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              >
                <Table2 className="size-3.5" />
              </Button>
              {inTable && (
                <>
                  <Button size="sm" variant="outline" className="h-6 px-1.5 text-[10.5px]" onClick={() => editor.chain().focus().addRowAfter().run()}>
                    <Rows className="size-3" /> +行
                  </Button>
                  <Button size="sm" variant="outline" className="h-6 px-1.5 text-[10.5px]" onClick={() => editor.chain().focus().addColumnAfter().run()}>
                    <Columns className="size-3" /> +列
                  </Button>
                  <Button size="sm" variant="outline" className="h-6 px-1.5 text-[10.5px] text-red-500" onClick={() => editor.chain().focus().deleteTable().run()}>
                    删表
                  </Button>
                </>
              )}
              <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
              <Button size="icon" variant="ghost" title="插入图片" onClick={() => insertImageFile()}>
                <ImageIcon className="size-3.5" />
              </Button>
              <Button size="icon" variant="ghost" title="插入附件" onClick={() => insertAttachmentFile()}>
                <Paperclip className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="引用资料库"
                onClick={() => {
                  setPendingSlashRange(null);
                  setLibQuery("");
                  setLibPickerOpen(true);
                }}
              >
                <Library className="size-3.5" />
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)]">
            {saveState === "saving" ? "保存中…" : saveState === "dirty" ? "待保存" : "已自动保存"}
          </span>
          <Button size="sm" variant="ghost" onClick={handleExportMd} title="导出 Markdown">
            <Download className="size-3.5" />
            MD
          </Button>
          <Button size="sm" variant="ghost" onClick={() => window.print()} title="打印或另存为 PDF">
            <Printer className="size-3.5" />
            PDF
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title="移入回收站"
            onClick={async () => {
              await softDeleteDoc(docId);
              toast.success("已移入回收站");
              onDeleted();
            }}
          >
            <Trash2 className="size-3.5 text-[var(--text-muted)] hover:text-red-500" />
          </Button>
        </div>
      </div>

      {/* Document body (printable) */}
      <div data-print-root="true" className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex items-center gap-2">
            <input
              value={icon}
              onChange={(e) => {
                const v = e.target.value;
                setIcon(v);
                scheduleSave(editor, { title, icon: v, projectId });
              }}
              className="w-9 rounded-md bg-transparent text-center text-2xl hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-muted)] focus:outline-none"
              title="文档图标"
            />
            <input
              value={title}
              onChange={(e) => {
                const v = e.target.value;
                setTitle(v);
                scheduleSave(editor, { title: v, icon, projectId });
              }}
              placeholder="输入文档标题…"
              className="min-w-0 flex-1 bg-transparent text-2xl font-bold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <div data-no-print="true" className="mb-5 flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3 text-xs">
            <span className="text-[var(--text-muted)]">归属项目：</span>
            <select
              value={projectId}
              onChange={(e) => {
                const v = e.target.value;
                setProjectId(v);
                scheduleSave(editor, { title, icon, projectId: v });
              }}
              className="h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs outline-none"
            >
              <option value="">全局知识库</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="ml-auto text-[11px] text-[var(--text-muted)]">
              输入 <kbd className="rounded bg-[var(--bg-muted)] px-1 font-mono">/</kbd> 快速插入内容块
            </span>
          </div>

          <EditorContent editor={editor} />

          {/* Backlinks panel */}
          {backlinks.length > 0 && (
            <div data-no-print="true" className="mt-10 border-t border-[var(--border-subtle)] pt-4">
              <div className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">
                反向链接 ({backlinks.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {backlinks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectDoc(b.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs hover:border-[var(--accent)] cursor-pointer"
                  >
                    <span>{b.icon || "📄"}</span>
                    <span>{b.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Slash Command popup */}
      {editor && slashMenu.open && (
        <SlashCommandMenu
          editor={editor}
          position={slashMenu.pos}
          query={slashMenu.query}
          onClose={() => setSlashMenu((s) => ({ ...s, open: false }))}
          onAction={runSlashAction}
        />
      )}

      {/* Library Ref picker dialog */}
      <Dialog
        open={libPickerOpen}
        onClose={() => {
          setLibPickerOpen(false);
          setPendingSlashRange(null);
        }}
        title="插入资料库引用"
      >
        <div className="flex flex-col gap-3">
          <Input
            value={libQuery}
            onChange={(e) => setLibQuery(e.target.value)}
            placeholder="搜索资料标题或编号…"
          />
          <div className="max-h-64 overflow-y-auto flex flex-col gap-1">
            {filteredLib.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">暂无匹配的资料库条目</p>
            ) : (
              filteredLib.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => insertLibraryRef(it.id)}
                  className={cn(
                    "flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-left text-xs hover:border-[var(--accent)] cursor-pointer"
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{it.title}</div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {it.category}
                      {it.code ? ` · ${it.code}` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px]">
                    {it.status === "current" ? "现行" : it.status === "replaced" ? "已替代" : "已归档"}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
