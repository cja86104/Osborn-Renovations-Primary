import { Circle, Ring } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { AdditiveBlending, DoubleSide, type Group, type Mesh } from "three";
import { useMap } from "react-three-map/maplibre";
import { beaconPulse } from "~/lib/map/beacon";
import { HQ_GLOW, metersPerPixel } from "~/lib/map/columns";

type CompanyBeaconProps = { color: string; latitude: number; reducedMotion: boolean; onFirstFrame: () => void };

const GLOW = { transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide } as const;

/**
 * The glow under the HQ pin at the company's map center (locked mockup; Chris, 10 Dec 2026): a soft disc and a
 * pulsing ring in the accent colour, larger than any job's. The pin itself is the HTML `HqMarker`. Sizes are in
 * screen pixels, kept the same at every zoom.
 */
export function CompanyBeacon({ color, latitude, reducedMotion, onFirstFrame }: CompanyBeaconProps) {
  const map = useMap();
  const group = useRef<Group>(null);
  const ring = useRef<Mesh>(null);
  const reported = useRef(false);

  useFrame(({ clock }) => {
    group.current?.scale.setScalar(metersPerPixel(latitude, map.getZoom()));
    const scale = beaconPulse(clock.elapsedTime, reducedMotion);
    ring.current?.scale.set(scale, scale, scale);
    // Reported from the scene itself: react-three-map replaces the Canvas onCreated callback with its own.
    if (!reported.current) {
      reported.current = true;
      onFirstFrame();
    }
  });

  return (
    <group ref={group}>
      <Circle args={[HQ_GLOW.discRadius, 48]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.5, 0]}>
        <meshBasicMaterial color={color} opacity={0.45} {...GLOW} />
      </Circle>
      <Ring ref={ring} args={[HQ_GLOW.ringInner, HQ_GLOW.ringOuter, 64]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.6, 0]}>
        <meshBasicMaterial color={color} opacity={0.6} {...GLOW} />
      </Ring>
    </group>
  );
}
