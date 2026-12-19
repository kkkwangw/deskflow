import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { cn } from "@/lib/utils";
import { FileTypeIcon } from "./FileTypeIcon";

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico"]);

export function isPreviewableImageExt(ext: string): boolean {
  return IMAGE_EXTS.has(ext.toLowerCase().replace(/^\./, ""));
}

export function FileThumb({
  path,
  ext,
  isDir = false,
  className,
  iconClassName,
}: {
  path: string;
  ext: string;
  isDir?: boolean;
  className?: string;
  iconClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [path]);

  if (!isDir && path && isPreviewableImageExt(ext) && !failed) {
    return (
      <img
        src={convertFileSrc(path)}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className={cn("object-cover select-none", className)}
      />
    );
  }

  return (
    <div className={cn("flex items-center justify-center", className)}>
      <FileTypeIcon ext={ext} isDir={isDir} className={iconClassName ?? "size-5"} />
    </div>
  );
}
