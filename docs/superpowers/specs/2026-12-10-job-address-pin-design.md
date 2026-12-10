# Job pin from the address · design (Phase 1, before sign-off)

**Date:** 10 December 2026 · **Status:** approved by Chris (10 Dec, 12:53); rule 2 widened by Chris after review (10 Dec) · **Amends:** `2026-12-09-people-jobs-trade-partners-design.md` §2 non-goal "Address lookup (geocoding). The pin is placed by hand." and §3 "Placing the pin".

## 1. Intent

Chris, 10 Dec: a job with his Virginia address was pinned at Mt Holly Springs, PA. Cause (read in code): the job forms save the pin from the small map's center (`lat`/`lng` hidden fields, `jobSiteSchema`), and the address is never used. A new job's map opens at the company map location, so ticking "Put this job on the map" without dragging pins every job there. Placing a house by eye is not possible either: the flat map carries street data to zoom 14 and no house numbers.

Direction (Chris, approved): the pin comes from the typed address, on save and in the small map while the form is filled in; dragging the map stays as a correction.

## 2. Goals, non-goals, anti-goals

**Goals**
- Ticking "Put this job on the map" and saving pins the job at its address, with no dragging.
- While the form is filled in, the small map moves to the address once the street and the town or ZIP are typed, and shows where the pin will go.
- A pin the person moved by hand, or one found from the address, is kept through later edits that do not change the address (a rename never waits on the lookup service or loses its pin to an outage).
- Saving existing jobs again fixes their pins (their pins have no recorded source).

**Non-goals**
- Address suggestions while typing (autocomplete).
- Addresses outside the United States (the service covers the US, Puerto Rico and the Island Areas only). Those jobs are pinned by hand.
- Rooftop accuracy: the service interpolates along the street's address range; the pin lands on the right street near the house.

**Anti-goals (a failure even if it works)**
- A pin saved where the person never put it and the address does not say (today's bug).
- A lookup that blocks saving: an unreachable service or an unknown address still saves the job, without a pin, and says so.
- Calling the service from the browser, or sending it anything but the address.

## 3. Approaches considered

- *Keep the pin by hand, add a closer zoom and buildings:* still slow, still wrong when skipped. Rejected.
- *OpenStreetMap Nominatim (public server):* free, but limits apply to the whole application (1 request per second, blocks on overuse). Rejected for now.
- *Paid services (Google, Mapbox):* cost, account and key. Rejected (spec 9 Dec reasoning stands).
- **Chosen: US Census Bureau Geocoder** (`geocoding.geo.census.gov`, `locations/onelineaddress`, `benchmark=Public_AR_Current`, `format=json`): free, no key, US addresses. It does not support CORS, so the browser asks our own route, which asks the service.

## 4. Behaviour

**Address used:** street (`address_line1`), city, state, ZIP, joined on one line. `address_line2` (unit or directions) is not sent. Enough to look up: a street plus a ZIP, or a street plus city and state.

**Pin source:** `jobs.site_pin_source` is `address`, `hand` or null (no pin, or a pin saved before 10 Dec).

**On save, with "Put this job on the map" ticked** (create and edit, decided on the server):
1. The person moved the small map in this form (`pin_source=hand`) for the address now in the form (`pin_line`, the lookup line when the map was moved, equals the current one): save that pin, source `hand`. A hand pin sent for a different address is ignored.
2. Otherwise, the job's stored pin has a known source (`hand` or `address`) and the address is unchanged: keep the stored pin and source (Chris, 10 Dec, after review).
3. Otherwise, look up the address. Found: save that pin, source `address`. Not found, not enough address, or the service did not answer within 6 s: save the job **without** a pin and say why:
   - not enough: "Saved. Add the street and the town or ZIP to put this job on the map, or drag the map to place the pin."
   - not found: "Saved. We couldn't find that address on the map. Check it, or drag the map to place the pin."
   - no answer: "Saved without a pin: the map lookup didn't answer. Save again in a moment, or drag the map to place the pin."
   An old pin is never kept when the address changed (it would now be wrong).

Unticked: no pin, source null (unchanged behaviour). A pin sent without the box is not saved.

**"The address changed"** means the normalized lookup line changed (`addressKey`: street, town, state, ZIP; case and spacing ignored; the unit or directions line does not count), the same test in the browser and on the server.

**In the small map (browser):** when the box is ticked and the person leaves an address field with enough address that differs from the last one looked up, the form asks `POST /api/geocode` (owner and office only; Zod body; returns `found` with lat, lng and the matched address, `not_found`, `not_enough` or `unavailable`). Found: the map recentres on the address at zoom 16, the pin sits there, and a line reads "Pin at <matched address>. Drag the map if it's off." Other answers show the matching line above. Dragging or pinching the map afterwards marks the pin as moved by hand (an answer to a lookup asked before that move doesn't override it); changing the address gives up the pin at once, and leaving the field looks it up again. A stored hand pin reads "Pin placed by hand."

**Privacy:** only the job's street address goes to the Census Bureau, from the server; no names, no job details.

## 5. Data

Migration **0021**: `jobs.site_pin_source text` null or `address` / `hand`; check: a source only with a pin (a pin may have no source: pins saved before 10 Dec). `grant update (site_pin_source)` to `authenticated` (column grants, 0001 pattern). Audit: added to `audit_field_policy` for `jobs`. Existing pins keep source null.

## 6. Acceptance

- Unit: the lookup reads a match, an empty match list, a malformed answer and a timeout correctly (injected fetch); the save decision covers every row of §4.
- Isolated: 0021's check and grant; audit coverage passes.
- Browser (dev server, live Census call): a new job with a real Winchester, VA address (far from the test company's Carlisle map location) and the box ticked, map untouched, saves a pin within 0.01° of the address's Census point; the small map moves there before saving; a pin dragged by hand survives a rename; a nonsense address saves with no pin and the "couldn't find" line.
- Chris on the phone: re-saving his Virginia job puts its pin in Virginia.
