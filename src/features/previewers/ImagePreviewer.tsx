import { useEffect, useState, useRef } from "react";
import { Check, Crop, Download, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { ipc } from "@/lib/ipc";
import { Button } from "@/components/ui/Button";

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function ImagePreviewer({ path, name }: { path: string; name: string }) {
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [cropMode, setCropMode] = useState(false);
  const [cropRect, setCropRect] = useState<CropRect | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setRotate(0);
    setCropMode(false);
    setCropRect(null);
    dragStart.current = null;
  }, [path]);

  const src = convertFileSrc(path);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!cropMode || !overlayRef.current) return;
    e.preventDefault();
    const box = overlayRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(box.width, e.clientX - box.left));
    const y = Math.max(0, Math.min(box.height, e.clientY - box.top));
    dragStart.current = { x, y };
    setCropRect({ x, y, w: 0, h: 0 });
    overlayRef.current.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragStart.current || !overlayRef.current) return;
    const box = overlayRef.current.getBoundingClientRect();
    const cx = Math.max(0, Math.min(box.width, e.clientX - box.left));
    const cy = Math.max(0, Math.min(box.height, e.clientY - box.top));
    const sx = dragStart.current.x;
    const sy = dragStart.current.y;
    setCropRect({
      x: Math.min(sx, cx),
      y: Math.min(sy, cy),
      w: Math.abs(cx - sx),
      h: Math.abs(cy - sy),
    });
  };

  const onPointerUp = () => {
    dragStart.current = null;
  };

  const renderCroppedBlob = async (): Promise<Blob | null> => {
    const img = imgRef.current;
    if (!img || !cropRect || cropRect.w < 4 || cropRect.h < 4) return null;
    const rect = img.getBoundingClientRect();
    const scaleX = img.naturalWidth / rect.width;
    const scaleY = img.naturalHeight / rect.height;
    const sx = Math.max(0, Math.round(cropRect.x * scaleX));
    const sy = Math.max(0, Math.round(cropRect.y * scaleY));
    const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.round(cropRect.w * scaleX)));
    const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.round(cropRect.h * scaleY)));

    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  };

  const copyCrop = async () => {
    try {
      const blob = await renderCroppedBlob();
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast.success("框选截图已复制到剪贴板");
      setCropMode(false);
      setCropRect(null);
    } catch (e) {
      toast.error(`复制失败: ${String(e)}`);
    }
  };

  const saveCrop = async () => {
    try {
      const blob = await renderCroppedBlob();
      if (!blob) return;
      const stem = name.replace(/\.[^.]+$/, "");
      const dest = await ipc.pickSaveFile("另存框选截图", `${stem}-crop.png`, [
        { name: "PNG 图片", extensions: ["png"] },
      ]);
      if (!dest) return;
      const buf = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < buf.length; i += 32768) {
        binary += String.fromCharCode(...buf.subarray(i, i + 32768));
      }
      await ipc.fsWriteBytes(dest, btoa(binary));
      toast.success("截图已保存");
      setCropMode(false);
      setCropRect(null);
    } catch (e) {
      toast.error(`保存失败: ${String(e)}`);
    }
  };

  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1.5">
        <Button
          size="icon"
          variant="ghost"
          title="缩小"
          disabled={cropMode}
          onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.2).toFixed(2))))}
        >
          <ZoomOut className="size-3.5" />
        </Button>
        <span className="w-11 text-center text-xs tabular-nums text-[var(--text-secondary)]">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          size="icon"
          variant="ghost"
          title="放大"
          disabled={cropMode}
          onClick={() => setZoom((z) => Math.min(5, Number((z + 0.2).toFixed(2))))}
        >
          <ZoomIn className="size-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="旋转 90°"
          disabled={cropMode}
          onClick={() => setRotate((r) => (r + 90) % 360)}
        >
          <RotateCw className="size-3.5" />
        </Button>
        <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
        <Button
          size="sm"
          variant={cropMode ? "primary" : "outline"}
          onClick={() => {
            if (!cropMode) {
              setZoom(1);
              setRotate(0);
            }
            setCropMode((v) => !v);
            setCropRect(null);
          }}
        >
          <Crop className="size-3.5" />
          {cropMode ? "退出框选" : "框选截图"}
        </Button>

        {cropMode && cropRect && cropRect.w >= 8 && cropRect.h >= 8 && (
          <>
            <Button size="sm" variant="primary" onClick={copyCrop}>
              <Check className="size-3.5" />
              复制
            </Button>
            <Button size="sm" variant="outline" onClick={saveCrop}>
              <Download className="size-3.5" />
              另存 PNG
            </Button>
            <Button size="icon" variant="ghost" onClick={() => setCropRect(null)} title="清除选区">
              <X className="size-3.5" />
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-1 items-center justify-center overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
        <div className="relative inline-block">
          <img
            ref={imgRef}
            src={src}
            alt={name}
            crossOrigin="anonymous"
            style={{
              transform: cropMode ? undefined : `scale(${zoom}) rotate(${rotate}deg)`,
              transformOrigin: "center center",
            }}
            className="max-h-[70vh] max-w-full object-contain transition-transform duration-150 select-none"
            draggable={false}
          />
          {cropMode && (
            <div
              ref={overlayRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              className="absolute inset-0 cursor-crosshair bg-black/20"
            >
              {cropRect && cropRect.w > 0 && cropRect.h > 0 && (
                <div
                  className="pointer-events-none absolute border-2 border-[var(--accent)] bg-white/10"
                  style={{
                    left: cropRect.x,
                    top: cropRect.y,
                    width: cropRect.w,
                    height: cropRect.h,
                    boxShadow: "0 0 0 9999px rgba(0,0,0,0.35)",
                  }}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
