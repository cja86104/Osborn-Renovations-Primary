import { adminClient } from "./clients";

/** Removes every file record and stored object belonging to the given test jobs. */
export async function removeTestFiles(jobIds: string[]): Promise<void> {
  const admin = adminClient();
  const { data, error } = await admin.from("files").select("id, bucket, path").in("job_id", jobIds);
  if (error !== null) throw new Error(`removeTestFiles read: ${error.message}`);
  const byBucket = new Map<string, string[]>();
  for (const f of data) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    const removed = await admin.storage.from(bucket).remove(paths);
    if (removed.error !== null) throw new Error(`removeTestFiles storage: ${removed.error.message}`);
  }
  const deleted = await admin.from("files").delete().in("job_id", jobIds);
  if (deleted.error !== null) throw new Error(`removeTestFiles rows: ${deleted.error.message}`);
}

/** Removes every file record and stored object uploaded by the given test users (derivatives included). */
export async function removeFilesUploadedBy(userIds: string[]): Promise<void> {
  const admin = adminClient();
  const { data, error } = await admin.from("files").select("id, bucket, path").in("uploaded_by", userIds);
  if (error !== null) throw new Error(`removeFilesUploadedBy read: ${error.message}`);
  const byBucket = new Map<string, string[]>();
  for (const f of data) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    const removed = await admin.storage.from(bucket).remove(paths);
    if (removed.error !== null) throw new Error(`removeFilesUploadedBy storage: ${removed.error.message}`);
  }
  const deleted = await admin.from("files").delete().in("uploaded_by", userIds);
  if (deleted.error !== null) throw new Error(`removeFilesUploadedBy rows: ${deleted.error.message}`);
}
