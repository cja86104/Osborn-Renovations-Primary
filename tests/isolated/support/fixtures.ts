// Shared fixtures for isolated database tests written from Phase 2 on. Fixtures use the superuser; tests act as
// the app's roles through `as`, with the sign-in method each role is allowed (email link for subs and homeowners).
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { IsolatedDatabase } from "./postgres";

export type Role = "owner" | "office" | "crew_lead" | "crew" | "sub" | "homeowner";

export function fixtures(database: () => IsolatedDatabase) {
  const roles = new Map<string, Role>();

  async function subCompany(name = "Pipes & Co"): Promise<string> {
    const { rows } = await database().admin.query<{ id: string }>("insert into public.sub_companies (name) values ($1) returning id", [name]);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("sub company not created");
    return id;
  }

  async function person(role: Role, opts: { status?: "active" | "disabled"; name?: string } = {}): Promise<string> {
    const db = database().admin;
    const id = randomUUID();
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.test`]);
    const company = role === "sub" ? await subCompany() : null;
    await db.query("insert into public.profiles (id, role, display_name, status, sub_company_id) values ($1, $2, $3, $4, $5)", [
      id,
      role,
      opts.name ?? `${role} person`,
      opts.status ?? "active",
      company,
    ]);
    roles.set(id, role);
    return id;
  }

  async function job(name = "Fixture Job"): Promise<string> {
    const { rows } = await database().admin.query<{ id: string }>("insert into public.jobs (name) values ($1) returning id", [name]);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("job not created");
    return id;
  }

  async function member(jobId: string, userId: string): Promise<void> {
    const role = roles.get(userId);
    if (role === undefined) throw new Error("member: unknown person");
    const jobRole = role === "office" || role === "owner" ? "crew" : role;
    const company =
      role === "sub"
        ? (await database().admin.query<{ sub_company_id: string }>("select sub_company_id from public.profiles where id = $1", [userId])).rows[0]
            ?.sub_company_id ?? null
        : null;
    await database().admin.query("insert into public.job_members (job_id, user_id, job_role, sub_company_id) values ($1, $2, $3, $4)", [
      jobId,
      userId,
      jobRole,
      company,
    ]);
  }

  /** A ready private file with the given audience; returns its id and storage path. */
  async function file(audience: string, opts: { jobId?: string | null; leadId?: string | null } = {}): Promise<{ id: string; path: string }> {
    const id = randomUUID();
    const path = `${id}/photo.jpg`;
    const columns = ["id", "bucket", "path", "job_id", "audience", "status", "mime_type", "byte_size", "sha256"];
    const values: unknown[] = [id, "private-files", path, opts.jobId ?? null, audience, "ready", "image/jpeg", 10, "a".repeat(64)];
    if (opts.leadId !== undefined) {
      columns.push("lead_id");
      values.push(opts.leadId);
    }
    await database().admin.query(
      `insert into public.files (${columns.join(", ")}) values (${columns.map((_, i) => `$${String(i + 1)}`).join(", ")})`,
      values,
    );
    return { id, path };
  }

  async function as(userId: string): Promise<Client> {
    const role = roles.get(userId);
    const emailLink = role === "sub" || role === "homeowner";
    return database().connectAs(userId, emailLink ? [{ method: "otp", timestamp: 1 }] : undefined);
  }

  return { person, subCompany, job, member, file, as };
}

/** The SQLSTATE of a failed query, or null when it succeeded. */
export async function sqlState(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : "unknown";
  }
}
