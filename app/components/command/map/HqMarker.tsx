/** The company's place on the job map: a tan pin with a house and an "HQ" tag (locked Command Center mockup). */
export function HqMarker() {
  return (
    <div className="pointer-events-none flex -translate-y-1/2 items-center gap-1.5" aria-hidden="true">
      <svg viewBox="0 0 32 40" className="h-10 w-8 drop-shadow-[0_0_8px_color-mix(in_srgb,var(--color-accent)_60%,transparent)]" focusable="false">
        <path d="M16 39s-13-12.5-13-22.5a13 13 0 0 1 26 0C29 26.5 16 39 16 39z" fill="var(--color-accent)" />
        <path d="M9.5 17.5 16 12l6.5 5.5V24h-13z" fill="none" stroke="var(--cc-deep)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <span className="hud border border-accent bg-(--cc-deep)/90 px-2 py-0.5 text-sm font-semibold text-ink">HQ</span>
    </div>
  );
}
