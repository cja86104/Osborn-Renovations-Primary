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

/** A job drawn on the Command Center map: only jobs with a pin. */
export type MapJob = { id: string; name: string; status: string; lat: number; lng: number };

/** "214 Walnut St, Rear entrance, Carlisle, PA 17013"; null when no part is set. */
export function formatJobAddress(site: JobAddressColumns): string | null {
  const regionLine = [site.region, site.postal_code].filter((part): part is string => part !== null && part !== "").join(" ");
  const parts = [site.address_line1, site.address_line2, site.city, regionLine].filter(
    (part): part is string => part !== null && part !== "",
  );
  return parts.length === 0 ? null : parts.join(", ");
}
