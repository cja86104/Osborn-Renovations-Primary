// Spec 2026-12-10 §4: which pin a job is saved with. One case per rule.
import { describe, expect, it } from "vitest";
import type { GeocodeResult } from "~/lib/geocode.server";
import type { JobAddressColumns, JobSite } from "~/lib/job-site";
import { PIN_NOTICES, resolveJobPin, type JobSiteInput } from "~/lib/job-site.server";

const ADDRESS: JobAddressColumns = { address_line1: "214 Walnut St", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013" };
const FOUND: GeocodeResult = { status: "found", lat: 40.20154, lng: -77.19312, matched: "214 WALNUT ST, CARLISLE, PA, 17013" };
const input = (over: Partial<JobSiteInput> = {}): JobSiteInput => ({ ...ADDRESS, onMap: true, handPin: null, ...over });
const storedAt = (source: "address" | "hand" | null, site: Partial<JobSite> = {}) => ({
  site: { ...ADDRESS, site_lat: 39.1, site_lng: -78.1, ...site },
  source,
});

/** A lookup that records what it was asked and answers `result`. */
function lookup(result: GeocodeResult) {
  const asked: JobAddressColumns[] = [];
  return {
    asked,
    run: (site: JobAddressColumns): Promise<GeocodeResult> => {
      asked.push(site);
      return Promise.resolve(result);
    },
  };
}

describe("resolveJobPin", () => {
  it("1 · a pin moved by hand in this form is saved as hand, with no lookup", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input({ handPin: { lat: 39.5, lng: -78.5 } }), null, geo.run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: 39.5, site_lng: -78.5 }, source: "hand", notice: null });
    expect(geo.asked).toHaveLength(0);
  });

  it("2 · a stored hand pin is kept when the address is unchanged, with no lookup", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input(), storedAt("hand"), geo.run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: 39.1, site_lng: -78.1 }, source: "hand", notice: null });
    expect(geo.asked).toHaveLength(0);
  });

  it("2 · a stored address pin is kept when the address is unchanged, with no lookup (Chris, 10 Dec)", async () => {
    const geo = lookup({ status: "unavailable" });
    const result = await resolveJobPin(input(), storedAt("address"), geo.run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: 39.1, site_lng: -78.1 }, source: "address", notice: null });
    expect(geo.asked).toHaveLength(0);
  });

  it("2 · changing only the unit or directions line, or the capitals, keeps the pin (review 5)", async () => {
    const geo = lookup(FOUND);
    const edited = input({ address_line2: "Rear entrance", city: "CARLISLE" });
    const result = await resolveJobPin(edited, storedAt("hand"), geo.run);
    expect(result.source).toBe("hand");
    expect(result.site).toMatchObject({ site_lat: 39.1, site_lng: -78.1, address_line2: "Rear entrance" });
    expect(geo.asked).toHaveLength(0);
  });

  it("3 · a stored address pin is looked up again once the address changes", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input(), storedAt("address", { address_line1: "9 Old Rd" }), geo.run);
    expect(result.source).toBe("address");
    expect(result.site).toMatchObject({ site_lat: 40.20154, site_lng: -77.19312 });
    expect(geo.asked).toHaveLength(1);
  });

  it("3 · a stored hand pin is looked up again once the address changes", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input(), storedAt("hand", { address_line1: "9 Old Rd" }), geo.run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: 40.20154, site_lng: -77.19312 }, source: "address", notice: null });
    expect(geo.asked).toEqual([ADDRESS]);
  });

  it("3 · a pin saved before 10 Dec (no source) is looked up again, which fixes the wrong ones", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input(), storedAt(null), geo.run);
    expect(result.site).toMatchObject({ site_lat: 40.20154, site_lng: -77.19312 });
    expect(result.source).toBe("address");
    expect(geo.asked).toHaveLength(1);
  });

  it("3 · a new job is pinned at its address", async () => {
    const result = await resolveJobPin(input(), null, lookup(FOUND).run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: 40.20154, site_lng: -77.19312 }, source: "address", notice: null });
  });

  it("3 · not found saves without a pin and says so; the old pin is never kept", async () => {
    const result = await resolveJobPin(input(), storedAt("address", { address_line1: "9 Old Rd" }), lookup({ status: "not_found" }).run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: null, site_lng: null }, source: null, notice: "not_found" });
    expect(PIN_NOTICES.not_found).toBe("Saved. We couldn't find that address on the map. Check it, or drag the map to place the pin.");
  });

  it("3 · not enough address saves without a pin and says what to add", async () => {
    const result = await resolveJobPin(input({ address_line1: null }), null, lookup({ status: "not_enough" }).run);
    expect(result.site).toMatchObject({ site_lat: null, site_lng: null });
    expect(result.notice).toBe("not_enough");
    expect(PIN_NOTICES.not_enough).toBe("Saved. Add the street and the town or ZIP to put this job on the map, or drag the map to place the pin.");
  });

  it("3 · no answer from the service saves without a pin and says so", async () => {
    const result = await resolveJobPin(input(), null, lookup({ status: "unavailable" }).run);
    expect(result.site).toMatchObject({ site_lat: null, site_lng: null });
    expect(result.source).toBeNull();
    expect(result.notice).toBe("unavailable");
    expect(PIN_NOTICES.unavailable).toBe(
      "Saved without a pin: the map lookup didn't answer. Save again in a moment, or drag the map to place the pin.",
    );
  });

  it("unticked: no pin, no lookup, whatever is stored", async () => {
    const geo = lookup(FOUND);
    const result = await resolveJobPin(input({ onMap: false }), storedAt("hand"), geo.run);
    expect(result).toEqual({ site: { ...ADDRESS, site_lat: null, site_lng: null }, source: null, notice: null });
    expect(geo.asked).toHaveLength(0);
  });
});
