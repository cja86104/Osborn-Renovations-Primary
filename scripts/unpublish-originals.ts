// Removes unprocessed originals (and the copies made from them) from the public-site bucket in Osborn Testing.
// Before migration 0010 a logo upload stored its original there; 0010 refuses to apply while any remains.
//   npm run files:unpublish-originals -- --dry-run   list how many would be removed
//   npm run files:unpublish-originals                remove them
// Never production: if production ever holds a public original, 0010 stops there and Chris decides.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../app/lib/database.types.ts";
import { assertNotProduction } from "./lib/production-guard.ts";

const url = process.env.TEST_SUPABASE_URL ?? "";
const secret = process.env.TEST_SUPABASE_SECRET_KEY ?? "";
assertNotProduction(url, "TEST_SUPABASE_URL");
if (secret === "") throw new Error("TEST_SUPABASE_SECRET_KEY is missing from .env.local.");
const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const dryRun = process.argv.includes("--dry-run");

const originals = await admin.from("files").select("id").eq("bucket", "public-site").eq("variant", "original");
if (originals.error !== null) throw originals.error;
const originalIds = originals.data.map((f) => f.id);
if (originalIds.length === 0) {
  console.log("No originals in the public-site bucket. Nothing to do.");
  process.exit(0);
}

const copies = await admin.from("files").select("id").in("derivative_of", originalIds);
if (copies.error !== null) throw copies.error;
const allIds = [...originalIds, ...copies.data.map((f) => f.id)];
const rows = await admin.from("files").select("id, bucket, path").in("id", allIds);
if (rows.error !== null) throw rows.error;
console.log(`${String(originalIds.length)} public original(s), ${String(rows.data.length)} file record(s) in all.`);
if (dryRun) process.exit(0);

const byBucket = new Map<string, string[]>();
for (const f of rows.data) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
for (const [bucket, paths] of byBucket) {
  const removed = await admin.storage.from(bucket).remove(paths);
  if (removed.error !== null) throw removed.error;
}
// company_settings.logo_file_id is cleared by its ON DELETE SET NULL; derivative rows cascade.
const deleted = await admin.from("files").delete().in("id", originalIds);
if (deleted.error !== null) throw deleted.error;
console.log("Removed. Upload the company logo again in Settings if Osborn Testing needs one.");
