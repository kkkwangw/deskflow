import React from "react";
import { cn } from "@/lib/utils";
import { usePointerSpecular } from "./LiquidGlass";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "outline", size = "md", type = "button", onPointerMove, ...props }, ref) => {
    const specular = usePointerSpecular<HTMLButtonElement>();

    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary: "lg-primary border-transparent",
      outline: "lg-pill text-[var(--text-primary)] border-transparent",
      subtle:
        "bg-[var(--bg-muted)] text-[var(--text-primary)] border-transparent hover:bg-[var(--bg-active)] active:scale-[0.97] transition-all duration-200",
      ghost:
        "bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-all duration-200",
      danger:
        "bg-[var(--danger)] text-white border-transparent hover:brightness-105 shadow-[0_4px_14px_-4px_rgba(220,38,38,0.45)] active:scale-[0.97] transition-all duration-200",
    };

    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-7 px-2.5 text-xs rounded-full gap-1.5",
      md: "h-8 px-3.5 text-[13px] rounded-full gap-1.5",
      icon: "size-7 rounded-full p-0 justify-center",
    };

    return (
      <button
        ref={ref}
        type={type}
        onPointerMove={(e) => {
          if (variant === "outline") specular(e);
          onPointerMove?.(e);
        }}
        className={cn(
          "inline-flex items-center font-medium cursor-pointer disabled:opacity-45 disabled:pointer-events-none shrink-0",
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
