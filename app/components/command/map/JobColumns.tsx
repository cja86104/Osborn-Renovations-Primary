import { Circle, Cylinder, Ring } from "@react-three/drei";
import { type ThreeEvent, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, DataTexture, DoubleSide, type Group, type Mesh, RGBAFormat } from "three";
import { Coordinates, useMap } from "react-three-map/maplibre";
import { jobStatusTone, toneColor } from "~/lib/jobs";
import type { MapJob } from "~/lib/job-site";
import { beaconPulse } from "~/lib/map/beacon";
import { beamFade, jobBeamShape, metersPerPixel } from "~/lib/map/columns";

type JobColumnsProps = { jobs: readonly MapJob[]; accent: string; reducedMotion: boolean; onSelect: (jobId: string) => void };

const FADE_STEPS = 64;

/** Light adds to the dark map beneath it, so beams glow; they never hide each other or write depth. */
const GLOW = { transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide } as const;

/** A 1×64 strip mapped up each beam (alpha maps read the green channel): bright at the foot, gone at the top. */
function makeFadeTexture(): DataTexture {
  const data = new Uint8Array(FADE_STEPS * 4);
  for (let row = 0; row < FADE_STEPS; row += 1) {
    const value = Math.round(beamFade(row / (FADE_STEPS - 1)) * 255);
    data.set([value, value, value, 255], row * 4);
  }
  const texture = new DataTexture(data, 1, FADE_STEPS, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/**
 * One beam of light per job at its map pin (locked mockup `command-center.png`; Chris, 10 Dec 2026), in its status
 * colour: a bright core in a soft halo, fading upwards, with a glow and a pulsing ring at its foot. Clicking a beam
 * opens the job; the callouts (HTML buttons beside each beam) are the keyboard and screen-reader route.
 */
export function JobColumns({ jobs, accent, reducedMotion, onSelect }: JobColumnsProps) {
  const fade = useMemo(makeFadeTexture, []);
  useEffect(
    () => () => {
      fade.dispose();
    },
    [fade],
  );
  return (
    <>
      {jobs.map((job) => (
        <JobBeam
          key={job.id}
          job={job}
          color={toneColor(jobStatusTone(job.status), accent)}
          fade={fade}
          reducedMotion={reducedMotion}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

type JobBeamProps = { job: MapJob; color: string; fade: DataTexture; reducedMotion: boolean; onSelect: (jobId: string) => void };

function JobBeam({ job, color, fade, reducedMotion, onSelect }: JobBeamProps) {
  const map = useMap();
  const group = useRef<Group>(null);
  const ring = useRef<Mesh>(null);
  const shape = jobBeamShape(job.status);

  useFrame(({ clock }) => {
    // Sizes are in screen pixels: keep the beam the same size on screen at every zoom.
    group.current?.scale.setScalar(metersPerPixel(job.lat, map.getZoom()));
    const pulse = beaconPulse(clock.elapsedTime, reducedMotion);
    ring.current?.scale.set(pulse, pulse, pulse);
  });

  const select = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect(job.id);
  };

  return (
    <Coordinates latitude={job.lat} longitude={job.lng}>
      <group ref={group}>
        <Cylinder args={[shape.coreRadius, shape.coreRadius, shape.height, 16, 1, true]} position={[0, shape.height / 2, 0]} onClick={select}>
          <meshBasicMaterial color={color} alphaMap={fade} {...GLOW} />
        </Cylinder>
        <Cylinder args={[shape.haloRadius, shape.haloRadius, shape.height, 24, 1, true]} position={[0, shape.height / 2, 0]} onClick={select}>
          <meshBasicMaterial color={color} alphaMap={fade} opacity={0.35} {...GLOW} />
        </Cylinder>
        <Circle args={[shape.discRadius, 40]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.5, 0]}>
          <meshBasicMaterial color={color} opacity={0.45} {...GLOW} />
        </Circle>
        <Ring ref={ring} args={[shape.ringInner, shape.ringOuter, 48]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.6, 0]}>
          <meshBasicMaterial color={color} opacity={0.6} {...GLOW} />
        </Ring>
      </group>
    </Coordinates>
  );
}
