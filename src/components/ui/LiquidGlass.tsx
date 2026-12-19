import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Lightweight pointer-reactive specular hotspot handler inspired by Qyin Liquid Glass 2.0.
 * Updates --lg-x / --lg-y CSS custom properties on interactive .lg-pill surfaces.
 */
export function usePointerSpecular<T extends HTMLElement = HTMLElement>() {
  return useCallback((e: React.PointerEvent<T>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty("--lg-x", `${x.toFixed(1)}%`);
    el.style.setProperty("--lg-y", `${y.toFixed(1)}%`);
  }, []);
}

export interface LiquidTabItem<T extends string> {
  value: T;
  label: React.ReactNode;
}

export function LiquidTabs<T extends string>({
  value,
  onChange,
  items,
  size = "sm",
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  items: LiquidTabItem<T>[];
  size?: "xs" | "sm";
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeBtn = btnRefs.current.get(value);
    if (!container || !activeBtn) return;
    setIndicator({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    for (const btn of btnRefs.current.values()) ro.observe(btn);
    return () => ro.disconnect();
  }, [measure, items.length]);

  const padCls = size === "xs" ? "h-6 px-2.5 text-[11px]" : "h-7 px-3 text-xs";

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={cn(
        "relative inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-muted)]/90 p-0.5 backdrop-blur-md select-none",
        className
      )}
    >
      {indicator.ready && (
        <span
          aria-hidden
          style={{
            transform: `translateX(${indicator.left}px)`,
            width: indicator.width,
          }}
          className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full bg-white/90 shadow-[0_1px_4px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.95)] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1.35,0.36,1)] dark:bg-white/14 dark:shadow-[0_1px_6px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.16)]"
        />
      )}
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              if (el) btnRefs.current.set(item.value, el);
              else btnRefs.current.delete(item.value);
            }}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap transition-colors cursor-pointer",
              padCls,
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
