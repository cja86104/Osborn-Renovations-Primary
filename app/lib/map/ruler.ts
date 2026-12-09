/**
 * The Job Map's distance ruler (locked Command Center mockup: a tan 0 · 5 · 10 · 20 · 30 Miles bar). Pure helpers so
 * the span, unit and labels are unit-tested; the map component only measures and draws.
 */

const FEET_PER_MILE = 5280;
/** Spans the ruler may show, in miles, smallest first. Feet below a quarter mile, so street level reads in feet. */
const SPANS: readonly { miles: number; unit: "ft" | "mi" }[] = [
  ...[6, 12, 30, 60, 120, 300, 600, 1200].map((ft) => ({ miles: ft / FEET_PER_MILE, unit: "ft" as const })),
  ...[0.3, 0.6, 1.2, 3, 6, 12, 30, 60, 120, 300, 600].map((mi) => ({ miles: mi, unit: "mi" as const })),
];
/** Ticks at 0, t/6, t/3, 2t/3 and t, as in the mockup's 0 · 5 · 10 · 20 · 30. */
const FRACTIONS = [0, 1 / 6, 1 / 3, 2 / 3, 1] as const;
/** Closest two labels may sit, in pixels, so 11px HUD figures never collide. */
const MIN_LABEL_GAP = 28;

export type RulerTick = { miles: number; x: number; label: string };
export type Ruler = { totalMiles: number; unit: "ft" | "mi"; widthPx: number; ticks: RulerTick[] };

const EMPTY: Ruler = { totalMiles: 0, unit: "mi", widthPx: 0, ticks: [] };

function figure(value: number): string {
  // At most two decimals, trailing zeros dropped: 0.05, 0.1, 5, 20.
  return String(Number(value.toFixed(2)));
}

/** Blanks labels that would sit closer than MIN_LABEL_GAP, keeping the first and the last (which names the unit). */
function spaceLabels(ticks: RulerTick[]): RulerTick[] {
  const kept = ticks.map((tick) => ({ ...tick }));
  let lastX = Number.NEGATIVE_INFINITY;
  let lastIndex = -1;
  kept.forEach((tick, index) => {
    const isLast = index === kept.length - 1;
    if (tick.x - lastX >= MIN_LABEL_GAP) {
      lastX = tick.x;
      lastIndex = index;
      return;
    }
    if (isLast && lastIndex > 0) {
      // The last label carries the unit; the one before it gives way.
      const previous = kept[lastIndex];
      if (previous !== undefined) previous.label = "";
      return;
    }
    tick.label = "";
  });
  return kept;
}

/**
 * Chooses the ruler for a map where `milesAcross` miles span `maxPx` pixels: the largest span that fits. Nothing
 * fits (zoomed past a few feet) or the span can't be measured → no ruler, never one wider than its space.
 */
export function rulerTicks(milesAcross: number, maxPx: number): Ruler {
  if (!Number.isFinite(milesAcross) || milesAcross <= 0 || !Number.isFinite(maxPx) || maxPx <= 0) return EMPTY;
  const pxPerMile = maxPx / milesAcross;
  const span = SPANS.filter((s) => s.miles * pxPerMile <= maxPx).at(-1);
  if (span === undefined) return EMPTY;
  const widthPx = Math.round(span.miles * pxPerMile);
  const total = span.unit === "ft" ? span.miles * FEET_PER_MILE : span.miles;
  const ticks = FRACTIONS.map((fraction, index) => {
    const text = figure(total * fraction);
    const last = index === FRACTIONS.length - 1;
    return {
      miles: span.miles * fraction,
      x: Math.round(widthPx * fraction),
      label: last ? `${text} ${span.unit === "ft" ? "Feet" : "Miles"}` : text,
    };
  });
  return { totalMiles: span.miles, unit: span.unit, widthPx, ticks: spaceLabels(ticks) };
}

const EARTH_RADIUS_MILES = 3958.8;

/** Great-circle distance in miles (haversine). */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}
