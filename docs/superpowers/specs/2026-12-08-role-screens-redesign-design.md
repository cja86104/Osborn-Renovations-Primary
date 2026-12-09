# Role screens redesign: locked mockups for every role

**Date:** 8 Dec 2026 · **Status:** awaiting Chris's approval · **Phase:** 1 (Foundation), with later panels mapped to their phases

## 1. Intent

The signed-in app must look like what John Osborn paid for, for every role. Today, owner and office get the Command Center, while crew, subs and homeowners get a thin daylight page: one panel, two nav buttons stretched across a desktop, a "TC" monogram and a pinkish tan wash. Homeowners and sub companies are the people John most needs to impress, and their screen is the weakest.

Chris approved five mockups on 8 Dec 2026, which are now locked. In the finished product, every screen looks like its mockup. Phase 1 builds each screen's frame and look, plus every element that Phase 1 data can honestly fill. Each remaining element arrives in the phase that delivers its data, exactly as drawn. No placeholders and no "coming soon".

## 2. The locked mockups

All in `docs/design/2026-12-08-locked-mockups/`:

| File | Audience | Theme |
|---|---|---|
| `command-center.png` | Owner and office (desktop + phone) | Dark |
| `homeowner-portal.png` | Homeowner (desktop + phone) | Dark |
| `trade-partner-portal.png` | Sub company users (desktop + phone) | Dark |
| `crew-field-phone.png` | Crew lead and crew (phone first) | Daylight |
| `sign-in.png` | Everyone (desktop + phone) | Navy illustration + paper form |
| `osborn-eagle-emblem.png` | Osborn's mark: the eagle that replaces the O in OSBORN | — |
| `osborn-signage-reference.png` | Osborn's existing sign, for the wordmark | — |
| `sign-in-house-draft.png` | Sign-in illustration, draft only (964 × 657). Chris is producing a larger portrait version | — |

The kitchen, hardware, damaged-door and other photos in the mockups are sample images. Real ones come from uploads in later phases. The house-roof logo drawn in the mockups is replaced everywhere by Osborn's eagle wordmark (§6).

## 3. Goals, non-goals, anti-goals

**Goals**
- Each role lands in its own area with its own shell matching its mockup: owner/office `/office`, homeowner `/portal`, sub `/sub`, crew lead and crew `/field`.
- The Command Center matches its updated mockup: centered wordmark, "Command Center" title, 12-hour clock with date, terrain job map, restyled panels, phone layout.
- The new sign-in screen.
- The Osborn eagle wordmark is used across every shell, delivered through company settings.
- A blueprint and spec record that maps every mockup element to its phase, so later phases build exactly what's drawn.

**Non-goals**
- Building later-phase features early (schedule, money, selections, payments, clock-in, messaging and so on).
- Changing the cut corners. Chris confirmed on 8 Dec 2026 that they stay as they are.
- Direct-to-storage photo uploads. Still parked.

**Anti-goals** (a failure even if it technically works)
- Any tile, panel or button with no data behind it, or one that says "coming soon".
- A screen that looks stretched or empty on a desktop.
- Osborn-specific artwork or text hard-coded in the product. Everything brand-specific comes from company settings, so a second contractor gets their own.

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| A. Everyone on daylight, done properly | Safe, but homeowners and subs still get the "field" look | Rejected |
| **B. Dark portals for homeowners and subs, daylight for crew, all from locked mockups** | Most premium. Changes the spec's "homeowner look decided in Phase 6" | **Chosen by Chris** (8 Dec 2026) |
| C. Daylight now, premium portal in Phase 6 | Least work now, but homeowners see the plain look until Phase 6 | Rejected |

## 5. Element-by-element map

"Phase 1" means built in this work. Anything else names the phase that delivers it, drawn exactly as in the mockup.

### 5.1 Command Center (owner, office): `/office`

| Element | Phase |
|---|---|
| Centered eagle wordmark (OSBORN / RENOVATIONS) | 1 |
| "Command Center" title in the italic display serif | 1 |
| Clock: 12-hour with AM/PM, date line ("TUE, JAN 28"), company timezone | 1 |
| Rail tile: Job map (home) | 1 |
| Rail tiles: Schedule 7 · Money 5 · Crew 7 · Leads 2 · New projects 1 · Suppliers 10 · Trade partners 1 (9 Dec 2026: Plans moves inside New projects, Archive off the rail; spec 2026-12-09-people-jobs-trade-partners) | Per phase |
| Map: dark terrain relief (§7), town labels in serif caps, river/road styling | 1 |
| Map: HQ marker at the company's map center | 1 |
| Map: north arrow and mile scale bar | 1 |
| Map: job columns with callouts (name, status; type when job types exist) | 1 (9 Dec 2026: job address and pin brought forward; click opens the job panel) |
| Today panel: on-site checklist | 7–8 |
| Notifications panel: job, message, time, chevron | 1 (restyle of the existing panel) |
| Recent Jobs: job name, colored status badge, chevron (opens the job panel) | 1 |
| Recent Jobs: town under the name | 7 |
| Team panel: crews and trades with Onsite / On schedule | 7–8 |
| Job Status panel: counts per status with colored dots | 1 (restyle of the existing "Jobs" tally) |
| Phone layout: stacked wordmark and title, Today, Notifications, map, Recent Jobs | 1 for the parts above |
| Phone bottom bar: Home, Job Map, Schedule, Team, More | Home, Job Map, More: 1 · Schedule: 7 · Team: 7 |

**Phase 1 home panels:** Notifications, Recent Jobs, Job Status and the map. The current "Today" (unread/active counts) and "Team" (role counts) panels don't appear in the mockup, so they're removed. Today and Team come back with their real content in Phases 7–8. No Phase 1 panel appears that isn't in the mockup.

**Office has less than owner** (unchanged): no company settings, insurer details read-only, can't invite owner or office.

### 5.2 Homeowner portal: `/portal`

| Element | Phase |
|---|---|
| Title bar: eagle wordmark, "Homeowner portal" in italic serif, initials circle (account and sign-out) | 1 |
| Rail (desktop) / bottom bar (phone): Home | 1 |
| Rail items: Calendar 7 · Photos 8 · Files 6 · Messages 6 | Per phase |
| Heading: the job's name in the display serif | 1 |
| Job status | 1 |
| Job switcher when the homeowner is on more than one job | 1 |
| "Message the office" | Phase 1 shows the company phone and email from `company_public`. In-app messaging replaces it in Phase 6 |
| Notifications (in-app) | 1 |
| Latest site photo | 8 |
| Needs you (selections, with images and a decide-by date) | 9 (signing in 4) |
| Project schedule (milestone line, current, next) | 7 |
| Payments (paid to date, next due, view invoice) | 5 |
| Next milestone (phone) | 7 |

### 5.3 Trade partner portal (subs): `/sub`

| Element | Phase |
|---|---|
| Title bar: eagle wordmark, "TRADE PARTNER PORTAL", the sub company's trade (`sub_companies.trade`) | 1 |
| Rail: Home | 1 |
| Rail items: Schedule 7 · Job files 7 · Billing 10 · Messages 6 | Per phase |
| The jobs their company is on, with status | 1 |
| Contact the office (company phone and email) | 1 |
| Notifications | 1 |
| Your next visit (job, date, time window, Confirm/Decline, site notes) | 7 |
| Your scope | 7 |
| Your paperwork: invoice 10 · insurance certificate 11 | Per phase |
| Open plan file | 7 |

The trade selector in the mockup ("Plumbing ⌄") shows the company's trade. It becomes a selector only if a sub company ever holds more than one trade. In Phase 1 it's a plain label.

### 5.4 Crew lead and crew: `/field` (daylight)

| Element | Phase |
|---|---|
| Navy title bar: eagle wordmark, role in tan HUD caps | 1 |
| "Today" heading with the date in the company timezone | 1 |
| Job cards for their assigned jobs (name, status) | 1 |
| Crew lead's phone shown to crew (`job_contacts`) | 1 |
| Job card photo and current stage | 8 / 7 |
| My clock / Clock in | 8 |
| My tasks | 8 |
| Add photo, Voice note, "saved on device" status | 8 |
| Crew on site | 8 |
| Daily log | 8 |
| Delivery exception | 8 (supplier match 10) |
| Bottom bar: Today 1 · Tasks 8 · Messages 6 | Per phase |

On desktop, the field shell keeps the phone column centered with a proper side layout. It's no longer a full-width bottom bar with two buttons 1,200 px apart.

### 5.5 Sign-in: `/auth/sign-in`

| Element | Phase |
|---|---|
| Split screen: navy illustration with the wordmark on the left (top on phone), paper form on the right | 1 |
| "Sign in" in the italic display serif, tan rule | 1 |
| Email field and "Email me a sign-in link" as the primary action | 1 |
| "For homeowners, trade partners, and staff." | 1 |
| "Staff password sign-in →" opens the password form (same route) | 1 |
| Cut corner at the form panel's top right | 1 |

The existing reasons (expired link, inactive account, email-link required) keep showing above the form.

## 6. Brand assets (Osborn installation data, not product code)

- **Wordmark lockup:** the eagle replaces the O. It reads [eagle]SBORN over RENOVATIONS, stacked, letter-spaced serif caps as in the mockups. I'll prepare it as artwork files: a tan version on a clear background for dark screens, and a navy one for light screens. The text is set in an open-licensed serif and converted to outlines, so no font file ships with the logo. **Chris approves the lockup render before it's uploaded.**
- **Icon:** the eagle emblem alone, for app icons and the favicon (spec §6.6).
- **Settings:** company settings currently hold one logo. Migration **0016** adds `logo_dark_file_id` (logo for dark backgrounds) and `icon_file_id` (square mark) next to `logo_file_id`, exposes them in `company_public`, and the owner's company settings screen gets two more uploads, using the existing logo pipeline. When a slot is empty, the shells fall back to the company name set in the wordmark style. No "TC" monogram in the title bars.
- **Sign-in illustration:** an installation asset too, uploaded by the owner (a fourth slot, `sign_in_image_file_id`, in 0016). The draft image is used until Chris's larger version arrives.

## 7. Terrain map

- Elevation from the AWS Open Data Terrain Tiles (Mapzen Joerd, Terrarium encoding). Free and no key. Attribution is required and goes in the map's attribution control next to OpenFreeMap's.
- Drawn as a MapLibre hillshade layer in navy and tan under the existing OpenFreeMap vector layers, at a fixed pitch to match the mockup.
- If the elevation tiles are slow or fail, the map still draws without relief.
- The 2D fallback for devices without WebGL2 stays flat. MapLibre 6 needs WebGL2 for the 3D view (existing spec).
- Tile hosts are added to the Content Security Policy if one is in place by then.

## 8. Typography

- **Display serif (new):** the mockups' headings ("Command Center", "Sign in", "Needs you", "Your next visit") use a heavier serif with a true italic, which Instrument Serif can't match. I'll propose two or three open-licensed, self-hosted candidates rendered side by side against the mockups. **Chris picks one.**
- Instrument Serif stays where it already matches (job names on the field cards), Hanken Grotesk for body text, Chakra Petch for HUD labels and figures.

## 9. Routing and roles

- Areas: `/office` (owner, office), `/portal` (homeowner), `/sub` (sub), `/field` (crew lead, crew). Each area has its own layout, home, notifications and account pages. Owner settings stay at `/office/settings`.
- Each area's layout checks the role and redirects anyone else to their own area's home. Signing in lands each role in its own area.
- **Notification and email links:** the database writes `/office` and `/office/people` today (0006). Migration 0016 changes `notify()` callers to write the path for the recipient's area. Any older row that points at `/office` is mapped in the app to the reader's own area. Invitation redemption lands in the right area.
- The `role-nav` unit test still requires every nav path to be a real route.

## 10. Constraints

- Every hard rule in CLAUDE.md and Chris's standards: TypeScript strict, no suppression, test-first, complete files, no placeholders.
- Accessibility: status colors always paired with text, 48 px targets on field screens (56 px for primary actions), `prefers-reduced-motion` respected, at least AA contrast on both themes.
- Production `cggyplbjclillyggwuts` is never touched. Chris runs every Supabase and e2e command himself.

## 11. Testing

- **Unit:** nav per role and area, 12-hour clock format, role-to-area routing and redirect rules, link-path mapping, the logo fallback chain.
- **Database (pre-push and isolated):** 0016 columns, `company_public` exposure, owner-only writes, `notify()` area paths.
- **E2E:** each role signs in and lands on its area. Wrong-area URLs redirect. The sign-in link-first flow and the staff password flow both work. The homeowner job switcher works. The phone layouts are checked on `iphone-webkit`.
- **Visual:** screenshots of each screen at desktop and phone sizes, which Chris compares against the locked mockups before sign-off.

## 12. Left to the builder

- How the area layouts share components (one shell per theme, configured by area).
- Route IDs for shared pages across areas.
- The terrain hillshade's exact colors and exaggeration, tuned against the mockup.

## 13. Records to update when this lands

- Spec §5.3: replace the reference to the old mockup with the locked set. Remove "homeowners and subs use the daylight field screens in Phase 1" and "homeowner portal look decided in Phase 6". Add the area map.
- Spec §5.4 and §6.5: areas and routes.
- Blueprint: add Plans (Phase 7) and Archive (Phase 12) to the rail. Record the mockup-to-phase map from §5 in each phase's section so later phases build exactly what's drawn.
- CLAUDE.md: where the locked mockups live and the rule that every screen matches them.
- Handoff and ledger.
