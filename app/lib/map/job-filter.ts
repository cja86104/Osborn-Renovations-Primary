/**
 * What the Command Center map shows (spec 2026-12-09 §5.1): every job but Complete, narrowed by the filter the
 * owner picks. Pure functions, safe in the browser bundle.
 */
export type MapFilter = "all" | "active" | "upcoming" | "warranty";

export const MAP_FILTERS: readonly { key: MapFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "upcoming", label: "Upcoming" },
  { key: "warranty", label: "Warranty" },
];

/** Where the chosen filter is remembered on this device. */
export const MAP_FILTER_STORAGE_KEY = "osborn.map-filter";

const FILTER_STATUSES: Record<Exclude<MapFilter, "all">, readonly string[]> = {
  active: ["in_progress", "on_hold", "punch_list"],
  upcoming: ["pre_construction", "scheduled"],
  warranty: ["warranty"],
};

/** Complete jobs never appear on the map. */
export function jobOnMap(status: string): boolean {
  return status !== "complete";
}

export function jobMatchesFilter(status: string, filter: MapFilter): boolean {
  if (!jobOnMap(status)) return false;
  return filter === "all" || FILTER_STATUSES[filter].includes(status);
}

export function filterCounts(jobs: readonly { status: string }[]): Record<MapFilter, number> {
  const counts: Record<MapFilter, number> = { all: 0, active: 0, upcoming: 0, warranty: 0 };
  for (const job of jobs) {
    for (const { key } of MAP_FILTERS) if (jobMatchesFilter(job.status, key)) counts[key] += 1;
  }
  return counts;
}

export function parseMapFilter(stored: string | null): MapFilter {
  return MAP_FILTERS.find((f) => f.key === stored)?.key ?? "all";
}

/** The remembered filter; All when storage is unavailable (private browsing), throws, or holds anything else. */
export function readMapFilter(storage: Pick<Storage, "getItem"> | null): MapFilter {
  if (storage === null) return "all";
  try {
    return parseMapFilter(storage.getItem(MAP_FILTER_STORAGE_KEY));
  } catch {
    return "all";
  }
}

/** Warranty columns are drawn a third as tall, so finished work stays out of the way. */
export function columnScale(status: string): number {
  return status === "warranty" ? 1 / 3 : 1;
}
