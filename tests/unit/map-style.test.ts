import { describe, expect, it } from "vitest";
import { commandMapStyle, isTerrainError, mapColors, TERRAIN_ATTRIBUTION, TERRAIN_TILES } from "~/lib/map/style";
import { brandShades } from "~/lib/theme/brand";

const OSBORN = mapColors({ primary: "#0F2340", secondary: "#C8A878" });

describe("commandMapStyle", () => {
  const style = commandMapStyle(OSBORN);

  it("is a MapLibre style version 8", () => {
    expect(style.version).toBe(8);
  });

  it("paints the background in the brand's deep shade (navy for Osborn)", () => {
    const background = style.layers.find((l) => l.type === "background");
    expect(background?.paint).toMatchObject({ "background-color": brandShades("#0F2340").deep });
  });

  it("only uses sources it declares", () => {
    for (const layer of style.layers) {
      if ("source" in layer) expect(Object.keys(style.sources)).toContain(layer.source);
    }
  });

  it("shows no point-of-interest icons", () => {
    for (const layer of style.layers) {
      if (layer.type === "symbol") expect(layer.layout?.["icon-image"]).toBeUndefined();
    }
  });

  it("credits OpenStreetMap on the vector source", () => {
    const source = style.sources.openmaptiles;
    expect(source?.type).toBe("vector");
    expect(source !== undefined && "attribution" in source ? source.attribution : "").toMatch(/OpenStreetMap/);
  });

  it("draws terrain relief from the AWS Terrain Tiles (Terrarium)", () => {
    const terrain = style.sources.terrain;
    expect(terrain?.type).toBe("raster-dem");
    expect(terrain !== undefined && "encoding" in terrain ? terrain.encoding : undefined).toBe("terrarium");
    expect(terrain !== undefined && "tiles" in terrain ? terrain.tiles : undefined).toEqual([TERRAIN_TILES]);
    expect(TERRAIN_TILES).toBe("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png");
  });

  it("puts the hillshade above the land and below the water", () => {
    const ids = style.layers.map((l) => l.id);
    expect(ids).toContain("hillshade");
    expect(ids.indexOf("hillshade")).toBeGreaterThan(ids.indexOf("landcover"));
    expect(ids.indexOf("hillshade")).toBeLessThan(ids.indexOf("water"));
    expect(style.layers.find((l) => l.id === "hillshade")?.type).toBe("hillshade");
  });

  it("credits the terrain data as its terms require", () => {
    const terrain = style.sources.terrain;
    expect(terrain !== undefined && "attribution" in terrain ? terrain.attribution : "").toBe(TERRAIN_ATTRIBUTION);
    expect(TERRAIN_ATTRIBUTION).toContain("https://github.com/tilezen/joerd/blob/master/docs/attribution.md");
  });
});

describe("isTerrainError", () => {
  it("recognises errors from the terrain source only", () => {
    expect(isTerrainError({ sourceId: "terrain" })).toBe(true);
    expect(isTerrainError({ sourceId: "openmaptiles" })).toBe(false);
    expect(isTerrainError({})).toBe(false);
  });
});

describe("mapColors", () => {
  const forest = mapColors({ primary: "#1B5E20", secondary: "#B87333" });

  it("draws the land and background from the primary brand color", () => {
    expect(forest.background).toBe(brandShades("#1B5E20").deep);
    expect(forest.land).toBe(brandShades("#1B5E20").glow);
    expect(forest.background).not.toBe(OSBORN.background);
  });

  it("draws boundaries, highways and the relief light in the accent color", () => {
    for (const key of ["boundary", "highway", "reliefHighlight"] as const) expect(forest[key]).toMatch(/^rgba\(184, 115, 51, /);
  });

  it("puts the colors into the style it builds", () => {
    const background = commandMapStyle(forest).layers.find((l) => l.type === "background");
    expect(background !== undefined && "paint" in background ? background.paint : null).toEqual({ "background-color": forest.background });
  });
});
