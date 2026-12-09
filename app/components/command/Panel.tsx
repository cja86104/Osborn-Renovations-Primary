import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

type PanelProps = {
  title: string;
  /** 1 when the panel is the page's main heading (no separate page title). */
  headingLevel?: 1 | 2;
  /** A small line icon before the title, as in the locked mockups. */
  icon?: ReactNode;
  /** Short text or controls on the right of the header. */
  aside?: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Anchor for in-page links (the phone bar's Job Map). */
  id?: string;
  children: ReactNode;
};

/**
 * Cut-corner panel with a serif title over a tan rule (locked mockups, 8 Dec 2026). The cut corners are part of
 * the approved look and stay as they are. Works in both themes through the theme tokens.
 */
export function Panel({ title, headingLevel = 2, icon, aside, className, bodyClassName, id, children }: PanelProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      id={id}
      className={cn(
        "panel-cut relative border border-line bg-surface/80 in-data-[theme=daylight]:border-2 in-data-[theme=daylight]:bg-surface",
        className,
      )}
    >
      <header className="mx-4 flex min-h-14 items-center justify-between gap-3 border-b border-line-strong pt-3 pb-2 in-data-[theme=daylight]:border-b-2 in-data-[theme=daylight]:border-line">
        <Heading className="m-0 flex min-w-0 items-center gap-2.5 font-heading text-2xl leading-tight font-normal text-ink">
          {icon !== undefined && (
            <span className="flex size-6 shrink-0 items-center justify-center text-ink-muted" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="min-w-0 truncate">{title}</span>
        </Heading>
        {aside !== undefined && <div className="hud shrink-0 text-[11px] text-ink-muted">{aside}</div>}
      </header>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
