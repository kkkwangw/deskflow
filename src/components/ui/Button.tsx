import React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "outline", size = "md", type = "button", ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[var(--accent)] text-[var(--accent-fg)] border-transparent hover:opacity-90 shadow-xs",
      outline:
        "bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]",
      subtle:
        "bg-[var(--bg-muted)] text-[var(--text-primary)] border-transparent hover:bg-[var(--bg-active)]",
      ghost:
        "bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
      danger:
        "bg-[var(--danger)] text-white border-transparent hover:opacity-90",
    };

    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-7 px-2.5 text-xs rounded-md gap-1.5",
      md: "h-8 px-3 text-[13px] rounded-lg gap-1.5",
      icon: "size-7 rounded-md p-0 justify-center",
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none shrink-0",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
