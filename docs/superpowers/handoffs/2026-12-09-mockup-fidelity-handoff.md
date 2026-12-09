# Handoff · Osborn Renovations · After the mockup fidelity pass and brand colors

**Date:** 9 December 2026, afternoon · **Repo:** `cja86104/Osborn-Renovations-Primary` (local: `C:\Users\cjall\Desktop\Osborn-Renovations-Primary`)
**Read first:** `CLAUDE.md` (Design system section), this file, then `docs/superpowers/handoffs/2026-12-08-role-screens-handoff.md` for how the work is done (VM mirror, sync, who runs what).

## Where things stand
- Last commit before this work: `1f83bfd` ("Match app shells to locked mockups"). The brand-color work and every final-review fix are **uncommitted**; Chris commits.
- Green on Chris's machine (9 Dec, 12:44): full `npm run test:e2e`, `--grep @signoff`; in the VM: typecheck, lint, unit 316/316, isolated 21/21, build.
- No new migrations. Next migration number is still **0018**.
- Plan: `docs/superpowers/plans/2026-12-09-mockup-fidelity.md`. Ledger (gitignored): `.superpowers/sdd/2026-12-09-mockup-fidelity/progress.md` — every Ruling and final-review fix is there.

## What changed
- **Look (locked mockups):** near-black dark family with gold panel borders; desktop shells in a gold frame drawn as a fixed overlay (`ShellFrame`, Command Center with `panel-cut`), page keeps normal scrolling; flat line icons with plain labels on phone bars and portal rails; portal and field title bars as drawn; cream crew cards with a thin accent border; sign-in wordmark on its own band on phones; tan distance ruler (feet at street level) replacing MapLibre's scale; dark map credits.
- **Brand colors drive the screens:** `brandShades(primary)` gives the dark backgrounds and daylight ink at fixed lightness; `accentOnDark` / `accentOnLight` / `accentOnPrimary` keep the accent at ≥3:1 (≥4.5:1 on the primary); the map palette comes from `mapColors()`. Only cream paper/text and status colors are fixed. `tests/e2e/brand-colors.spec.ts` proves a forest-green/copper brand repaints the app.
- **Bugs fixed on the way:** phones scrolling sideways (grid tracks); root error page unreadable on dark-area addresses; settings map picker rendered during SSR (500 for crawlers, client patch for browsers) — `.client` components now render only in the browser; tests wiping Osborn Testing's map location (job-map) and teardown that skipped steps.

## Open
- `Claude outputs/Contractor OS vs Buildertrend vs JobTread.pdf` is committed in a public repo — Chris: keep for now (9 Dec).
- Map town labels stay Noto Sans (no confirmed serif glyph font on OpenFreeMap).
- Don't edit Osborn Testing settings while e2e runs (CLAUDE.md).

## Next work (Phase 1 plan `docs/superpowers/plans/2026-12-07-phase-1-foundation.md`)
- **Task 11:** people, invitations and job membership screens, including owner/office remove and add-back for sub companies (0013 statuses). Check the role-screens design spec §5 before adding any nav item.
- **Task 12:** PWA manifest and icons (`icon_file_id`, monogram fallback).
- **Task 13:** permission proof, iPhone check, Phase 1 report.
- Parked: direct-to-storage full-resolution photo uploads.
