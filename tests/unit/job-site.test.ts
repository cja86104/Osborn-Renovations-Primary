import { describe, expect, it } from "vitest";
import { addressKey, formatJobAddress } from "~/lib/job-site";
import { jobSiteSchema } from "~/lib/job-site.server";

const EMPTY = { address_line1: null, address_line2: null, city: null, region: null, postal_code: null };

describe("formatJobAddress", () => {
  it("joins the parts the way an envelope reads", () => {
    expect(formatJobAddress({ address_line1: "214 Walnut St", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013" })).toBe(
      "214 Walnut St, Carlisle, PA 17013",
    );
    expect(
      formatJobAddress({ address_line1: "214 Walnut St", address_line2: "Rear entrance", city: "Carlisle", region: "PA", postal_code: null }),
    ).toBe("214 Walnut St, Rear entrance, Carlisle, PA");
    expect(formatJobAddress({ ...EMPTY, city: "Carlisle" })).toBe("Carlisle");
  });
  it("is null when nothing is set", () => {
    expect(formatJobAddress(EMPTY)).toBeNull();
  });
});

describe("addressKey", () => {
  const walnut = { address_line1: "214 Walnut St", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013" };
  it("ignores case, spacing and the unit or directions line", () => {
    expect(addressKey({ ...walnut, address_line1: " 214  WALNUT st", address_line2: "Rear entrance" })).toBe(addressKey(walnut));
  });
  it("is empty when there is not enough address to look up", () => {
    expect(addressKey({ ...walnut, address_line1: null })).toBe("");
  });
});

describe("jobSiteSchema", () => {
  const base = { address_line1: "214 Walnut St", address_line2: "", city: "Carlisle", region: "PA", postal_code: "17013", lat: "", lng: "" };
  it("trims text and turns blanks into null", () => {
    expect(jobSiteSchema.parse({ ...base, address_line1: "  214 Walnut St ", address_line2: "   " })).toEqual({
      address_line1: "214 Walnut St",
      address_line2: null,
      city: "Carlisle",
      region: "PA",
      postal_code: "17013",
      onMap: false,
      handPin: null,
    });
  });
  it("a pin sent without 'Put this job on the map' is not saved", () => {
    expect(jobSiteSchema.parse({ ...base, lat: "40.2015", lng: "-77.1889" })).toMatchObject({ onMap: false, handPin: null });
  });
  it("refuses half a pin and coordinates out of range", () => {
    expect(jobSiteSchema.safeParse({ ...base, lat: "40.2", lng: "" }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, lat: "91", lng: "0" }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, lat: "0", lng: "181" }).success).toBe(false);
  });
  it("accepts a hand-placed pin at 0, 0", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "on", pin_source: "hand", pin_line: "214 Walnut St, Carlisle, PA 17013", lat: "0", lng: "0" })).toMatchObject({
      handPin: { lat: 0, lng: 0 },
    });
  });
  it("refuses text longer than the database allows", () => {
    expect(jobSiteSchema.safeParse({ ...base, city: "x".repeat(121) }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, postal_code: "1".repeat(21) }).success).toBe(false);
  });
});

describe("jobSiteSchema with 'Put this job on the map' (spec 2026-12-10)", () => {
  const base = { address_line1: "", address_line2: "", city: "", region: "", postal_code: "" };
  it("accepts the box ticked without a pin: the server finds it from the address", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "on", lat: "", lng: "" })).toMatchObject({ onMap: true, handPin: null });
  });
  it("a pin the person moved by hand is kept as theirs", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "on", pin_source: "hand", lat: "40.2", lng: "-77.1" })).toMatchObject({
      onMap: true,
      handPin: { lat: 40.2, lng: -77.1 },
    });
  });
  it("the map's center is not a pin unless the person moved it (the Mt Holly Springs bug)", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "on", lat: "40.2", lng: "-77.1" })).toMatchObject({ onMap: true, handPin: null });
    expect(jobSiteSchema.parse({ ...base, on_map: "on", pin_source: "address", lat: "40.2", lng: "-77.1" })).toMatchObject({
      handPin: null,
    });
  });
  it("box not ticked means no pin, whatever was sent", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "", pin_source: "hand", lat: "40.2", lng: "-77.1" })).toMatchObject({
      onMap: false,
      handPin: null,
    });
  });
  it("a hand pin placed for another address is not taken: the address changed after the drag (review 1)", () => {
    const walnut = { address_line1: "214 Walnut St", address_line2: "", city: "Carlisle", region: "PA", postal_code: "17013" };
    const sent = { ...walnut, on_map: "on", pin_source: "hand", lat: "40.2", lng: "-77.1" };
    expect(jobSiteSchema.parse({ ...sent, pin_line: "50 W High St, Carlisle, PA 17013" })).toMatchObject({ handPin: null });
    expect(jobSiteSchema.parse({ ...sent })).toMatchObject({ handPin: null });
    expect(jobSiteSchema.parse({ ...sent, pin_line: "  214 walnut st,  CARLISLE, pa 17013 " })).toMatchObject({
      handPin: { lat: 40.2, lng: -77.1 },
    });
    expect(jobSiteSchema.parse({ ...sent, address_line2: "Rear entrance", pin_line: "214 Walnut St, Carlisle, PA 17013" })).toMatchObject({
      handPin: { lat: 40.2, lng: -77.1 },
    });
  });
  it("refuses an unknown pin source", () => {
    expect(jobSiteSchema.safeParse({ ...base, on_map: "on", pin_source: "gps", lat: "40.2", lng: "-77.1" }).success).toBe(false);
  });
});
