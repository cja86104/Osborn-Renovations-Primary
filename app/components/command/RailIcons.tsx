import type { NavIconKey } from "~/lib/auth/nav";

/**
 * Isometric icon tiles for the Command Center rail: a raised diamond plinth with a glyph standing on it.
 * Drawn for this product. The plinth takes the tile's color classes; glyphs use currentColor and the accent.
 */
function Plinth() {
  return (
    <>
      <path className="plinth" d="M30 44 54 32 30 20 6 32z" strokeWidth="1.4" />
      <path d="M6 32v5l24 12 24-12v-5" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.4" />
    </>
  );
}

const GLYPHS: Record<NavIconKey, React.ReactNode> = {
  home: (
    <>
      <path d="M17 24V14l13-9 13 9v10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M26 27v-8h8v8" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
    </>
  ),
  jobs: (
    <path d="M20 29V15M30 33V7M40 28V18" stroke="var(--color-accent)" strokeWidth="4.5" strokeLinecap="round" />
  ),
  people: (
    <>
      <circle cx="24" cy="11" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M15 27c1-6 4.5-9 9-9s8 3 9 9" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="37" cy="13" r="3.8" fill="none" stroke="var(--color-accent)" strokeWidth="2" />
      <path d="M35 19c4 0 7 2.5 8 8" fill="none" stroke="var(--color-accent)" strokeWidth="2" />
    </>
  ),
  settings: (
    <>
      <path d="M18 10h24M18 19h24M18 28h24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="35" cy="10" r="3.4" fill="var(--color-paper)" stroke="var(--color-accent)" strokeWidth="2" />
      <circle cx="24" cy="19" r="3.4" fill="var(--color-paper)" stroke="var(--color-accent)" strokeWidth="2" />
      <circle cx="31" cy="28" r="3.4" fill="var(--color-paper)" stroke="var(--color-accent)" strokeWidth="2" />
    </>
  ),
  notifications: (
    <>
      <path
        d="M21 25V16a9 9 0 0 1 18 0v9l3 3H18z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M27 31a3 3 0 0 0 6 0" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
    </>
  ),
};

export function RailIcon({ icon, className }: { icon: NavIconKey; className?: string }) {
  return (
    <svg viewBox="0 0 60 52" className={className} aria-hidden="true" focusable="false">
      <Plinth />
      {GLYPHS[icon]}
    </svg>
  );
}
