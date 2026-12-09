import { describe, expect, it } from "vitest";
import { classIs, flatMapLabelRules, flatMapPaintRules, tileTemplateFrom } from "~/lib/map/flat-map";
import { mapColors } from "~/lib/map/style";

describe("tileTemplateFrom", () => {
  it("reads the tile address from OpenFreeMap's TileJSON", () => {
    const template = "https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf";
    expect(tileTemplateFrom({ tilejson: "3.0.0", tiles: [template], maxzoom: 14 })).toBe(template);
  });

  it("rejects a TileJSON pointing somewhere else", () => {
    expect(() => tileTemplateFrom({ tiles: ["https://evil.example/{z}/{x}/{y}.pbf"] })).toThrow();
  });

  it("rejects a response with no tiles", () => {
    expect(() => tileTemplateFrom({ tilejson: "3.0.0" })).toThrow();
  });
});

describe("classIs", () => {
  it("matches the listed feature classes only", () => {
    const highway = classIs("motorway");
    expect(highway(10, { props: { class: "motorway" } })).toBe(true);
    expect(highway(10, { props: { class: "minor" } })).toBe(false);
    expect(highway(10, { props: {} })).toBe(false);
  });
});

describe("flat map rules", () => {
  it("draws land, water, boundaries and three road classes, like the 3D style", () => {
    expect(flatMapPaintRules(mapColors({ primary: "#0F2340", secondary: "#C8A878" })).map((r) => r.id)).toEqual([
      "landcover",
      "water",
      "waterway",
      "boundary",
      "roads-minor",
      "roads-major",
      "roads-highway",
    ]);
  });

  it("labels places", () => {
    expect(flatMapLabelRules(mapColors({ primary: "#0F2340", secondary: "#C8A878" })).map((r) => r.dataLayer)).toEqual(["place"]);
  });
});
