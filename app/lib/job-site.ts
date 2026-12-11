/** A job's address parts as stored (0018). Safe in the browser bundle (no zod here; see job-site.server.ts). */
export type JobAddressColumns = {
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
};

/** Address and pin, as saved by the job form. */
export type JobSite = JobAddressColumns & { site_lat: number | null; site_lng: number | null };

/** How a job's pin was set (0021): looked up from its address, or placed by moving the map. */
export type PinSource = "address" | "hand";

/** A job drawn on the Command Center map: only jobs with a pin. */
export type MapJob = { id: string; name: string; status: string; lat: number; lng: number };

function present(value: string | null): value is string {
  return value !== null && value.trim() !== "";
}

/**
 * The line sent to the address lookup (spec 2026-12-10 §4): "214 Walnut St, Carlisle, PA 17013". The unit or
 * directions line is never sent. Null unless there is a street and either a ZIP or both a town and a state.
 */
export function geocodeLine(site: JobAddressColumns): string | null {
  if (!present(site.address_line1)) return null;
  if (!present(site.postal_code) && !(present(site.city) && present(site.region))) return null;
  const stateZip = [site.region, site.postal_code].filter(present).map((part) => part.trim()).join(" ");
  return [site.address_line1, site.city, stateZip].filter(present).map((part) => part.trim()).join(", ");
}

/**
 * A lookup line compared the way people mean it: case and spacing don't count. Only A–Z are lowercased, exactly as
 * the database's address_key() does (0029), so the two agree whatever the database's locale.
 */
export function normalizeLine(line: string | null | undefined): string {
  return (line ?? "").trim().replace(/\s+/g, " ").replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/**
 * What "the address changed" means for the pin, in the browser and on the server alike (spec 2026-12-10 §4): the
 * lookup line, normalized. The unit or directions line, case and spacing don't count; "" when there isn't enough.
 */
export function addressKey(site: JobAddressColumns): string {
  return normalizeLine(geocodeLine(site));
}

/** "214 Walnut St, Rear entrance, Carlisle, PA 17013"; null when no part is set. */
export function formatJobAddress(site: JobAddressColumns): string | null {
  const regionLine = [site.region, site.postal_code].filter((part): part is string => part !== null && part !== "").join(" ");
  const parts = [site.address_line1, site.address_line2, site.city, regionLine].filter(
    (part): part is string => part !== null && part !== "",
  );
  return parts.length === 0 ? null : parts.join(", ");
}
