export type FileCategory =
  | "word"
  | "excel"
  | "ppt"
  | "pdf"
  | "image"
  | "archive"
  | "video"
  | "audio"
  | "markdown"
  | "text"
  | "other";

export interface FileTypeMeta {
  category: FileCategory;
  label: string;
  color: string;
  phase2BuiltIn?: boolean;
}

const EXT_MAP: Record<string, FileCategory> = {};

const register = (cat: FileCategory, exts: string) => {
  for (const ext of exts.split(" ")) {
    EXT_MAP[ext] = cat;
  }
};

register("word", "doc docx docm dot dotx wps rtf");
register("excel", "xls xlsx xlsm xlsb csv et");
register("ppt", "ppt pptx dps");
register("pdf", "pdf");
register("image", "jpg jpeg png gif bmp webp svg heic heif ico");
register("archive", "zip rar 7z tar gz tgz bz2 xz");
register("video", "mp4 mov avi mkv wmv flv m4v webm mpg mpeg");
register("audio", "mp3 wav flac aac ogg m4a wma");
register("markdown", "md markdown mdx");
register(
  "text",
  "txt log ini conf cfg toml yaml yml json xml sql html css js jsx ts tsx rs py sh bat ps1 env gitignore"
);

const META: Record<FileCategory, FileTypeMeta> = {
  word: { category: "word", label: "Word", color: "#2b579a", phase2BuiltIn: true },
  excel: { category: "excel", label: "表格", color: "#217346", phase2BuiltIn: true },
  ppt: { category: "ppt", label: "PPT", color: "#c43e1c", phase2BuiltIn: true },
  pdf: { category: "pdf", label: "PDF", color: "#d93025", phase2BuiltIn: true },
  image: { category: "image", label: "图片", color: "#7c3aed" },
  archive: { category: "archive", label: "压缩包", color: "#64748b", phase2BuiltIn: true },
  video: { category: "video", label: "视频", color: "#db2777", phase2BuiltIn: true },
  audio: { category: "audio", label: "音频", color: "#0284c7", phase2BuiltIn: true },
  markdown: { category: "markdown", label: "Markdown", color: "#0f766e" },
  text: { category: "text", label: "文本", color: "#52525b" },
  other: { category: "other", label: "文件", color: "#71717a" },
};

export function classifyExt(ext: string): FileCategory {
  return EXT_MAP[ext.toLowerCase().replace(/^\./, "")] ?? "other";
}

export function getFileTypeMeta(ext: string): FileTypeMeta {
  return META[classifyExt(ext)];
}
