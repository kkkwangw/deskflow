import { ipc, type FsEntry } from "./ipc";

export type TipTapJson = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string }[];
  content?: TipTapJson[];
};

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(binary);
}

export async function collectRelativeFolderTree(
  rootDir: string,
  maxDepth = 3,
  maxDirs = 200
): Promise<string[]> {
  const out: string[] = [];

  const walk = async (dir: string, relPrefix: string, depth: number) => {
    if (depth >= maxDepth || out.length >= maxDirs) return;
    let entries: FsEntry[] = [];
    try {
      entries = await ipc.fsListDir(dir, false);
    } catch {
      return;
    }
    const subdirs = entries.filter((e) => e.isDir && !e.name.startsWith("."));
    for (const d of subdirs) {
      if (out.length >= maxDirs) break;
      const rel = relPrefix ? `${relPrefix}/${d.name}` : d.name;
      out.push(rel);
      await walk(d.path, rel, depth + 1);
    }
  };

  await walk(rootDir, "", 0);
  return out;
}

export async function collectFilesRecursive(
  rootDir: string,
  isHidden?: (name: string, ext: string, isHidden: boolean) => boolean,
  maxDepth = 2,
  maxFiles = 150
): Promise<FsEntry[]> {
  const out: FsEntry[] = [];

  const walk = async (dir: string, depth: number) => {
    if (depth > maxDepth || out.length >= maxFiles) return;
    let entries: FsEntry[] = [];
    try {
      entries = await ipc.fsListDir(dir, true);
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= maxFiles) break;
      if (isHidden ? isHidden(e.name, e.ext, e.isHidden) : e.isHidden) continue;
      if (e.isDir) {
        if (depth < maxDepth) await walk(e.path, depth + 1);
      } else {
        out.push(e);
      }
    }
  };

  await walk(rootDir, 0);
  return out;
}

function parseInlineMarkdown(text: string): TipTapJson[] {
  const nodes: TipTapJson[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push({ type: "text", text: text.slice(last, m.index) });
    }
    const token = m[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push({ type: "text", text: token.slice(2, -2), marks: [{ type: "bold" }] });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push({ type: "text", text: token.slice(1, -1), marks: [{ type: "italic" }] });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push({ type: "text", text: token.slice(1, -1), marks: [{ type: "code" }] });
    }
    last = m.index + token.length;
  }
  if (last < text.length) {
    nodes.push({ type: "text", text: text.slice(last) });
  }
  return nodes;
}

export function markdownToTipTapDoc(md: string): TipTapJson {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const content: TipTapJson[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      content.push({
        type: "codeBlock",
        content: codeLines.length ? [{ type: "text", text: codeLines.join("\n") }] : [],
      });
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim()) || /^\*\*\*+$/.test(line.trim())) {
      content.push({ type: "horizontalRule" });
      i++;
      continue;
    }

    // Headings
    const hMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (hMatch) {
      content.push({
        type: "heading",
        attrs: { level: hMatch[1].length },
        content: hMatch[2] ? parseInlineMarkdown(hMatch[2]) : [],
      });
      i++;
      continue;
    }

    // Task list
    if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(line)) {
      const items: TipTapJson[] = [];
      while (i < lines.length) {
        const tm = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]);
        if (!tm) break;
        items.push({
          type: "taskItem",
          attrs: { checked: tm[1].toLowerCase() === "x" },
          content: [{ type: "paragraph", content: parseInlineMarkdown(tm[2]) }],
        });
        i++;
      }
      content.push({ type: "taskList", content: items });
      continue;
    }

    // Bullet list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: TipTapJson[] = [];
      while (i < lines.length) {
        const bm = /^\s*[-*]\s+(.*)$/.exec(lines[i]);
        if (!bm || /^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i])) break;
        items.push({
          type: "listItem",
          content: [{ type: "paragraph", content: parseInlineMarkdown(bm[1]) }],
        });
        i++;
      }
      content.push({ type: "bulletList", content: items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: TipTapJson[] = [];
      while (i < lines.length) {
        const om = /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!om) break;
        items.push({
          type: "listItem",
          content: [{ type: "paragraph", content: parseInlineMarkdown(om[1]) }],
        });
        i++;
      }
      content.push({ type: "orderedList", content: items });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      content.push({
        type: "blockquote",
        content: quoteLines.map((ql) => ({
          type: "paragraph",
          content: ql ? parseInlineMarkdown(ql) : [],
        })),
      });
      continue;
    }

    // Blank line -> skip if followed by more blocks, else keep spacing tidy
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph
    content.push({
      type: "paragraph",
      content: parseInlineMarkdown(line),
    });
    i++;
  }

  return {
    type: "doc",
    content: content.length ? content : [{ type: "paragraph" }],
  };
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
            .map((li, idx) => `${indent}${idx + 1}. ${blocksToMd(li.content, `${indent}  `).trimStart()}`)
            .join("");
        case "taskList":
          return (n.content ?? [])
            .map((ti) => {
              const mark = ti.attrs?.checked ? "[x]" : "[ ]";
              return `${indent}- ${mark} ${blocksToMd(ti.content, `${indent}  `).trimStart()}`;
            })
            .join("");
        case "blockquote":
          return (
            blocksToMd(n.content)
              .trimEnd()
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n") + "\n"
          );
        case "callout":
          return (
            `> **[${String(n.attrs?.tone ?? "info").toUpperCase()}]**\n` +
            blocksToMd(n.content)
              .trimEnd()
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n") +
            "\n"
          );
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

export function tiptapDocToMarkdown(title: string, json: TipTapJson): string {
  return `# ${title || "未命名文档"}\n\n${blocksToMd(json.content)}`;
}
