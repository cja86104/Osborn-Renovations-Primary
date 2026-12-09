import { describe, expect, it } from "vitest";
import { JOB_STATUSES } from "~/lib/jobs";
import {
  columnScale,
  filterCounts,
  jobMatchesFilter,
  jobOnMap,
  MAP_FILTER_STORAGE_KEY,
  MAP_FILTERS,
  type MapFilter,
  parseMapFilter,
  readMapFilter,
} from "~/lib/map/job-filter";

describe("jobOnMap", () => {
  it("leaves only Complete jobs off the map", () => {
    for (const status of JOB_STATUSES) expect(jobOnMap(status), status).toBe(status !== "complete");
  });
});

describe("jobMatchesFilter", () => {
  const table: Record<MapFilter, string[]> = {
    all: ["pre_construction", "scheduled", "in_progress", "on_hold", "punch_list", "warranty"],
    active: ["in_progress", "on_hold", "punch_list"],
    upcoming: ["pre_construction", "scheduled"],
    warranty: ["warranty"],
  };
  for (const filter of Object.keys(table) as MapFilter[]) {
    it(`${filter} shows exactly its statuses`, () => {
      for (const status of JOB_STATUSES) expect(jobMatchesFilter(status, filter), status).toBe(table[filter].includes(status));
    });
  }
});

describe("MAP_FILTERS", () => {
  it("lists the four filters in order", () => {
    expect(MAP_FILTERS).toEqual([
      { key: "all", label: "All" },
      { key: "active", label: "Active" },
      { key: "upcoming", label: "Upcoming" },
      { key: "warranty", label: "Warranty" },
    ]);
  });
});

describe("filterCounts", () => {
  it("counts one job per status into each filter", () => {
    expect(filterCounts(JOB_STATUSES.map((status) => ({ status })))).toEqual({ all: 6, active: 3, upcoming: 2, warranty: 1 });
  });
  it("is all zeros with no jobs", () => {
    expect(filterCounts([])).toEqual({ all: 0, active: 0, upcoming: 0, warranty: 0 });
  });
});

describe("remembered filter", () => {
  it("uses its own storage key", () => {
    expect(MAP_FILTER_STORAGE_KEY).toBe("osborn.map-filter");
  });
  it("parses a known value and falls back to All for anything else", () => {
    expect(parseMapFilter("warranty")).toBe("warranty");
    expect(parseMapFilter("archive")).toBe("all");
    expect(parseMapFilter(null)).toBe("all");
  });
  it("falls back to All when storage is missing or throws", () => {
    expect(readMapFilter(null)).toBe("all");
    expect(
      readMapFilter({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("all");
    expect(readMapFilter({ getItem: () => "upcoming" })).toBe("upcoming");
  });
});

describe("columnScale", () => {
  it("draws Warranty columns a third as tall", () => {
    expect(columnScale("warranty")).toBe(1 / 3);
    expect(columnScale("in_progress")).toBe(1);
  });
});
