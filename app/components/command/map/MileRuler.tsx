import { useEffect, useState } from "react";
import { useMap } from "react-map-gl/maplibre";
import { milesBetween, type Ruler, rulerTicks } from "~/lib/map/ruler";

/** Widest the ruler may grow; phones get less so it clears the north arrow and the credits. */
const MAX_PX = 280;
/** Distance from the map's bottom edge to the ruler's bar, where the span is measured (the map is tilted). */
const ROW_FROM_BOTTOM = 48;

/**
 * The tan distance ruler from the locked Command Center mockup (0 · 5 · 10 · 20 · 30 Miles), bottom centre. It measures
 * the ground distance along its own row on every move, so it stays true on the tilted map.
 */
export function MileRuler() {
  const { current: map } = useMap();
  const [ruler, setRuler] = useState<Ruler | null>(null);

  useEffect(() => {
    if (map === undefined) return;
    const measure = () => {
      const canvas = map.getCanvas();
      const width = canvas.clientWidth;
      const maxPx = Math.min(MAX_PX, width - 140);
      if (maxPx <= 0) {
        setRuler(null);
        return;
      }
      const y = canvas.clientHeight - ROW_FROM_BOTTOM;
      const left = (width - maxPx) / 2;
      const a = map.unproject([left, y]);
      const b = map.unproject([left + maxPx, y]);
      const next = rulerTicks(milesBetween(a, b), maxPx);
      // Panning fires many moves; re-render only when the ruler itself changes.
      setRuler((current) =>
        current !== null && current.totalMiles === next.totalMiles && current.widthPx === next.widthPx ? current : next,
      );
    };
    measure();
    map.on("move", measure);
    map.on("resize", measure);
    map.on("load", measure);
    return () => {
      map.off("move", measure);
      map.off("resize", measure);
      map.off("load", measure);
    };
  }, [map]);

  if (ruler === null || ruler.ticks.length === 0) return null;
  return (
    <div
      role="img"
      aria-label={`Map scale: ${ruler.unit === "ft" ? `${String(Math.round(ruler.totalMiles * 5280))} feet` : `${String(ruler.totalMiles)} miles`}`}
      className="pointer-events-none absolute left-1/2 z-[2] -translate-x-1/2 text-accent"
      style={{ bottom: ROW_FROM_BOTTOM - 8, width: ruler.widthPx }}
    >
      <div className="relative h-4">
        {ruler.ticks.map((tick) => (
          <span
            key={tick.x}
            className="hud tabular absolute bottom-0 -translate-x-1/2 text-[11px] leading-none whitespace-nowrap text-ink"
            style={{ left: tick.x }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <div className="relative mt-1 h-2 border-b border-accent">
        {ruler.ticks.map((tick) => (
          <span key={tick.x} className="absolute bottom-0 h-2 w-px -translate-x-1/2 bg-accent" style={{ left: tick.x }} />
        ))}
      </div>
    </div>
  );
}
