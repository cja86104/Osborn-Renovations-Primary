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
export type JobStatusTone = "progress" | "scheduled" | "estimate" | "finishing" | "hold" | "done" | "warranty" | "neutral";

const JOB_STATUS_TONES: Record<string, JobStatusTone> = {
  pre_construction: "estimate",
  scheduled: "scheduled",
  in_progress: "progress",
  on_hold: "hold",
  punch_list: "finishing",
  complete: "done",
  warranty: "warranty",
};

export function jobStatusTone(status: string): JobStatusTone {
  return JOB_STATUS_TONES[status] ?? "neutral";
}

/**
 * Fixed product status colors (spec §5.3; Warranty teal added 9 Dec 2026). In progress takes the installation's
 * accent instead, so it follows the brand. Used where a status needs one color, such as the map's job columns.
 */
const TONE_COLORS: Record<Exclude<JobStatusTone, "progress">, string> = {
  scheduled: "#EFE6D6",
  estimate: "#6F8FB8",
  finishing: "#7FAE6E",
  hold: "#E58A3A",
  done: "#A9B6C8",
  warranty: "#4FA39A",
  neutral: "#A9B6C8",
};

/** One color for a status tone; `accent` is the installation's accent as shown on dark screens. */
export function toneColor(tone: JobStatusTone, accent: string): string {
  return tone === "progress" ? accent : TONE_COLORS[tone];
}

/** What a job panel or action says when the job has been deleted or was never there. */
export const JOB_GONE = "This job no longer exists.";

/** The statuses a new job can start in (spec 2026-12-09 §5.5). */
export const NEW_JOB_STATUSES = ["pre_construction", "scheduled"] as const;

/** Longest work details and crew notes, in characters (0033 jobs_work_details_length, job_crew_notes_length). */
export const WORK_DETAILS_MAX = 4000;
export const CREW_NOTES_MAX = 2000;

/** Characters as Postgres char_length counts them (code points), not UTF-16 units: an emoji is one. */
export function charCount(text: string): number {
  // A surrogate pair is one code point; Postgres stores no lone surrogates, so pairs are all that differ.
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "x").length;
}
