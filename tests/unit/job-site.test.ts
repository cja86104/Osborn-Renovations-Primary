import { describe, expect, it } from "vitest";
import { formatJobAddress } from "~/lib/job-site";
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

describe("jobSiteSchema", () => {
  const base = { address_line1: "214 Walnut St", address_line2: "", city: "Carlisle", region: "PA", postal_code: "17013", lat: "", lng: "" };
  it("trims text and turns blanks into null", () => {
    expect(jobSiteSchema.parse({ ...base, address_line1: "  214 Walnut St ", address_line2: "   " })).toEqual({
      address_line1: "214 Walnut St",
      address_line2: null,
      city: "Carlisle",
      region: "PA",
      postal_code: "17013",
      site_lat: null,
      site_lng: null,
    });
  });
  it("takes a pin as both coordinates", () => {
    expect(jobSiteSchema.parse({ ...base, lat: "40.2015", lng: "-77.1889" })).toMatchObject({ site_lat: 40.2015, site_lng: -77.1889 });
  });
  it("refuses half a pin and coordinates out of range", () => {
    expect(jobSiteSchema.safeParse({ ...base, lat: "40.2", lng: "" }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, lat: "91", lng: "0" }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, lat: "0", lng: "181" }).success).toBe(false);
  });
  it("accepts a pin at 0, 0", () => {
    expect(jobSiteSchema.parse({ ...base, lat: "0", lng: "0" })).toMatchObject({ site_lat: 0, site_lng: 0 });
  });
  it("refuses text longer than the database allows", () => {
    expect(jobSiteSchema.safeParse({ ...base, city: "x".repeat(121) }).success).toBe(false);
    expect(jobSiteSchema.safeParse({ ...base, postal_code: "1".repeat(21) }).success).toBe(false);
  });
});

describe("jobSiteSchema with 'Put this job on the map'", () => {
  const base = { address_line1: "", address_line2: "", city: "", region: "", postal_code: "" };
  it("refuses the box ticked without a pin, so a pin is never dropped silently", () => {
    const result = jobSiteSchema.safeParse({ ...base, on_map: "on", lat: "", lng: "" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("The map hasn't placed the pin yet. Wait for it, then save again.");
  });
  it("takes the pin when the box is ticked and the pin is there", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "on", lat: "40.2", lng: "-77.1" })).toMatchObject({ site_lat: 40.2, site_lng: -77.1 });
  });
  it("box not ticked means no pin, whatever was sent", () => {
    expect(jobSiteSchema.parse({ ...base, on_map: "", lat: "40.2", lng: "-77.1" })).toMatchObject({ site_lat: null, site_lng: null });
  });
});
