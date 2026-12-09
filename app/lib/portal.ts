/** The job the homeowner portal shows: the one asked for if it is theirs, otherwise their newest; null with none. */
export function pickJob<T extends { id: string; created_at: string }>(jobs: T[], requested: string | null): T | null {
  const asked = requested === null ? undefined : jobs.find((job) => job.id === requested);
  if (asked !== undefined) return asked;
  let newest: T | null = null;
  for (const job of jobs) {
    if (newest === null || Date.parse(job.created_at) > Date.parse(newest.created_at)) newest = job;
  }
  return newest;
}
