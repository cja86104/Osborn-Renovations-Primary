import { z } from "zod";
import type { GeocodeResult } from "./geocode.server";
import { addressKey, normalizeLine, type JobAddressColumns, type JobSite, type PinSource } from "./job-site";

/** Text field: trimmed, blank → null, at most `max` characters (the 0018 column checks). */
function optionalText(max: number) {
  return z
    .string()
    .nullish()
    .transform((value) => {
      const trimmed = (value ?? "").trim();
      return trimmed === "" ? null : trimmed;
    })
    .refine((value) => value === null || value.length <= max, { error: `Use ${String(max)} characters or fewer.` });
}

/** Coordinate field from the pin picker: blank → null, otherwise a finite number within ±limit. */
function coordinate(limit: number) {
  return z
    .string()
    .nullish()
    .transform((value, ctx) => {
      const trimmed = (value ?? "").trim();
      if (trimmed === "") return null;
      const number = Number(trimmed);
      if (!Number.isFinite(number) || Math.abs(number) > limit) {
        ctx.addIssue({ code: "custom", message: "Place the pin on the map again." });
        return z.NEVER;
      }
      return number;
    });
}

/**
 * What the job form says about the address and pin (spec 2026-12-10 §4). `handPin` is set only when the person moved
 * the small map (`pin_source=hand`) for the address now in the form (`pin_line`): the map's own center is never taken
 * as a pin, and a pin dragged for one address is never saved against another.
 */
export type JobSiteInput = JobAddressColumns & { onMap: boolean; handPin: { lat: number; lng: number } | null };

const addressFields = {
  address_line1: optionalText(120),
  address_line2: optionalText(120),
  city: optionalText(120),
  region: optionalText(120),
  postal_code: optionalText(20),
};

/** Just the address (the `/api/geocode` body); same limits as the job form. */
export const jobAddressSchema = z.object(addressFields);

/** The job form's address and pin fields (form names `lat` / `lng` for the pin). */
export const jobSiteSchema = z
  .object({
    ...addressFields,
    lat: coordinate(90),
    lng: coordinate(180),
    // "Put this job on the map": "on" when ticked, "" when not; absent for callers that send only a pin.
    on_map: z.string().optional(),
    // How the small map's pin got there: "hand" when the person moved the map, otherwise looked up or untouched.
    pin_source: z.enum(["hand", "address", ""]).optional(),
    // The lookup line the hand pin was placed for (the form's address when the map was moved).
    pin_line: z.string().max(400).optional(),
  })
  .refine((v) => (v.lat === null) === (v.lng === null), { error: "Place the pin on the map again.", path: ["lat"] })
  .transform((v): JobSiteInput => {
    const address: JobAddressColumns = {
      address_line1: v.address_line1,
      address_line2: v.address_line2,
      city: v.city,
      region: v.region,
      postal_code: v.postal_code,
    };
    const onMap = v.on_map === "on";
    const placedForThisAddress = v.pin_source === "hand" && normalizeLine(v.pin_line) === addressKey(address);
    return {
      ...address,
      onMap,
      handPin: onMap && placedForThisAddress && v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null,
    };
  });

/** What the job panel or New projects says after a save that couldn't place the pin (spec 2026-12-10 §4, word for word). */
export const PIN_NOTICES = {
  not_enough: "Saved. Add the street and the town or ZIP to put this job on the map, or drag the map to place the pin.",
  not_found: "Saved. We couldn't find that address on the map. Check it, or drag the map to place the pin.",
  unavailable: "Saved without a pin: the map lookup didn't answer. Save again in a moment, or drag the map to place the pin.",
} as const;

/** Why a save couldn't place the pin; a key of `PIN_NOTICES` (also the job panel's `?pin=` value after New projects). */
export type PinNotice = keyof typeof PIN_NOTICES;
export const pinNoticeSchema = z.enum(["not_enough", "not_found", "unavailable"]);

/**
 * The pin a job is saved with (spec 2026-12-10 §4): a pin moved by hand in this form; else a stored pin with a known
 * source (hand or address) while the address is unchanged (Chris, 10 Dec: a rename never waits on, or loses its pin
 * to, the lookup service); else the address looked up. When the lookup can't place it, the job saves without a pin (an
 * old pin would be wrong) and `notice` names why (`PIN_NOTICES` has the words).
 */
export async function resolveJobPin(
  input: JobSiteInput,
  stored: { site: JobSite; source: PinSource | null } | null,
  geocode: (site: JobAddressColumns) => Promise<GeocodeResult>,
): Promise<{ site: JobSite; source: PinSource | null; notice: PinNotice | null }> {
  const address: JobAddressColumns = {
    address_line1: input.address_line1,
    address_line2: input.address_line2,
    city: input.city,
    region: input.region,
    postal_code: input.postal_code,
  };
  const noPin = (notice: PinNotice | null) => ({ site: { ...address, site_lat: null, site_lng: null }, source: null, notice });
  if (!input.onMap) return noPin(null);
  if (input.handPin !== null) {
    return { site: { ...address, site_lat: input.handPin.lat, site_lng: input.handPin.lng }, source: "hand", notice: null };
  }
  if (
    stored !== null &&
    stored.source !== null &&
    stored.site.site_lat !== null &&
    stored.site.site_lng !== null &&
    addressKey(stored.site) === addressKey(address)
  ) {
    return { site: { ...address, site_lat: stored.site.site_lat, site_lng: stored.site.site_lng }, source: stored.source, notice: null };
  }
  const found = await geocode(address);
  if (found.status === "found") return { site: { ...address, site_lat: found.lat, site_lng: found.lng }, source: "address", notice: null };
  return noPin(found.status);
}
