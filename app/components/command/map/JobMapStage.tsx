import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import type { MapJob } from "~/lib/job-site";
import { filterCounts, jobMatchesFilter, MAP_FILTER_STORAGE_KEY, type MapFilter, readMapFilter } from "~/lib/map/job-filter";
import type { MapView } from "~/lib/map/map-view";
import { hasWebGL } from "~/lib/map/webgl";
import { MapFilterChips } from "./MapFilterChips";

const JobMap = lazy(() => import("./JobMap.client"));
const FlatJobMap = lazy(() => import("./FlatJobMap.client"));

type JobMapStageProps = {
  mapView: MapView | null;
  jobs: readonly MapJob[];
  /** A job panel covers the map. */
  covered: boolean;
};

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
export function JobMapStage({ mapView, jobs, covered }: JobMapStageProps) {
  const [mode, setMode] = useState<Mode>("checking");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [beaconReady, setBeaconReady] = useState(false);
  const [touch, setTouch] = useState(false);

  // The remembered filter is read only in the browser, after hydration, so the server and first render agree.
  const [filter, setFilter] = useState<MapFilter>("all");
  const navigate = useNavigate();
  const visible = useMemo(() => jobs.filter((job) => jobMatchesFilter(job.status, filter)), [jobs, filter]);
  const counts = useMemo(() => filterCounts(jobs), [jobs]);
  const openJob = useCallback(
    (jobId: string) => {
      void navigate(`/office/jobs/${jobId}`, { preventScrollReset: true });
    },
    [navigate],
  );
  const chooseFilter = (next: MapFilter) => {
    setFilter(next);
    try {
      window.localStorage.setItem(MAP_FILTER_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private browsing); the choice still applies until the page closes.
    }
  };

  useEffect(() => {
    let storage: Storage | null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    setFilter(readMapFilter(storage));
    setMode(hasWebGL(() => document.createElement("canvas")) ? "map" : "no-webgl");
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  const strip = mapView !== null || visible.length === 0;

  return (
    <section
      aria-label="Job map"
      data-beacon={beaconReady ? "ready" : undefined}
      className="relative flex h-[min(62vh,560px)] min-h-80 flex-col overflow-hidden bg-[linear-gradient(color-mix(in_srgb,var(--color-accent)_8%,transparent)_1px,transparent_1px),linear-gradient(90deg,color-mix(in_srgb,var(--color-accent)_8%,transparent)_1px,transparent_1px)] bg-size-[44px_44px]"
    >
      {/* Phones: the filter is a strip above the map, so it never covers a job's callout. Desktop: over the map's
          top-left corner, as in the locked mockup. */}
      {strip && (
        <div className="relative z-[1001] flex shrink-0 flex-col items-start gap-2 border-b border-line bg-(--cc-deep)/90 px-3 py-2 lg:pointer-events-none lg:absolute lg:top-3 lg:left-3 lg:max-w-[calc(100%-4.5rem)] lg:border-0 lg:bg-transparent lg:p-0">
          {mapView !== null && (
            <div className="pointer-events-auto">
              <MapFilterChips value={filter} counts={counts} onChange={chooseFilter} />
            </div>
          )}
          {visible.length === 0 && (
            <p className="hud m-0 bg-(--cc-deep)/85 px-3 py-1.5 text-[11px] text-ink">
              {jobs.length === 0 ? "Jobs appear on the map once they have a map pin." : "No jobs on the map for this filter."}
            </p>
          )}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {mapView === null ? (
          <Notice title="Map location not set yet" />
        ) : mode === "no-webgl" ? (
          <MapErrorBoundary>
            <Suspense fallback={null}>
              <FlatJobMap mapView={mapView} jobs={visible} onSelectJob={openJob} />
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
                jobs={visible}
                onSelectJob={openJob}
                reducedMotion={reducedMotion}
                touch={touch}
                covered={covered}
                onBeaconReady={() => {
                  setBeaconReady(true);
                }}
              />
            </Suspense>
          </MapErrorBoundary>
        ) : null}
      </div>
    </section>
  );
}
