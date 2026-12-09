import { useEffect, useRef } from "react";
import { mountFlatMap } from "~/components/command/map/flat-leaflet";
import type { MapView } from "~/lib/map/map-view";
import { pageBrand } from "~/lib/map/accent-color";
import { mapColors } from "~/lib/map/style";

type MapPickerProps = { initial: MapView; onViewChange: (view: MapView) => void };

/** A pannable flat map; reports its center and zoom after every move. Client-only (React.lazy). */
export default function MapPicker({ initial, onViewChange }: MapPickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onViewChange);

  useEffect(() => {
    report.current = onViewChange;
  }, [onViewChange]);

  useEffect(() => {
    if (box.current === null) return;
    const { map, dispose } = mountFlatMap(box.current, initial, { marker: false });
    const send = () => {
      const center = map.getCenter();
      report.current({
        lat: Number(center.lat.toFixed(6)),
        lng: Number(center.lng.toFixed(6)),
        zoom: Number(map.getZoom().toFixed(2)),
      });
    };
    map.on("moveend", send);
    send();
    return dispose;
  }, [initial]);

  return <div ref={box} className="h-full w-full" style={{ background: mapColors(pageBrand()).background }} />;
}
