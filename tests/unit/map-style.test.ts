import { describe, expect, it } from "vitest";
import { commandMapStyle, isTerrainError, TERRAIN_ATTRIBUTION, TERRAIN_TILES } from "~/lib/map/style";

describe("commandMapStyle", () => {
  const style = commandMapStyle();

  it("is a MapLibre style version 8", () => {
    expect(style.version).toBe(8);
  });

  it("paints the background deep navy", () => {
    const background = style.layers.find((l) => l.type === "background");
    expect(background?.paint).toMatchObject({ "background-color": "#081426" });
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
