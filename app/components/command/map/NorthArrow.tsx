/** A north arrow that turns with the map (bearing in degrees, as MapLibre reports it). Decorative: the map is labelled. */
export function NorthArrow({ bearing }: { bearing: number }) {
  return (
    <div className="pointer-events-none flex flex-col items-center gap-0.5 text-ink" aria-hidden="true">
      <span className="font-heading text-sm leading-none">N</span>
      <svg viewBox="0 0 24 32" className="h-8 w-6" style={{ transform: `rotate(${String(-bearing)}deg)` }} focusable="false">
        <path d="M12 2 20 30 12 24 4 30z" fill="var(--color-accent)" stroke="var(--cc-deep)" strokeWidth="1" />
        <path d="M12 2v22" stroke="var(--cc-deep)" strokeWidth="1" />
      </svg>
    </div>
  );
}
