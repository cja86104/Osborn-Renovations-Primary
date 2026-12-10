import { z } from "zod";
import type { JobSite } from "./job-site";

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

/** The job form's address and pin fields (form names `lat` / `lng` for the pin). */
export const jobSiteSchema = z
  .object({
    address_line1: optionalText(120),
    address_line2: optionalText(120),
    city: optionalText(120),
    region: optionalText(120),
    postal_code: optionalText(20),
    lat: coordinate(90),
    lng: coordinate(180),
    // "Put this job on the map": "on" when ticked, "" when not; absent for callers that send only a pin.
    on_map: z.string().optional(),
  })
  .refine((v) => (v.lat === null) === (v.lng === null), { error: "Place the pin on the map again.", path: ["lat"] })
  // Ticked but no pin yet (the map hadn't loaded): refuse rather than save the job without its pin.
  .refine((v) => v.on_map !== "on" || v.lat !== null, {
    error: "The map hasn't placed the pin yet. Wait for it, then save again.",
    path: ["lat"],
  })
  .transform((v): JobSite => {
    const pinned = v.on_map === undefined || v.on_map === "on";
    return {
      address_line1: v.address_line1,
      address_line2: v.address_line2,
      city: v.city,
      region: v.region,
      postal_code: v.postal_code,
      site_lat: pinned ? v.lat : null,
      site_lng: pinned ? v.lng : null,
    };
  });
