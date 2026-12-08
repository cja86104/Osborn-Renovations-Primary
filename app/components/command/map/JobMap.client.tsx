import "maplibre-gl/dist/maplibre-gl.css";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useMemo, useRef } from "react";
import { Map } from "react-map-gl/maplibre";
import { Canvas } from "react-three-map/maplibre";
import type { MapView } from "~/lib/map/map-view";
import { accentColor } from "~/lib/map/accent-color";
import { commandMapStyle } from "~/lib/map/style";
import { CompanyBeacon } from "./CompanyBeacon";

// MapLibre works out its worker's address at runtime from its own file location, which Vite cannot see:
// after bundling (and in the dev dependency cache) that file is not next to it. Point MapLibre at the
// worker file Vite serves and emits.
setWorkerUrl(workerUrl);

type JobMapProps = { mapView: MapView; reducedMotion: boolean; touch: boolean; onBeaconReady: () => void };

/**
 * The MapLibre map behind the Command Center stage. Client-only (loaded through React.lazy). Tile or style
 * failures are reported once to the console and never thrown, so the stage and its overlay always stay up.
 */
export default function JobMap({ mapView, reducedMotion, touch, onBeaconReady }: JobMapProps) {
  const style = useMemo(() => commandMapStyle(), []);
  const color = useMemo(() => accentColor(), []);
  const warned = useRef(false);
  return (
    <Map
      initialViewState={{
        longitude: mapView.lng,
        latitude: mapView.lat,
        zoom: mapView.zoom,
        pitch: 55,
        bearing: -20,
      }}
      mapStyle={style}
      attributionControl={{ compact: false }}
      // On touch screens one finger scrolls the page; the map moves with two (MapLibre shows a hint).
      cooperativeGestures={touch}
      fadeDuration={reducedMotion ? 0 : 300}
      style={{ width: "100%", height: "100%" }}
      onError={(event) => {
        if (warned.current) return;
        warned.current = true;
        console.warn("Job map could not load part of the map:", event.error.message);
      }}
    >
      <Canvas
        latitude={mapView.lat}
        longitude={mapView.lng}
        frameloop={reducedMotion ? "demand" : "always"}
      >
        <CompanyBeacon color={color} reducedMotion={reducedMotion} onFirstFrame={onBeaconReady} />
      </Canvas>
    </Map>
  );
}
