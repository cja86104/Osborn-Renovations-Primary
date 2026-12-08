import { lazy, Suspense, useEffect, useState } from "react";
import type { MapView } from "~/lib/map/map-view";
import { hasWebGL } from "~/lib/map/webgl";

const JobMap = lazy(() => import("./JobMap.client"));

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
 * The Command Center's central stage: the job map with honest states (spec §5.3). The map itself is a
 * lazy, client-only chunk, so MapLibre never runs on the server or in the main bundle.
 */
export function JobMapStage({ mapView, activeJobCount }: JobMapStageProps) {
  const [mode, setMode] = useState<Mode>("checking");
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setMode(hasWebGL(document) ? "map" : "no-webgl");
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  return (
    <section
      aria-label="Job map"
      className="relative h-[min(62vh,560px)] min-h-80 overflow-hidden bg-[linear-gradient(rgb(200_168_120/0.08)_1px,transparent_1px),linear-gradient(90deg,rgb(200_168_120/0.08)_1px,transparent_1px)] bg-size-[44px_44px]"
    >
      {mapView === null ? (
        <Notice title="Map location not set yet">The owner chooses where this map opens in company settings.</Notice>
      ) : mode === "no-webgl" ? (
        <Notice title="This device can't show the 3D map.">Open the office on a computer or a newer phone to see it.</Notice>
      ) : mode === "map" ? (
        <Suspense fallback={null}>
          <JobMap mapView={mapView} reducedMotion={reducedMotion} />
        </Suspense>
      ) : null}
      <p className="hud pointer-events-none absolute top-3 left-3 m-0 bg-(--cc-deep)/85 px-3 py-1.5 text-[11px] text-ink">
        {activeJobCount === 0 ? "No active jobs yet" : "Active jobs appear on the map once they have an address."}
      </p>
    </section>
  );
}
