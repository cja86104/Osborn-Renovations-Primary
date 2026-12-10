import { Cylinder } from "@react-three/drei";
import { Coordinates } from "react-three-map/maplibre";
import { jobStatusTone, toneColor } from "~/lib/jobs";
import type { MapJob } from "~/lib/job-site";
import { columnScale } from "~/lib/map/job-filter";

/** Full column height in meters (the company beacon is 220 m); Warranty columns are a third of it. */
const COLUMN_HEIGHT = 180;
const COLUMN_RADIUS = 26;

type JobColumnsProps = { jobs: readonly MapJob[]; accent: string; onSelect: (jobId: string) => void };

/**
 * One glowing column per job at its map pin (locked Command Center mockup), colored by status. Clicking a column
 * opens the job; the callouts (HTML buttons beside each column) are the keyboard and screen-reader route.
 */
export function JobColumns({ jobs, accent, onSelect }: JobColumnsProps) {
  return (
    <>
      {jobs.map((job) => {
        const height = COLUMN_HEIGHT * columnScale(job.status);
        const color = toneColor(jobStatusTone(job.status), accent);
        return (
          <Coordinates key={job.id} latitude={job.lat} longitude={job.lng}>
            <Cylinder
              args={[COLUMN_RADIUS, COLUMN_RADIUS, height, 20]}
              position={[0, height / 2, 0]}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(job.id);
              }}
            >
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.55} transparent opacity={0.9} />
            </Cylinder>
          </Coordinates>
        );
      })}
    </>
  );
}
