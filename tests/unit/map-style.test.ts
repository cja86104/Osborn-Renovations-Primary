import { describe, expect, it } from "vitest";
import { commandMapStyle } from "~/lib/map/style";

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
});
