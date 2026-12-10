import type * as Leaflet from "leaflet";
import { useEffect, useRef, useState } from "react";
import type { MapJob } from "~/lib/job-site";
import type { MapView } from "~/lib/map/map-view";
import { pageBrand } from "~/lib/map/accent-color";
import { mapColors } from "~/lib/map/style";
import { drawFlatJobs, mountFlatMap } from "./flat-leaflet";

type FlatJobMapProps = { mapView: MapView; jobs: readonly MapJob[]; onSelectJob: (jobId: string) => void };

/**
 * The flat job map for devices without WebGL2: a marker at the company's map center and each job as a colored
 * pin with the same callout as the 3D map. Client-only (React.lazy).
 */
export default function FlatJobMap({ mapView, jobs, onSelectJob }: FlatJobMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Leaflet.Map | null>(null);
  const select = useRef(onSelectJob);

  useEffect(() => {
    select.current = onSelectJob;
  }, [onSelectJob]);

  useEffect(() => {
    if (box.current === null) return;
    const mounted = mountFlatMap(box.current, mapView, { marker: true });
    setMap(mounted.map);
    return () => {
      setMap(null);
      mounted.dispose();
    };
  }, [mapView]);

  useEffect(() => {
    if (map === null) return;
    return drawFlatJobs(map, jobs, (id) => {
      select.current(id);
    });
  }, [map, jobs]);

  return <div ref={box} className="h-full w-full" style={{ background: mapColors(pageBrand()).background }} />;
}
