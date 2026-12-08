import "maplibre-gl/dist/maplibre-gl.css";
import { useMemo, useRef } from "react";
import { Map } from "react-map-gl/maplibre";
import type { MapView } from "~/lib/map/map-view";
import { commandMapStyle } from "~/lib/map/style";

type JobMapProps = { mapView: MapView; reducedMotion: boolean };

/**
 * The MapLibre map behind the Command Center stage. Client-only (loaded through React.lazy). Tile or style
 * failures are reported once to the console and never thrown, so the stage and its overlay always stay up.
 */
export default function JobMap({ mapView, reducedMotion }: JobMapProps) {
  const style = useMemo(() => commandMapStyle(), []);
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
      fadeDuration={reducedMotion ? 0 : 300}
      style={{ width: "100%", height: "100%" }}
      onError={(event) => {
        if (warned.current) return;
        warned.current = true;
        console.warn("Job map could not load part of the map:", event.error.message);
      }}
    />
  );
}
