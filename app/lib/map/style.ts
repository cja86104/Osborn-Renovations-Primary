import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import { brandShades, fromOklch, parseHexColor, toOklch } from "~/lib/theme/brand";

/**
 * Vector tiles and fonts from the OpenFreeMap public instance (free, no key; provided as-is and may change).
 * Addresses read from https://tiles.openfreemap.org/styles/liberty on 8 Dec 2026. That style's sources carry
 * no attribution, so the OpenStreetMap credit is declared here and shown by the map's attribution control.
 */
const OPENFREEMAP_TILES = "https://tiles.openfreemap.org/planet";
const OPENFREEMAP_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ' +
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> ' +
  'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

/**
 * Elevation for the relief: the AWS Open Data Terrain Tiles (Mapzen Joerd, Terrarium encoding). Free, no key;
 * attribution is required for display (https://registry.opendata.aws/terrain-tiles/). Checked 8 Dec 2026.
 */
export const TERRAIN_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRAIN_ATTRIBUTION =
  'Terrain: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Mapzen Terrain Tiles on AWS</a>';

/** True for a MapLibre error raised by the terrain source: relief is optional, so the map carries on without it. */
export function isTerrainError(event: object): boolean {
  // MapLibre adds sourceId to errors raised while loading a source's tiles; the event type does not declare it.
  return "sourceId" in event && event.sourceId === "terrain";
}

/** The map's colors, shared by the 3D style and the flat (no-WebGL) map. */
export type MapColors = {
  background: string;
  land: string;
  residential: string;
  water: string;
  boundary: string;
  roadMinor: string;
  roadMajor: string;
  highway: string;
  label: string;
  reliefShadow: string;
  reliefHighlight: string;
  reliefAccent: string;
};

/** Cream roads and muted labels stay fixed: they are text-like and must read on any brand's dark ground. */
const CREAM = "239, 230, 214";
const LABEL = "#A9B6C8";

function rgba(hex: string, alpha: number): string {
  const full = parseHexColor(hex) ?? "#5D636B";
  const channels = [1, 3, 5].map((i) => Number.parseInt(full.slice(i, i + 2), 16)).join(", ");
  return `rgba(${channels}, ${String(alpha)})`;
}

/**
 * The map's colors from the installation's brand (company settings): land and water in the primary's dark
 * shades, boundaries, highways and the relief light in the accent. Osborn's navy and tan give the locked look.
 */
export function mapColors(brand: { primary: string; secondary: string }): MapColors {
  const shades = brandShades(brand.primary);
  const hue = toOklch(brand.primary);
  return {
    background: shades.deep,
    land: shades.glow,
    residential: fromOklch({ l: 0.31, c: Math.min(hue.c, 0.07), h: hue.h }),
    water: fromOklch({ l: 0.31, c: Math.min(hue.c, 0.07), h: hue.h }),
    boundary: rgba(brand.secondary, 0.28),
    roadMinor: `rgba(${CREAM}, 0.18)`,
    roadMajor: `rgba(${CREAM}, 0.32)`,
    highway: rgba(brand.secondary, 0.6),
    label: LABEL,
    reliefShadow: fromOklch({ l: 0.13, c: Math.min(hue.c, 0.03), h: hue.h }),
    reliefHighlight: rgba(brand.secondary, 0.55),
    reliefAccent: shades.glow,
  };
}

/** OpenFreeMap / OpenMapTiles road and place classes drawn on the map. */
export const ROAD_CLASSES = {
  minor: ["minor", "service", "tertiary"],
  major: ["secondary", "primary", "trunk"],
  highway: ["motorway"],
} as const;
export const PLACE_CLASSES = ["city", "town", "village"] as const;

const classIn = (...classes: readonly string[]): ExpressionSpecification => ["in", ["get", "class"], ["literal", classes]];

/** The Command Center map: dark land and water in the brand's primary, faint roads, accent highways, muted place names. */
export function commandMapStyle(colors: MapColors): StyleSpecification {
  return {
    version: 8,
    glyphs: OPENFREEMAP_GLYPHS,
    sources: {
      openmaptiles: { type: "vector", url: OPENFREEMAP_TILES, attribution: ATTRIBUTION },
      terrain: {
        type: "raster-dem",
        tiles: [TERRAIN_TILES],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 15,
        attribution: TERRAIN_ATTRIBUTION,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": colors.background } },
      {
        id: "landcover",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        paint: { "fill-color": colors.land, "fill-opacity": 0.8 },
      },
      {
        // Dark relief lit in tan from the northwest, like the locked mockup's terrain.
        id: "hillshade",
        type: "hillshade",
        source: "terrain",
        paint: {
          "hillshade-shadow-color": colors.reliefShadow,
          "hillshade-highlight-color": colors.reliefHighlight,
          "hillshade-accent-color": colors.reliefAccent,
          "hillshade-exaggeration": 0.65,
          "hillshade-illumination-direction": 315,
        },
      },
      {
        id: "residential",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: classIn("residential", "suburb", "neighbourhood"),
        paint: { "fill-color": colors.residential, "fill-opacity": 0.35 },
      },
      {
        id: "water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        paint: { "fill-color": colors.water },
      },
      {
        id: "waterway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: { "line-color": colors.water, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.6, 14, 3] },
      },
      {
        id: "boundary",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        filter: ["<=", ["get", "admin_level"], 6],
        paint: { "line-color": colors.boundary, "line-width": 1, "line-dasharray": [3, 2] },
      },
      {
        id: "roads-minor",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: classIn(...ROAD_CLASSES.minor),
        paint: {
          "line-color": colors.roadMinor,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 16, 3],
        },
      },
      {
        id: "roads-major",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: classIn(...ROAD_CLASSES.major),
        paint: {
          "line-color": colors.roadMajor,
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.6, 16, 5],
        },
      },
      {
        id: "roads-highway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: classIn(...ROAD_CLASSES.highway),
        paint: {
          "line-color": colors.highway,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 16, 7],
        },
      },
      {
        id: "places",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        filter: classIn(...PLACE_CLASSES),
        layout: {
          "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["match", ["get", "class"], "city", 15, "town", 13, 11],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.12,
        },
        paint: { "text-color": colors.label, "text-halo-color": colors.background, "text-halo-width": 1.4 },
      },
    ],
  };
}
