import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/** The red "Overdue" tag (locked mockups): status color with its words. */
export function OverdueTag({ children }: { children: ReactNode }) {
  return <span className="hud inline-flex items-center bg-danger px-1.5 py-0.5 text-[10px] font-semibold text-white">{children}</span>;
}

/** A small outlined tag in HUD caps (the job line on visit cards). */
export function OutlineTag({ children }: { children: ReactNode }) {
  return <span className="hud inline-flex items-center border border-line-strong px-1.5 text-[10px] text-accent">{children}</span>;
}

export function PhoneIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={cn("size-5", className)}>
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
    </svg>
  );
}

export function DirectionsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={cn("size-5", className)}>
      <path d="M3 11 21 3l-8 18-2-8z" />
    </svg>
  );
}

export function PlusIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true" className={cn("size-5", className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** A square 44px icon link (call, directions) in the mockups' outline style. */
export function IconLink({ href, label, children, external = false }: { href: string; label: string; children: ReactNode; external?: boolean }) {
  return (
    <a
      href={href}
      aria-label={label}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="flex size-11 shrink-0 items-center justify-center border border-line-strong text-accent hover:bg-(--cc-raised)"
    >
      {children}
    </a>
  );
}

/** "Overdue · 2 days" or "Overdue · today" for a due time already past. */
export function overdueLabel(due: string, now: Date): string {
  const days = Math.floor((now.getTime() - new Date(due).getTime()) / 86_400_000);
  if (days < 1) return "Overdue · today";
  return days === 1 ? "Overdue · 1 day" : `Overdue · ${String(days)} days`;
}
