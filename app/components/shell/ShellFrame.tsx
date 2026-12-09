import { cn } from "~/lib/utils";

/** The dark family's page background, also painted on the frame's margins so they match the page behind them. */
export const SHELL_BACKGROUND =
  "bg-[radial-gradient(ellipse_at_50%_0%,var(--cc-glow)_0%,var(--cc-deep)_55%,var(--color-paper)_100%)] bg-fixed";

const MARGIN = cn("pointer-events-none fixed z-40 hidden lg:block", SHELL_BACKGROUND);

/**
 * The locked mockups' gold frame around the desktop screen, drawn as a fixed overlay so the page keeps the
 * browser's own scrolling (Back position, keyboard, wheel anywhere). Margins in the page background hide content
 * scrolling past the frame; `cut` gives it the product's cut corners (`panel-cut`, unchanged) and covers the two
 * cut-off corners. Desktop only; decorative.
 */
export function ShellFrame({ cut }: { cut: boolean }) {
  return (
    <>
      <div aria-hidden="true" className={cn(MARGIN, "inset-x-0 top-0 h-3")} />
      <div aria-hidden="true" className={cn(MARGIN, "inset-x-0 bottom-0 h-3")} />
      <div aria-hidden="true" className={cn(MARGIN, "inset-y-0 left-0 w-3")} />
      <div aria-hidden="true" className={cn(MARGIN, "inset-y-0 right-0 w-3")} />
      {cut && (
        <>
          {/* panel-cut removes the top-right and bottom-left corners: fill them like the margins. */}
          <div aria-hidden="true" className={cn(MARGIN, "top-3 right-3 size-4 [clip-path:polygon(0_0,100%_0,100%_100%)]")} />
          <div aria-hidden="true" className={cn(MARGIN, "bottom-3 left-3 size-4 [clip-path:polygon(0_0,100%_100%,0_100%)]")} />
        </>
      )}
      <div
        aria-hidden="true"
        data-shell-frame=""
        className={cn("pointer-events-none fixed inset-3 z-40 hidden border border-line-strong lg:block", cut && "panel-cut")}
      />
    </>
  );
}
