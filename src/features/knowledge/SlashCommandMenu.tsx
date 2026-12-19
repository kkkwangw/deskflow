import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";
import {
  AlertCircle,
  CheckSquare,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Library,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Table2,
  Type,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface SlashCommandItem {
  id: string;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { id: "p", label: "正文段落", desc: "普通文本段落", icon: Type, keywords: "paragraph text zhengwen" },
  { id: "h1", label: "一级标题", desc: "章节主标题", icon: Heading1, keywords: "h1 heading title" },
  { id: "h2", label: "二级标题", desc: "小节标题", icon: Heading2, keywords: "h2 heading" },
  { id: "h3", label: "三级标题", desc: "子标题", icon: Heading3, keywords: "h3 heading" },
  { id: "bullet", label: "无序列表", desc: "项目符号列表", icon: List, keywords: "ul bullet list" },
  { id: "ordered", label: "有序列表", desc: "编号列表", icon: ListOrdered, keywords: "ol ordered number" },
  { id: "task", label: "任务清单", desc: "可勾选待办块", icon: CheckSquare, keywords: "todo task check" },
  { id: "table", label: "表格 3×3", desc: "插入带表头的表格", icon: Table2, keywords: "table grid biaoge" },
  { id: "callout-info", label: "提示框（信息）", desc: "蓝色说明 Callout", icon: AlertCircle, keywords: "callout info note" },
  { id: "callout-tip", label: "提示框（建议）", desc: "绿色最佳实践 Callout", icon: AlertCircle, keywords: "callout tip success" },
  { id: "callout-warning", label: "提示框（注意）", desc: "橙色警告 Callout", icon: AlertCircle, keywords: "callout warning alert" },
  { id: "code", label: "代码块", desc: "等宽代码片段", icon: Code2, keywords: "code pre" },
  { id: "hr", label: "分割线", desc: "水平分隔线", icon: Minus, keywords: "hr divider line" },
  { id: "image", label: "插入本地图片", desc: "复制图片到文档附件并内嵌", icon: ImageIcon, keywords: "image img pic tupian" },
  { id: "attachment", label: "插入文件附件", desc: "以卡片形式嵌入本地文件", icon: Paperclip, keywords: "file attachment fujian" },
  { id: "library", label: "引用资料库条目", desc: "插入带状态徽标的资料引用", icon: Library, keywords: "library ref ziliaoku" },
];

export function SlashCommandMenu({
  editor,
  position,
  query,
  onClose,
  onAction,
}: {
  editor: Editor;
  position: { top: number; left: number };
  query: string;
  onClose: () => void;
  onAction: (id: string) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);

  const filtered = SLASH_COMMANDS.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.keywords.includes(q)
    );
  });

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = filtered[selectedIdx];
        if (item) onAction(item.id);
        else onClose();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editor, filtered, selectedIdx, onAction, onClose]);

  if (filtered.length === 0) return null;

  return (
    <div
      data-no-print="true"
      style={{ top: position.top, left: position.left }}
      className="fixed z-50 max-h-72 w-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xl"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--text-muted)]">
        插入内容块
      </div>
      {filtered.map((item, idx) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onAction(item.id)}
            onMouseEnter={() => setSelectedIdx(idx)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left cursor-pointer",
              idx === selectedIdx ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "hover:bg-[var(--bg-hover)]"
            )}
          >
            <Icon className="size-4 shrink-0 opacity-80" />
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">{item.label}</div>
              <div className="truncate text-[10.5px] text-[var(--text-muted)]">{item.desc}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
