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
  "job-map": (
    <path d="M20 29V15M30 33V7M40 28V18" stroke="var(--color-accent)" strokeWidth="4.5" strokeLinecap="round" />
  ),
  today: (
    <>
      <rect x="18" y="8" width="24" height="21" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M18 14h24M24 4v6M36 4v6" stroke="currentColor" strokeWidth="2.2" />
      <path d="M24 21l4 4 8-8" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
    </>
  ),
  library: (
    <>
      <path d="M14 6h11v24H14z" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M31 6h11v10H31zM31 21h11v9H31z" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
    </>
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
  // A house frame with a plus: a job about to start (drawn for this product).
  projects: (
    <>
      <path d="M16 22V13l12-8 12 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M19 12v14h9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M38 17v12M32 23h12" stroke="var(--color-accent)" strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  // Two hard hats, one behind the other: the trade partner companies (drawn for this product).
  "trade-partners": (
    <>
      <path d="M33 15a7 7 0 0 1 12 5v3H32" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M15 26v-4a9 9 0 0 1 18 0v4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M12 27h24M24 13v5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  // Coins in a stack, the top one gold (locked mockup Money).
  money: (
    <>
      <path d="M18 24v5c0 2.5 5.4 4.5 12 4.5s12-2 12-4.5v-5M18 17v5c0 2.5 5.4 4.5 12 4.5s12-2 12-4.5v-5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <ellipse cx="30" cy="13" rx="12" ry="4.5" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
      <path d="M18 13v3c0 2.5 5.4 4.5 12 4.5s12-2 12-4.5v-3" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
    </>
  ),
  // An envelope, its flap gold (locked mockup Main, Phase 6A).
  messages: (
    <>
      <path d="M16 7h28v21H16z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M16 8.5l14 11 14-11" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" strokeLinejoin="round" />
    </>
  ),
  // A funnel with a lead dropping in: inquiries narrowing to jobs (drawn for this product).
  leads: (
    <>
      <path d="M17 9h26l-10 11v9l-6 3V20z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      <circle cx="30" cy="4.5" r="2.6" fill="var(--color-accent)" />
    </>
  ),
  // A clipboard with a house: a visit to look at the job (drawn for this product).
  "site-visits": (
    <>
      <rect x="19" y="7" width="22" height="25" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M25 7V4h10v3" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M24 21l6-5 6 5v6H24z" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" strokeLinejoin="round" />
    </>
  ),
  more: (
    <>
      <path d="M18 10h24M18 19h24M18 28h24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  account: (
    <>
      <circle cx="30" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M19 30c1.5-7 5.5-10 11-10s9.5 3 11 10" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" />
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
