import { describe, expect, it } from "vitest";
import { geocodeAddress, geocodeLine } from "~/lib/geocode.server";
import type { JobAddressColumns } from "~/lib/job-site";

const WALNUT: JobAddressColumns = {
  address_line1: "214 Walnut St",
  address_line2: "Rear entrance",
  city: "Carlisle",
  region: "PA",
  postal_code: "17013",
};

const MATCH = {
  result: {
    input: { address: { address: "214 Walnut St, Carlisle, PA 17013" } },
    addressMatches: [
      { coordinates: { x: -77.19312, y: 40.20154 }, matchedAddress: "214 WALNUT ST, CARLISLE, PA, 17013" },
    ],
  },
};

/** A fetch that records the URL and signal it was given and answers with `body` / `raw` text (or throws `failure`). */
function fakeFetch(answer: { body?: unknown; raw?: string; status?: number; failure?: Error }) {
  const calls: string[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const impl = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push(input instanceof Request ? input.url : String(input));
    signals.push(init?.signal);
    if (answer.failure !== undefined) return Promise.reject(answer.failure);
    return Promise.resolve(new Response(answer.raw ?? JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 }));
  };
  return { impl, calls, signals };
}

describe("geocodeLine", () => {
  it("joins street, town, state and ZIP and leaves out the unit or directions", () => {
    expect(geocodeLine(WALNUT)).toBe("214 Walnut St, Carlisle, PA 17013");
  });
  it("needs a street", () => {
    expect(geocodeLine({ ...WALNUT, address_line1: null })).toBeNull();
  });
  it("a street and a ZIP are enough", () => {
    expect(geocodeLine({ ...WALNUT, city: null, region: null })).toBe("214 Walnut St, 17013");
  });
  it("a street with a town but no state or ZIP is not enough", () => {
    expect(geocodeLine({ ...WALNUT, region: null, postal_code: null })).toBeNull();
  });
});

describe("geocodeAddress", () => {
  it("reads a match: x is the longitude, y the latitude", async () => {
    const fetch = fakeFetch({ body: MATCH });
    expect(await geocodeAddress(WALNUT, fetch.impl)).toEqual({
      status: "found",
      lat: 40.20154,
      lng: -77.19312,
      matched: "214 WALNUT ST, CARLISLE, PA, 17013",
    });
  });

  it("asks the Census geocoder for the one-line address on the current benchmark, as JSON", async () => {
    const fetch = fakeFetch({ body: MATCH });
    await geocodeAddress(WALNUT, fetch.impl);
    expect(fetch.calls).toHaveLength(1);
    const url = new URL(fetch.calls[0] ?? "");
    expect(`${url.origin}${url.pathname}`).toBe("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
    expect(url.searchParams.get("address")).toBe("214 Walnut St, Carlisle, PA 17013");
    expect(url.searchParams.get("benchmark")).toBe("Public_AR_Current");
    expect(url.searchParams.get("format")).toBe("json");
    expect(fetch.calls[0]).not.toContain("Rear");
  });

  it("every request carries an abort signal, so a slow service gives up (review 7)", async () => {
    const fetch = fakeFetch({ body: MATCH });
    await geocodeAddress(WALNUT, fetch.impl);
    expect(fetch.signals[0]).toBeInstanceOf(AbortSignal);
    expect(fetch.signals[0]?.aborted).toBe(false);
  });

  it("a number JSON can only spell as infinite is not_found", async () => {
    const raw = '{"result":{"addressMatches":[{"coordinates":{"x":1e999,"y":40.2},"matchedAddress":"X"}]}}';
    expect(await geocodeAddress(WALNUT, fakeFetch({ raw }).impl)).toEqual({ status: "not_found" });
  });

  it("no matches is not_found", async () => {
    const fetch = fakeFetch({ body: { result: { addressMatches: [] } } });
    expect(await geocodeAddress(WALNUT, fetch.impl)).toEqual({ status: "not_found" });
  });

  it("an answer in an unexpected shape is not_found", async () => {
    for (const body of [{}, { result: {} }, { result: { addressMatches: [{ coordinates: { x: "a", y: "b" } }] } }, "nope"]) {
      expect(await geocodeAddress(WALNUT, fakeFetch({ body }).impl)).toEqual({ status: "not_found" });
    }
  });

  it("coordinates outside the earth's range are not_found", async () => {
    const body = { result: { addressMatches: [{ coordinates: { x: -77.2, y: 95 }, matchedAddress: "X" }] } };
    expect(await geocodeAddress(WALNUT, fakeFetch({ body }).impl)).toEqual({ status: "not_found" });
  });

  it("a failed request, a timeout or an error status is unavailable", async () => {
    expect(await geocodeAddress(WALNUT, fakeFetch({ failure: new TypeError("fetch failed") }).impl)).toEqual({ status: "unavailable" });
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    expect(await geocodeAddress(WALNUT, fakeFetch({ failure: timeout }).impl)).toEqual({ status: "unavailable" });
    expect(await geocodeAddress(WALNUT, fakeFetch({ status: 503, body: {} }).impl)).toEqual({ status: "unavailable" });
  });

  it("an answer that isn't JSON is unavailable", async () => {
    const impl = (() => Promise.resolve(new Response("<html>busy</html>", { status: 200 }))) as typeof fetch;
    expect(await geocodeAddress(WALNUT, impl)).toEqual({ status: "unavailable" });
  });

  it("not enough address never calls the service", async () => {
    const fetch = fakeFetch({ body: MATCH });
    expect(await geocodeAddress({ ...WALNUT, address_line1: null }, fetch.impl)).toEqual({ status: "not_enough" });
    expect(fetch.calls).toHaveLength(0);
  });
});
