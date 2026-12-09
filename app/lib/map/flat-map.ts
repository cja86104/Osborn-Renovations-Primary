import { CenteredTextSymbolizer, LineSymbolizer, PolygonSymbolizer, type LabelRule, type PaintRule } from "protomaps-leaflet";
import { type MapColors, PLACE_CLASSES, ROAD_CLASSES } from "./style";

/** OpenFreeMap's TileJSON; its tile address carries a dated build path, so it is read at runtime. */
export const OPENFREEMAP_TILEJSON = "https://tiles.openfreemap.org/planet";

const TILE_HOST = "https://tiles.openfreemap.org/";

/**
 * The vector tile address template from OpenFreeMap's TileJSON. Throws on anything unexpected.
 * Checked by hand rather than with Zod: this runs in the browser, and Zod is kept out of client bundles.
 */
export function tileTemplateFrom(json: unknown): string {
  if (typeof json !== "object" || json === null || !("tiles" in json) || !Array.isArray(json.tiles)) {
    throw new Error("TileJSON has no tile list");
  }
  const template: unknown = json.tiles[0];
  if (typeof template !== "string" || !template.startsWith(TILE_HOST)) {
    throw new Error("TileJSON tile address is not on OpenFreeMap");
  }
  return template;
}

/** A feature filter matching OpenMapTiles `class` values. */
export function classIs(...classes: readonly string[]) {
  return (_zoom: number, feature: { props: Record<string, unknown> }): boolean => {
    const value = feature.props.class;
    return typeof value === "string" && classes.includes(value);
  };
}

/** The flat map's drawing rules: the same layers and colors as the 3D style (style.ts). */
export function flatMapPaintRules(colors: MapColors): PaintRule[] {
  return [
    { id: "landcover", dataLayer: "landcover", symbolizer: new PolygonSymbolizer({ fill: colors.land, opacity: 0.8 }) },
    { id: "water", dataLayer: "water", symbolizer: new PolygonSymbolizer({ fill: colors.water }) },
    { id: "waterway", dataLayer: "waterway", symbolizer: new LineSymbolizer({ color: colors.water, width: 1.5 }) },
    {
      id: "boundary",
      dataLayer: "boundary",
      symbolizer: new LineSymbolizer({ color: colors.boundary, width: 1, dash: [3, 2] }),
    },
    {
      id: "roads-minor",
      dataLayer: "transportation",
      filter: classIs(...ROAD_CLASSES.minor),
      symbolizer: new LineSymbolizer({ color: colors.roadMinor, width: 1 }),
    },
    {
      id: "roads-major",
      dataLayer: "transportation",
      filter: classIs(...ROAD_CLASSES.major),
      symbolizer: new LineSymbolizer({ color: colors.roadMajor, width: 2 }),
    },
    {
      id: "roads-highway",
      dataLayer: "transportation",
      filter: classIs(...ROAD_CLASSES.highway),
      symbolizer: new LineSymbolizer({ color: colors.highway, width: 3 }),
    },
  ];
}

/** Place names, uppercase in the HUD style. */
export function flatMapLabelRules(colors: MapColors): LabelRule[] {
  return [
    {
      dataLayer: "place",
      filter: classIs(...PLACE_CLASSES),
      symbolizer: new CenteredTextSymbolizer({
        labelProps: ["name:latin", "name"],
        textTransform: "uppercase",
        fill: colors.label,
        stroke: colors.background,
        width: 2,
        font: "600 12px sans-serif",
        letterSpacing: 1.5,
      }),
    },
  ];
}
