export type ScrollMetrics = { scrollLeft: number; scrollWidth: number; clientWidth: number };

/**
 * Where a sideways scroll bar's thumb sits, in percent of its track: `size` is the visible share of the strip and
 * `start` its scroll position. Null when everything fits (within a pixel of rounding), so no bar is drawn.
 */
export function scrollThumb({ scrollLeft, scrollWidth, clientWidth }: ScrollMetrics): { start: number; size: number } | null {
  if (scrollWidth - clientWidth <= 1 || scrollWidth <= 0) return null;
  const size = (clientWidth / scrollWidth) * 100;
  const start = Math.min(Math.max((scrollLeft / scrollWidth) * 100, 0), 100 - size);
  return { start, size };
}
