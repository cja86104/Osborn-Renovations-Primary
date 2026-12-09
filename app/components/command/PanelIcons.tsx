/** Small line icons for panel titles (drawn for this product, after the locked mockups). */
const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" focusable="false">
      <path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15z" {...stroke} />
      <path d="M10 21a2 2 0 0 0 4 0" {...stroke} />
    </svg>
  );
}

export function LayersIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" focusable="false">
      <path d="M12 4 3 9l9 5 9-5z" {...stroke} />
      <path d="m3 13 9 5 9-5" {...stroke} />
    </svg>
  );
}

export function HouseIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" focusable="false">
      <path d="M3 11 12 4l9 7" {...stroke} />
      <path d="M5.5 9.5V20h13V9.5" {...stroke} />
    </svg>
  );
}

export function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-accent" aria-hidden="true" focusable="false">
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" fill="currentColor" />
      <circle cx="12" cy="10" r="2.4" fill="var(--cc-deep)" />
    </svg>
  );
}

export function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-ink-muted" aria-hidden="true" focusable="false">
      <path d="m9 5 7 7-7 7" {...stroke} />
    </svg>
  );
}
