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

/** How a status is colored in badges and the Job Status panel (locked Command Center mockup; always with its label). */
export type JobStatusTone = "progress" | "scheduled" | "estimate" | "finishing" | "hold" | "done" | "neutral";

const JOB_STATUS_TONES: Record<string, JobStatusTone> = {
  pre_construction: "estimate",
  scheduled: "scheduled",
  in_progress: "progress",
  on_hold: "hold",
  punch_list: "finishing",
  complete: "done",
  warranty: "done",
};

export function jobStatusTone(status: string): JobStatusTone {
  return JOB_STATUS_TONES[status] ?? "neutral";
}
