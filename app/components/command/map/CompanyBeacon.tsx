import { Cylinder, Ring } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { DoubleSide, type Mesh } from "three";
import { beaconPulse } from "~/lib/map/beacon";

type CompanyBeaconProps = { color: string; reducedMotion: boolean; onFirstFrame: () => void };

/**
 * A glowing column at the company's map center with a pulsing ground ring (units are meters). It is the
 * 3D layer that job columns join once jobs carry addresses (Phase 7).
 */
export function CompanyBeacon({ color, reducedMotion, onFirstFrame }: CompanyBeaconProps) {
  const ring = useRef<Mesh>(null);
  const reported = useRef(false);

  useFrame(({ clock }) => {
    const scale = beaconPulse(clock.elapsedTime, reducedMotion);
    ring.current?.scale.set(scale, scale, scale);
    // Reported from the scene itself: react-three-map replaces the Canvas onCreated callback with its own.
    if (!reported.current) {
      reported.current = true;
      onFirstFrame();
    }
  });

  return (
    <>
      <ambientLight intensity={0.7} />
      <directionalLight position={[300, 600, 200]} intensity={1.1} />
      <Cylinder args={[40, 40, 220, 24]} position={[0, 110, 0]}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} transparent opacity={0.88} />
      </Cylinder>
      <Ring ref={ring} args={[70, 90, 48]} rotation={[-Math.PI / 2, 0, 0]} position={[0, 1, 0]}>
        <meshBasicMaterial color={color} transparent opacity={0.55} side={DoubleSide} />
      </Ring>
    </>
  );
}
