import { columnScale } from "./job-filter";

/**
 * Sizes for the 3D job map's light beams (locked mockup `command-center.png`; Chris, 10 Dec 2026), in screen pixels:
 * the map turns them into meters at the current zoom (`metersPerPixel`), so beams look the same at every zoom.
 */
export type BeamShape = {
  /** The bright core. */
  coreRadius: number;
  /** The soft glow around the core. */
  haloRadius: number;
  height: number;
  /** The glow on the ground at the beam's foot. */
  discRadius: number;
  /** The pulsing ring around that glow. */
  ringInner: number;
  ringOuter: number;
};

/**
 * A job's beam in its status colour. Warranty beams are a third of the height. Height is to follow contract value
 * once contracts exist (Phase 4; spec 2026-12-07 §5.3).
 */
export function jobBeamShape(status: string): BeamShape {
  return { coreRadius: 2.5, haloRadius: 7, height: 96 * columnScale(status), discRadius: 11, ringInner: 12, ringOuter: 15 };
}

/** HQ is the pin (HTML marker) standing in a pulsing ground glow, larger than any job's. */
export const HQ_GLOW: Pick<BeamShape, "discRadius" | "ringInner" | "ringOuter"> = { discRadius: 16, ringInner: 18, ringOuter: 23 };

/** Meters one screen pixel covers at this latitude and MapLibre zoom (512-pixel tiles: the equator spans 512 px at zoom 0). */
export function metersPerPixel(latitude: number, zoom: number): number {
  return ((40075016.686 / 512) * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

/** How bright a beam is at a height from 0 (ground) to 1 (top): full at the foot, gone at the top. */
export function beamFade(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return (1 - clamped) ** 1.6;
}
