import { useEffect, useRef } from "react";
import type { MapView } from "~/lib/map/map-view";
import { MAP_COLORS } from "~/lib/map/style";
import { mountFlatMap } from "./flat-leaflet";

type FlatJobMapProps = { mapView: MapView };

/** The flat job map for devices without WebGL2, with a marker at the company's map center. Client-only (React.lazy). */
export default function FlatJobMap({ mapView }: FlatJobMapProps) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (box.current === null) return;
    const { dispose } = mountFlatMap(box.current, mapView, { marker: true });
    return dispose;
  }, [mapView]);

  return <div ref={box} className="h-full w-full" style={{ background: MAP_COLORS.background }} />;
}
