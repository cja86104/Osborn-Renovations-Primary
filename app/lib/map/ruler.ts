/**
 * The Job Map's mile ruler (locked Command Center mockup: a tan 0 · 5 · 10 · 20 · 30 Miles bar). Pure helpers so
 * the span and tick choice are unit-tested; the map component only measures and draws.
 */

/** Spans the ruler may show, smallest first. Each divides into the mockup's ticks at 0, t/6, t/3, 2t/3 and t. */
const SPANS = [0.3, 0.6, 1.2, 3, 6, 12, 30, 60, 120, 300, 600] as const;
const FRACTIONS = [0, 1 / 6, 1 / 3, 2 / 3, 1] as const;

export type RulerTick = { miles: number; x: number; label: string };
export type Ruler = { totalMiles: number; widthPx: number; ticks: RulerTick[] };

function label(miles: number): string {
  // At most two decimals, trailing zeros dropped: 0.05, 0.1, 5, 20.
  return String(Number(miles.toFixed(2)));
}

/**
 * Chooses the ruler for a map where `milesAcross` miles span `maxPx` pixels: the largest span that fits, or the
 * smallest when none does. An unmeasurable span (not a positive number) gives an empty ruler.
 */
export function rulerTicks(milesAcross: number, maxPx: number): Ruler {
  if (!Number.isFinite(milesAcross) || milesAcross <= 0 || !Number.isFinite(maxPx) || maxPx <= 0) {
    return { totalMiles: 0, widthPx: 0, ticks: [] };
  }
  const pxPerMile = maxPx / milesAcross;
  const fitting = SPANS.filter((span) => span * pxPerMile <= maxPx);
  const totalMiles: number = fitting.at(-1) ?? SPANS[0];
  const widthPx = Math.round(totalMiles * pxPerMile);
  const ticks = FRACTIONS.map((fraction, index) => {
    const miles = totalMiles * fraction;
    const text = label(miles);
    return { miles: Number(miles.toFixed(2)), x: Math.round(widthPx * fraction), label: index === FRACTIONS.length - 1 ? `${text} Miles` : text };
  });
  return { totalMiles, widthPx, ticks };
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
