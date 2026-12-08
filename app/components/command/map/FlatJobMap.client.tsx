import "leaflet/dist/leaflet.css";
import * as Leaflet from "leaflet";
import { leafletLayer } from "protomaps-leaflet";
import { useEffect, useRef } from "react";
import { accentColor } from "~/lib/map/accent-color";
import { flatMapLabelRules, flatMapPaintRules, OPENFREEMAP_TILEJSON, tileTemplateFrom } from "~/lib/map/flat-map";
import type { MapView } from "~/lib/map/map-view";
import { ATTRIBUTION, MAP_COLORS } from "~/lib/map/style";

type FlatJobMapProps = { mapView: MapView };

/**
 * The flat job map for devices without WebGL2: the same OpenFreeMap data and colors, drawn on a 2D canvas
 * by Leaflet + protomaps-leaflet, with a marker at the company's map center. Client-only (React.lazy).
 * Loading problems are reported once to the console and never thrown.
 */
export default function FlatJobMap({ mapView }: FlatJobMapProps) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    // protomaps-leaflet reads Leaflet from the global `L` rather than importing it.
    Object.assign(globalThis, { L: Leaflet });

    const map = Leaflet.map(element, {
      center: [mapView.lat, mapView.lng],
      zoom: Math.round(mapView.zoom),
      attributionControl: true,
      zoomControl: false,
    });
    // Top right, clear of the stage's overlay line in the top left.
    Leaflet.control.zoom({ position: "topright" }).addTo(map);
    map.attributionControl.setPrefix(false);
    const accent = accentColor();
    Leaflet.circleMarker([mapView.lat, mapView.lng], {
      radius: 9,
      color: accent,
      weight: 2,
      fillColor: accent,
      fillOpacity: 0.55,
    }).addTo(map);

    let cancelled = false;
    fetch(OPENFREEMAP_TILEJSON)
      .then((response) => response.json())
      .then((json: unknown) => {
        if (cancelled) return;
        const layer = leafletLayer({
          url: tileTemplateFrom(json),
          paintRules: flatMapPaintRules(),
          labelRules: flatMapLabelRules(),
          backgroundColor: MAP_COLORS.background,
          maxDataZoom: 14,
          attribution: ATTRIBUTION,
        });
        if (!(layer instanceof Leaflet.GridLayer)) throw new Error("protomaps-leaflet did not return a Leaflet layer");
        map.addLayer(layer);
      })
      .catch((error: unknown) => {
        console.warn("Flat job map could not load its tiles:", error instanceof Error ? error.message : String(error));
      });

    return () => {
      cancelled = true;
      map.remove();
    };
  }, [mapView.lat, mapView.lng, mapView.zoom]);

  return <div ref={box} className="h-full w-full" style={{ background: MAP_COLORS.background }} />;
}
