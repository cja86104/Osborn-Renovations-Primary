// Applies supabase/migrations to the Osborn Testing database.
// Usage: npm run db:push:test            (asks for confirmation)
//        npm run db:push:test -- --dry-run
import { assertDatabaseUrl } from "./lib/database-url.ts";
import { assertNotProduction } from "./lib/production-guard.ts";
import { runSupabase } from "./lib/supabase-cli.ts";

const url = process.env.TEST_DATABASE_URL ?? "";
assertNotProduction(url, "TEST_DATABASE_URL");
assertDatabaseUrl(url, "TEST_DATABASE_URL");

const result = runSupabase(["db", "push", `--remote=${url}`, ...process.argv.slice(2)], false);
process.exit(result.status ?? 1);
