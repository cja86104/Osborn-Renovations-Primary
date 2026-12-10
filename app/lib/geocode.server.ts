import { z } from "zod";
import { geocodeLine } from "./job-site";
import type { JobAddressColumns } from "./job-site";

export { geocodeLine };

/**
 * Turns a job's street address into a map point with the US Census Bureau Geocoder (spec 2026-12-10 §3–4): free, no
 * key, US addresses only. Called from the server only (the service has no CORS) and only with the street address.
 */
export type GeocodeResult =
  | { status: "found"; lat: number; lng: number; matched: string }
  | { status: "not_found" }
  | { status: "not_enough" }
  | { status: "unavailable" };

const ENDPOINT = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const TIMEOUT_MS = 6000;

// Only the fields used are checked; anything else in the answer is ignored. x is the longitude, y the latitude.
const answerSchema = z.object({
  result: z.object({
    addressMatches: z.array(
      z.object({
        coordinates: z.object({ x: z.number().min(-180).max(180), y: z.number().min(-90).max(90) }),
        matchedAddress: z.string(),
      }),
    ),
  }),
});

export async function geocodeAddress(site: JobAddressColumns, fetchImpl: typeof fetch = fetch): Promise<GeocodeResult> {
  const line = geocodeLine(site);
  if (line === null) return { status: "not_enough" };
  const url = new URL(ENDPOINT);
  url.searchParams.set("address", line);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("format", "json");

  let body: unknown;
  try {
    const response = await fetchImpl(url.toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return { status: "unavailable" };
    body = await response.json();
  } catch {
    // No answer in time, no connection, or an answer that isn't JSON: the lookup didn't happen.
    return { status: "unavailable" };
  }

  const parsed = answerSchema.safeParse(body);
  const first = parsed.success ? parsed.data.result.addressMatches[0] : undefined;
  if (first === undefined) return { status: "not_found" };
  return { status: "found", lat: first.coordinates.y, lng: first.coordinates.x, matched: first.matchedAddress };
}
