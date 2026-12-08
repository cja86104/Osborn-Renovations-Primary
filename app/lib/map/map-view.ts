import { z } from "zod";

/** Where the office map opens: the owner-set center and zoom (company_settings, migration 0007). */
export type MapView = { lat: number; lng: number; zoom: number };

type MapViewColumns = {
  map_center_lat: number | string | null;
  map_center_lng: number | string | null;
  map_zoom: number | string | null;
};

const mapViewSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  zoom: z.coerce.number().min(3).max(18),
});

/** The map view, or null until the owner has set all three values. Throws on out-of-range values. */
export function parseMapView(row: MapViewColumns): MapView | null {
  if (row.map_center_lat === null || row.map_center_lng === null || row.map_zoom === null) return null;
  return mapViewSchema.parse({ lat: row.map_center_lat, lng: row.map_center_lng, zoom: row.map_zoom });
}
