// Throwaway accounts in Osborn Testing for clicking through the app locally (never production).
//   npm run review:accounts         create (or recreate) them and print sign-in details
//   npm run review:clean            remove them
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../app/lib/database.types.ts";
import { assertNotProduction } from "./lib/production-guard.ts";

const url = process.env.TEST_SUPABASE_URL ?? "";
const secret = process.env.TEST_SUPABASE_SECRET_KEY ?? "";
assertNotProduction(url, "TEST_SUPABASE_URL");
if (secret === "") throw new Error("TEST_SUPABASE_SECRET_KEY is missing from .env.local.");
const admin = createClient<Database>(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const DOMAIN = "review.example.test";
const SUB_COMPANY = "Review Plumbing (test)";
const JOB = "Review kitchen remodel (test)";
const PEOPLE = [
  { role: "owner", name: "Review Owner" },
  { role: "office", name: "Review Office" },
  { role: "crew_lead", name: "Review Crew Lead" },
  { role: "crew", name: "Review Crew" },
  { role: "sub", name: "Review Plumber" },
  { role: "homeowner", name: "Review Homeowner" },
] as const;

async function clean(): Promise<void> {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error !== null) throw error;
    for (const user of data.users) {
      if (user.email?.endsWith(`@${DOMAIN}`) === true) {
        const removed = await admin.auth.admin.deleteUser(user.id);
        if (removed.error !== null) throw removed.error;
      }
    }
    if (data.users.length < 200) break;
  }
  const jobs = await admin.from("jobs").delete().eq("name", JOB);
  if (jobs.error !== null) throw jobs.error;
  const subs = await admin.from("sub_companies").delete().eq("name", SUB_COMPANY);
  if (subs.error !== null) throw subs.error;
  // Notification emails queued for the review accounts (0015) are never sent from Testing; remove them.
  const queued = await admin.from("outbound_operations").delete().like("recipient", `%@${DOMAIN}`);
  if (queued.error !== null) throw queued.error;
}

async function create(): Promise<void> {
  await clean();
  const sub = await admin.from("sub_companies").insert({ name: SUB_COMPANY, trade: "Plumbing" }).select("id").single();
  if (sub.error !== null) throw sub.error;
  const job = await admin.from("jobs").insert({ name: JOB }).select("id").single();
  if (job.error !== null) throw job.error;

  console.log("Review accounts in Osborn Testing. Staff: password sign-in at http://localhost:5173/auth/sign-in.");
  console.log("Trade partners and homeowners sign in by email link only: open their one-time link below (expires).\n");
  for (const person of PEOPLE) {
    const email = `${person.role.replace("_", "-")}@${DOMAIN}`;
    const staff = person.role !== "sub" && person.role !== "homeowner";
    // Homeowners and subs never get a password (approved design: email links only).
    const password = staff ? randomBytes(12).toString("base64url") : undefined;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error !== null) throw created.error;
    const id = created.data.user.id;
    const profile = await admin.from("profiles").insert({
      id,
      role: person.role,
      display_name: person.name,
      sub_company_id: person.role === "sub" ? sub.data.id : null,
    });
    if (profile.error !== null) throw profile.error;
    const contact = await admin.from("profile_contacts").insert({ profile_id: id, email });
    if (contact.error !== null) throw contact.error;
    if (person.role !== "owner" && person.role !== "office") {
      const member = await admin.from("job_members").insert({ job_id: job.data.id, user_id: id, job_role: "crew" });
      if (member.error !== null) throw member.error;
    }
    if (password !== undefined) {
      console.log(`  ${person.name.padEnd(18)} ${email.padEnd(34)} ${password}`);
    } else {
      const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (link.error !== null) throw link.error;
      const signIn = `http://localhost:5173/auth/callback?token_hash=${link.data.properties.hashed_token}&type=magiclink&next=%2Foffice`;
      console.log(`  ${person.name.padEnd(18)} ${email.padEnd(34)} ${signIn}`);
    }
  }
  console.log("\nRemove them with: npm run review:clean");
}

if (process.argv.includes("--clean")) {
  await clean();
  console.log("Review accounts removed.");
} else {
  await create();
}
