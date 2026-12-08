/** Seconds per pulse of the company beacon's ground ring (matches the approved mockup). */
const PERIOD_SECONDS = 2.4;
/** How far the ring grows over one pulse: from 1x to 1.8x. */
const GROWTH = 0.8;

/** The ring's scale at a given time; always 1 when the person prefers reduced motion. */
export function beaconPulse(seconds: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  return 1 + ((seconds % PERIOD_SECONDS) / PERIOD_SECONDS) * GROWTH;
}
