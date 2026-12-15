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
  /** Anchor for in-page links (a notification's job card). */
  id?: string;
  /** The panel the page was opened for (a notification's `?job=`): announced as the current item. */
  current?: boolean;
  /** Names the panel by its title (the heading gets this id), so it is announced and found as a region. */
  headingId?: string;
  children: ReactNode;
};

/**
 * Cut-corner panel with a serif title over a tan rule (locked mockups, 8 Dec 2026). The cut corners are part of
 * the approved look and stay as they are. Works in both themes through the theme tokens.
 */
export function Panel({ title, headingLevel = 2, icon, aside, className, bodyClassName, id, current = false, headingId, children }: PanelProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      id={id}
      aria-current={current ? "true" : undefined}
      aria-labelledby={headingId}
      className={cn(
        "panel-cut relative border border-line-strong bg-surface/90 in-data-[theme=daylight]:border-accent/70 in-data-[theme=daylight]:bg-surface",
        className,
      )}
    >
      <header className="mx-4 flex min-h-14 items-center justify-between gap-3 border-b border-line pt-3 pb-2 in-data-[theme=daylight]:border-accent/50">
        <Heading id={headingId} className="m-0 flex min-w-0 items-center gap-2.5 font-heading text-2xl leading-tight font-normal text-ink">
          {icon !== undefined && (
            <span className="flex size-6 shrink-0 items-center justify-center text-ink-muted" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
        </Heading>
        {aside !== undefined && <div className="hud shrink-0 text-[11px] text-ink-muted">{aside}</div>}
      </header>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
