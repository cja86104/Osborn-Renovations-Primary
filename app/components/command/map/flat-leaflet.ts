import "leaflet/dist/leaflet.css";
import * as Leaflet from "leaflet";
import { leafletLayer } from "protomaps-leaflet";
import { accentColor, pageBrand } from "~/lib/map/accent-color";
import { flatMapLabelRules, flatMapPaintRules, OPENFREEMAP_TILEJSON, tileTemplateFrom } from "~/lib/map/flat-map";
import type { MapView } from "~/lib/map/map-view";
import { ATTRIBUTION, mapColors } from "~/lib/map/style";

/**
 * Mounts a flat (2D canvas) map of OpenFreeMap data in our colors: Leaflet + protomaps-leaflet. Used by the
 * job map when WebGL2 is missing and by the settings map-location picker. Client-only. Tile problems are
 * reported once to the console and never thrown. Call `dispose` on unmount.
 */
export function mountFlatMap(
  element: HTMLElement,
  view: MapView,
  options: { marker: boolean },
): { map: Leaflet.Map; dispose: () => void } {
  // protomaps-leaflet reads Leaflet from the global `L` rather than importing it.
  Object.assign(globalThis, { L: Leaflet });

  const map = Leaflet.map(element, {
    center: [view.lat, view.lng],
    zoom: Math.round(view.zoom),
    attributionControl: true,
    zoomControl: false,
  });
  map.attributionControl.setPrefix(false);
  // Top right, clear of overlay text in the top left.
  Leaflet.control.zoom({ position: "topright" }).addTo(map);

  if (options.marker) {
    const accent = accentColor();
    Leaflet.circleMarker([view.lat, view.lng], {
      radius: 9,
      color: accent,
      weight: 2,
      fillColor: accent,
      fillOpacity: 0.55,
    }).addTo(map);
  }

  const colors = mapColors(pageBrand());
  let disposed = false;
  fetch(OPENFREEMAP_TILEJSON)
    .then((response) => response.json())
    .then((json: unknown) => {
      if (disposed) return;
      const layer = leafletLayer({
        url: tileTemplateFrom(json),
        paintRules: flatMapPaintRules(colors),
        labelRules: flatMapLabelRules(colors),
        backgroundColor: colors.background,
        maxDataZoom: 14,
        attribution: ATTRIBUTION,
      });
      if (!(layer instanceof Leaflet.GridLayer)) throw new Error("protomaps-leaflet did not return a Leaflet layer");
      map.addLayer(layer);
    })
    .catch((error: unknown) => {
      console.warn("Flat map could not load its tiles:", error instanceof Error ? error.message : String(error));
    });

  return {
    map,
    dispose: () => {
      disposed = true;
      map.remove();
    },
  };
}
