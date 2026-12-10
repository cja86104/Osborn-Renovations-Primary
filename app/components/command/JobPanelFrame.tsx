import { type ReactNode, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router";

type JobPanelFrameProps = { titleId: string; title: ReactNode; aside?: ReactNode; children: ReactNode };

/**
 * The job panel's overlay (approved layout B, 9 Dec 2026): covers the Command Center below the title bar, beside the
 * rail, inside the gold frame on desktop; full screen on a phone. The home stays loaded underneath (inert).
 * Escape and × close it back to the map; focus moves to the heading on open and back where it came from on close.
 */
export function JobPanelFrame({ titleId, title, aside, children }: JobPanelFrameProps) {
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    heading.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // A dialog open inside the panel (Delete job?) handles its own Escape first and marks it handled.
      if (event.key === "Escape" && !event.defaultPrevented) void navigate("/office", { preventScrollReset: true });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected === true) opener.focus();
    };
  }, [navigate]);

  return (
    <section
      aria-labelledby={titleId}
      className="panel-cut fixed inset-0 z-[45] flex flex-col overflow-hidden border border-line-strong bg-paper lg:inset-auto lg:top-[calc(var(--titlebar-h)+0.75rem)] lg:right-3 lg:bottom-3 lg:left-[calc(0.75rem+7rem)] lg:z-[35]"
    >
      <header className="flex items-start gap-3 border-b border-line px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 lg:px-7 lg:pt-5">
        <div className="min-w-0 flex-1">
          <h1 id={titleId} ref={heading} tabIndex={-1} className="m-0 font-heading text-3xl leading-tight font-normal text-ink outline-none lg:text-4xl">
            {title}
          </h1>
          {aside !== undefined && <div className="mt-1.5">{aside}</div>}
        </div>
        <Link
          to="/office"
          preventScrollReset
          aria-label="Close job"
          className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center text-2xl leading-none text-ink-muted hover:text-ink"
        >
          ×
        </Link>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] lg:px-7">
        {children}
      </div>
    </section>
  );
}
