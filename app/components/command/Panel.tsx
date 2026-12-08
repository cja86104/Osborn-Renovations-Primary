import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

type PanelProps = {
  title: string;
  /** Short text or controls on the right of the header bar. */
  aside?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
};

/** Cut-corner panel with a tan header bar (spec §5.3). Works in both themes through the theme tokens. */
export function Panel({ title, aside, className, bodyClassName, children }: PanelProps) {
  return (
    <section
      className={cn(
        "panel-cut relative border border-line bg-surface/80 in-data-[theme=daylight]:border-2 in-data-[theme=daylight]:bg-surface",
        className,
      )}
    >
      <header className="flex min-h-10 items-center justify-between gap-3 border-b border-line-strong bg-linear-to-r from-accent/30 to-transparent px-4 py-2 in-data-[theme=daylight]:border-b-2 in-data-[theme=daylight]:border-line in-data-[theme=daylight]:from-accent/40">
        <h2 className="hud m-0 text-[13px] leading-tight font-semibold text-ink">{title}</h2>
        {aside !== undefined && <div className="hud text-[11px] text-ink-muted">{aside}</div>}
      </header>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
