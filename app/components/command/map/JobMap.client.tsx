import "maplibre-gl/dist/maplibre-gl.css";
import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useMemo, useRef, useState } from "react";
import { Map, Marker } from "react-map-gl/maplibre";
import { Canvas, useMap } from "react-three-map/maplibre";
import type { MapJob } from "~/lib/job-site";
import type { MapView } from "~/lib/map/map-view";
import { accentColor, pageBrand } from "~/lib/map/accent-color";
import { commandMapStyle, isTerrainError, mapColors } from "~/lib/map/style";
import { CompanyBeacon } from "./CompanyBeacon";
import { HqMarker } from "./HqMarker";
import { JobCallout } from "./JobCallout";
import { JobColumns } from "./JobColumns";
import { MileRuler } from "./MileRuler";
import { NorthArrow } from "./NorthArrow";

// MapLibre works out its worker's address at runtime from its own file location, which Vite cannot see:
// after bundling (and in the dev dependency cache) that file is not next to it. Point MapLibre at the
// worker file Vite serves and emits.
setWorkerUrl(workerUrl);

type JobMapProps = {
  mapView: MapView;
  jobs: readonly MapJob[];
  onSelectJob: (jobId: string) => void;
  reducedMotion: boolean;
  touch: boolean;
  /** A job panel covers the map: it stops redrawing until it can be seen again. */
  covered: boolean;
  onBeaconReady: () => void;
};

/** The loop stops by not asking for another frame, so uncovering the map asks for one to start it again. */
function WakeMap({ covered }: { covered: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!covered) map.triggerRepaint();
  }, [covered, map]);
  return null;
}

/**
 * The MapLibre map behind the Command Center stage. Client-only (loaded through React.lazy). Tile or style
 * failures are reported once to the console and never thrown, so the stage and its overlay always stay up; terrain
 * failures are not reported at all (the relief is optional).
 */
export default function JobMap({ mapView, jobs, onSelectJob, reducedMotion, touch, covered, onBeaconReady }: JobMapProps) {
  const style = useMemo(() => commandMapStyle(mapColors(pageBrand())), []);
  const color = useMemo(() => accentColor(), []);
  const warned = useRef(false);
  const [bearing, setBearing] = useState(-20);
  return (
    <Map
      initialViewState={{
        longitude: mapView.lng,
        latitude: mapView.lat,
        zoom: mapView.zoom,
        pitch: 55,
        bearing: -20,
      }}
      onRotate={(event) => {
        setBearing(event.viewState.bearing);
      }}
      mapStyle={style}
      attributionControl={{ compact: false }}
      // On touch screens one finger scrolls the page; the map moves with two (MapLibre shows a hint).
      cooperativeGestures={touch}
      fadeDuration={reducedMotion ? 0 : 300}
      style={{ width: "100%", height: "100%" }}
      onError={(event) => {
        // Relief is optional: when the terrain tiles are slow or unreachable the map simply goes without it.
        if (isTerrainError(event)) return;
        if (warned.current) return;
        warned.current = true;
        console.warn("Job map could not load part of the map:", event.error.message);
      }}
    >
      <Canvas
        latitude={mapView.lat}
        longitude={mapView.lng}
        // Each frame asks for the next only on "always", and every one redraws the whole map, terrain included.
        frameloop={reducedMotion || covered ? "demand" : "always"}
      >
        <WakeMap covered={covered} />
        <CompanyBeacon color={color} latitude={mapView.lat} reducedMotion={reducedMotion} onFirstFrame={onBeaconReady} />
        <JobColumns jobs={jobs} accent={color} reducedMotion={reducedMotion} onSelect={onSelectJob} />
      </Canvas>
      {jobs.map((job) => (
        // The callout sits up and to the right of its column, as in the locked mockup.
        <Marker key={job.id} longitude={job.lng} latitude={job.lat} anchor="bottom-left" offset={[14, -36]}>
          <JobCallout job={job} onSelect={onSelectJob} />
        </Marker>
      ))}
      <Marker longitude={mapView.lng} latitude={mapView.lat} anchor="left">
        <HqMarker />
      </Marker>
      <MileRuler />
      <div className="absolute bottom-12 left-3">
        <NorthArrow bearing={bearing} />
      </div>
    </Map>
  );
}
