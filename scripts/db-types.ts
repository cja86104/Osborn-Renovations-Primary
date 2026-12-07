// Regenerates app/lib/database.types.ts from the Osborn Testing database schema.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertDatabaseUrl } from "./lib/database-url.ts";
import { assertNotProduction } from "./lib/production-guard.ts";
import { runSupabase } from "./lib/supabase-cli.ts";

const url = process.env.TEST_DATABASE_URL ?? "";
assertNotProduction(url, "TEST_DATABASE_URL");
assertDatabaseUrl(url, "TEST_DATABASE_URL");

const result = runSupabase(["gen", "types", "--lang=typescript", "--schema", "public", `--remote=${url}`], true);
if (result.status !== 0 || result.stdout.trim() === "") {
  console.error("Type generation failed; app/lib/database.types.ts was not changed.");
  process.exit(result.status ?? 1);
}
const target = fileURLToPath(new URL("../app/lib/database.types.ts", import.meta.url));
writeFileSync(target, result.stdout, "utf8");
console.log("Wrote app/lib/database.types.ts");
