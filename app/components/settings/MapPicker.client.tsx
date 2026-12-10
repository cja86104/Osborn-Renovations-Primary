import { useEffect, useRef } from "react";
import { mountFlatMap } from "~/components/command/map/flat-leaflet";
import type { MapView } from "~/lib/map/map-view";
import { pageBrand } from "~/lib/map/accent-color";
import { mapColors } from "~/lib/map/style";

type MapPickerProps = {
  initial: MapView;
  onViewChange: (view: MapView) => void;
  /** Called when the person moves the map away from where it was told to open (dragging, panning keys, pinching). */
  onMovedByHand?: () => void;
};

/** About a metre: a center further than this from `initial` was moved by the person, not by the map opening. */
const HAND_MOVE_DEGREES = 1e-5;

/**
 * A pannable flat map; reports its center and zoom after every move. Client-only (React.lazy). The map is built once
 * per start position: callers may pass a new `initial` object on every render (the job forms do), so it is keyed by
 * its numbers, never by the object, or each report would re-render the caller and rebuild the map forever.
 */
export default function MapPicker({ initial, onViewChange, onMovedByHand }: MapPickerProps) {
  const { lat, lng, zoom } = initial;
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onViewChange);
  const movedByHand = useRef(onMovedByHand);

  useEffect(() => {
    report.current = onViewChange;
    movedByHand.current = onMovedByHand;
  }, [onViewChange, onMovedByHand]);

  useEffect(() => {
    if (box.current === null) return;
    const { map, dispose } = mountFlatMap(box.current, { lat, lng, zoom }, { marker: false });
    const send = () => {
      const center = map.getCenter();
      if (Math.abs(center.lat - lat) > HAND_MOVE_DEGREES || Math.abs(center.lng - lng) > HAND_MOVE_DEGREES) movedByHand.current?.();
      report.current({
        lat: Number(center.lat.toFixed(6)),
        lng: Number(center.lng.toFixed(6)),
        zoom: Number(map.getZoom().toFixed(2)),
      });
    };
    map.on("moveend", send);
    send();
    return dispose;
  }, [lat, lng, zoom]);

  return <div ref={box} className="h-full w-full" style={{ background: mapColors(pageBrand()).background }} />;
}
