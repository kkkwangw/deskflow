import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export interface ContextMenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
}

export function ContextMenu({
  open,
  x,
  y,
  items,
  onClose,
}: {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      onCloseRef.current();
    };
    window.addEventListener("pointerdown", onOutside, true);
    window.addEventListener("mousedown", onOutside, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onOutside, true);
      window.removeEventListener("mousedown", onOutside, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const menuWidth = 224;
    const rect = menuRef.current?.getBoundingClientRect();
    const w = rect?.width || menuWidth;
    const h = rect?.height || Math.min(items.length * 28 + 16, window.innerHeight - 16);
    const pad = 8;
    const rawLeft = x + w + pad > window.innerWidth ? x - w : x;
    const rawTop = y + h + pad > window.innerHeight ? y - h : y;
    const left = Math.min(Math.max(pad, rawLeft), Math.max(pad, window.innerWidth - w - pad));
    const top = Math.min(Math.max(pad, rawTop), Math.max(pad, window.innerHeight - h - pad));
    setPos({ left, top });
  }, [open, x, y, items.length]);

  if (!open || items.length === 0) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top, width: 224 }}
      className="fixed z-50 max-h-[calc(100vh-16px)] overflow-y-auto rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-surface-strong)] p-1 shadow-2xl backdrop-blur-xl"
    >
      {items.map((item, idx) => (
        <div key={`${idx}-${item.label}`}>
          {item.dividerBefore && (
            <div className="my-0.5 border-t border-[var(--border-subtle)]" />
          )}
          <button
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onClick();
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-xl px-2.5 py-1 text-left text-[12px] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45",
              item.danger
                ? "text-red-600 hover:bg-red-500/10 dark:text-red-400"
                : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            )}
          >
            {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.shortcut && (
              <span className="ml-2 shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
                {item.shortcut}
              </span>
            )}
          </button>
        </div>
      ))}
    </div>,
    document.body
  );
}
