// One-time setup of a new installation: the first owner and the company record.
// Usage (from the repo folder):
//   npm run bootstrap:owner -- --target testing --email <e> --name "<name>" --company "<legal name>" \
//     --timezone America/New_York --primary "#0F2340" --secondary "#C8A878"
//   Production adds: --target production --confirm cggyplbjclillyggwuts
// Reads SUPABASE_URL / SUPABASE_SECRET_KEY (production) or TEST_SUPABASE_URL / TEST_SUPABASE_SECRET_KEY
// (testing) from .env / .env.local. Prints only the new user id.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../app/lib/database.types.ts";
import { parseBootstrapArgs } from "./lib/bootstrap-args.ts";
import { bootstrapOwner } from "./lib/bootstrap.ts";
import { assertNotProduction, PRODUCTION_PROJECT_REF } from "./lib/production-guard.ts";

const input = parseBootstrapArgs(process.argv.slice(2));
const url = (input.target === "production" ? process.env.SUPABASE_URL : process.env.TEST_SUPABASE_URL) ?? "";
const secret = (input.target === "production" ? process.env.SUPABASE_SECRET_KEY : process.env.TEST_SUPABASE_SECRET_KEY) ?? "";
if (url === "" || secret === "") {
  throw new Error(
    input.target === "production"
      ? "SUPABASE_URL and SUPABASE_SECRET_KEY must be set for a production bootstrap."
      : "TEST_SUPABASE_URL and TEST_SUPABASE_SECRET_KEY must be set for a testing bootstrap.",
  );
}
if (input.target === "production") {
  if (!url.toLowerCase().includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(`--target production but SUPABASE_URL is not the production project (${PRODUCTION_PROJECT_REF}).`);
  }
} else {
  assertNotProduction(url, "TEST_SUPABASE_URL");
}

const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const { userId } = await bootstrapOwner(admin, {
  email: input.email,
  displayName: input.displayName,
  legalName: input.legalName,
  timezone: input.timezone,
  brandPrimary: input.brandPrimary,
  brandSecondary: input.brandSecondary,
});
console.log(`Owner created: ${userId}`);
