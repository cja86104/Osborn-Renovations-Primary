import { useEffect } from "react";

/** The id a job card carries so a notification link (`?job=<id>`) can bring it into view. */
export function jobCardId(jobId: string): string {
  return `job-${jobId}`;
}

/**
 * When the page was opened for one job (`?job=<id>`, from "You were added to …"), scroll its card into view.
 * Runs in the browser only, after the page draws.
 */
export function useOpenedJob(jobId: string | null): void {
  useEffect(() => {
    if (jobId === null) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(jobCardId(jobId))?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, [jobId]);
}
