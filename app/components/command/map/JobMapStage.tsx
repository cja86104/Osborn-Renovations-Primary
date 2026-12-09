import { Component, lazy, type ReactNode, Suspense, useEffect, useState } from "react";
import type { MapView } from "~/lib/map/map-view";
import { hasWebGL } from "~/lib/map/webgl";

const JobMap = lazy(() => import("./JobMap.client"));
const FlatJobMap = lazy(() => import("./FlatJobMap.client"));

type JobMapStageProps = { mapView: MapView | null; activeJobCount: number };

type Mode = "checking" | "no-webgl" | "map";

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
      <div className="max-w-sm">
        <p className="hud m-0 text-sm font-semibold text-ink">{title}</p>
        {children !== undefined && <p className="m-0 mt-2 text-[15px] text-ink-muted">{children}</p>}
      </div>
    </div>
  );
}

/**
 * Catches anything the map throws (its chunk failing to download, WebGL setup failing, a 3D layer error) so a
 * map failure replaces only the map, never the home page around it.
 */
class MapErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    console.warn("Job map failed:", error.message);
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return <Notice title="The map couldn't load.">Refresh the page to try again.</Notice>;
    }
    return this.props.children;
  }
}

/**
 * The Command Center's central stage: the job map with honest states (spec §5.3). The map itself is a
 * lazy, client-only chunk, so MapLibre never runs on the server or in the main bundle.
 */
export function JobMapStage({ mapView, activeJobCount }: JobMapStageProps) {
  const [mode, setMode] = useState<Mode>("checking");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [beaconReady, setBeaconReady] = useState(false);
  const [touch, setTouch] = useState(false);

  useEffect(() => {
    setMode(hasWebGL(() => document.createElement("canvas")) ? "map" : "no-webgl");
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  return (
    <section
      aria-label="Job map"
      data-beacon={beaconReady ? "ready" : undefined}
      className="relative h-[min(62vh,560px)] min-h-80 overflow-hidden bg-[linear-gradient(color-mix(in_srgb,var(--color-accent)_8%,transparent)_1px,transparent_1px),linear-gradient(90deg,color-mix(in_srgb,var(--color-accent)_8%,transparent)_1px,transparent_1px)] bg-size-[44px_44px]"
    >
      {mapView === null ? (
        <Notice title="Map location not set yet" />
      ) : mode === "no-webgl" ? (
        <MapErrorBoundary>
          <Suspense fallback={null}>
            <FlatJobMap mapView={mapView} />
          </Suspense>
          <p className="hud pointer-events-none absolute right-3 bottom-8 z-[1001] m-0 bg-(--cc-deep)/85 px-3 py-1.5 text-[11px] text-ink-muted">
            Flat map: this device can&apos;t show 3D.
          </p>
        </MapErrorBoundary>
      ) : mode === "map" ? (
        <MapErrorBoundary>
          <Suspense fallback={null}>
            <JobMap
              mapView={mapView}
              reducedMotion={reducedMotion}
              touch={touch}
              onBeaconReady={() => {
                setBeaconReady(true);
              }}
            />
          </Suspense>
        </MapErrorBoundary>
      ) : null}
      <p className="hud pointer-events-none absolute top-3 left-3 z-[1001] m-0 bg-(--cc-deep)/85 px-3 py-1.5 text-[11px] text-ink">
        {activeJobCount === 0 ? "No active jobs yet" : "Active jobs appear on the map once they have an address."}
      </p>
    </section>
  );
}
