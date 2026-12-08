/** Every job status, in workflow order (jobs_status_check). */
export const JOB_STATUSES = [
  "pre_construction",
  "scheduled",
  "in_progress",
  "on_hold",
  "punch_list",
  "complete",
  "warranty",
] as const;

const JOB_STATUS_LABELS: Record<string, string> = {
  pre_construction: "Pre-construction",
  scheduled: "Scheduled",
  in_progress: "In progress",
  on_hold: "On hold",
  punch_list: "Punch list",
  complete: "Complete",
  warranty: "Warranty",
};

/** The database stores status as text checked against this list (jobs_status_check). */
export function jobStatusLabel(status: string): string {
  return JOB_STATUS_LABELS[status] ?? status;
}
