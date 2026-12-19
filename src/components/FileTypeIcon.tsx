import {
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  Presentation,
} from "lucide-react";
import { getFileTypeMeta } from "@/lib/fileTypes";
import { cn } from "@/lib/utils";

export function FileTypeIcon({
  ext,
  isDir = false,
  open = false,
  className,
}: {
  ext?: string;
  isDir?: boolean;
  open?: boolean;
  className?: string;
}) {
  if (isDir) {
    const FolderIcon = open ? FolderOpen : Folder;
    return (
      <FolderIcon
        className={cn("size-4 shrink-0 text-amber-500", className)}
        fill="currentColor"
        fillOpacity={0.2}
        strokeWidth={1.8}
      />
    );
  }

  const meta = getFileTypeMeta(ext ?? "");
  const iconMap = {
    word: FileText,
    excel: FileSpreadsheet,
    ppt: Presentation,
    pdf: FileText,
    image: FileImage,
    archive: FileArchive,
    video: FileVideo,
    audio: FileAudio,
    markdown: FileCode2,
    text: FileText,
    other: File,
  } as const;

  const Icon = iconMap[meta.category];
  return (
    <Icon
      className={cn("size-4 shrink-0", className)}
      style={{ color: meta.color }}
      strokeWidth={1.8}
    />
  );
}
