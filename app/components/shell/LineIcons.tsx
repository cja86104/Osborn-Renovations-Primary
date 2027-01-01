import type { ReactNode } from "react";
import type { NavIconKey } from "~/lib/auth/nav";
import { cn } from "~/lib/utils";

/** Navigation icons plus the trade partner title bar's hard hat and the password field's show/hide eye. */
export type LineIconKey = NavIconKey | "hardhat" | "eye" | "eye-off";

/**
 * Flat line icons for the phone bars and portal rails (locked mockups, 9 Dec 2026 fidelity pass). Drawn for this
 * product: 24px grid, 1.6 stroke in the current text color. The Command Center's desktop rail keeps its plinths.
 */
const PATHS: Record<LineIconKey, ReactNode> = {
  home: (
    <>
      <path d="M3.5 11 12 4l8.5 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-5.5h4V20" />
    </>
  ),
  projects: (
    <>
      <path d="M3 12l8-7 8 7" />
      <path d="M5 10.5V20h9" />
      <path d="M9 20v-5h4" />
      <path d="M18 15v6M15 18h6" />
    </>
  ),
  "trade-partners": (
    <>
      <path d="M4 15v-2.5a6 6 0 0 1 12 0V15" />
      <path d="M2.5 15.5h15M10 6.5v3" />
      <path d="M15.5 8.2a4.5 4.5 0 0 1 6 4.3v2.2h-3" />
      <path d="M5 19.5h13" />
    </>
  ),
  money: (
    <>
      <ellipse cx="12" cy="6.5" rx="7.5" ry="3" />
      <path d="M4.5 6.5v5.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6.5" />
      <path d="M4.5 12v5.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V12" />
    </>
  ),
  leads: (
    <>
      <path d="M3.5 4.5h17l-6.5 7.5v6l-4 2v-8z" />
    </>
  ),
  "site-visits": (
    <>
      <rect x="5" y="4" width="14" height="17" rx="1" />
      <path d="M9 4V2.5h6V4" />
      <path d="M8.5 14l3.5-3 3.5 3v4h-7z" />
    </>
  ),
  "job-map": (
    <>
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  today: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="1.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <path d="M8.5 14.5l2.4 2.4 4.6-4.6" />
    </>
  ),
  library: (
    <>
      {/* Cost library: a tall column of items beside a short stack, as the locked mockup's menu glyph. */}
      <path d="M4 5h6v14H4zM14 5h6v6h-6zM14 15h6v4h-6" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c.6-4 3-6 6-6s5.4 2 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16.5 14c2.4.2 4 1.9 4.5 5" />
    </>
  ),
  settings: (
    <>
      {/* Slider lines broken around open knobs: no fill, so the icon reads on any bar color. */}
      <path d="M4 6h9.1M16.9 6H20M4 12h2.6M10.4 12H20M4 18h7.1M14.9 18H20" />
      <circle cx="15" cy="6" r="1.9" />
      <circle cx="8.5" cy="12" r="1.9" />
      <circle cx="13" cy="18" r="1.9" />
    </>
  ),
  notifications: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  messages: <path d="M3.5 5.5h17v13h-17zM3.5 6.5l8.5 7 8.5-7" />,
  account: (
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20.5c.9-4.4 3.8-6.5 7.5-6.5s6.6 2.1 7.5 6.5" />
    </>
  ),
  more: <path d="M4 7h16M4 12h16M4 17h16" />,
  hardhat: (
    <>
      <path d="M3 17.5h18" />
      <path d="M5 17.5V15a7 7 0 0 1 14 0v2.5" />
      <path d="M10 8.3V6.5h4v1.8" />
      <path d="M12 8v4" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M9.9 6a9.6 9.6 0 0 1 2.1-.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M14.1 14.2A3 3 0 0 1 9.8 9.9" />
      <path d="M6.6 7.4C4 9.1 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1.1" />
      <path d="M3.5 3.5l17 17" />
    </>
  ),
};

export function LineIcon({ icon, className }: { icon: LineIconKey; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn("size-6 shrink-0", className)}
    >
      {PATHS[icon]}
    </svg>
  );
}
