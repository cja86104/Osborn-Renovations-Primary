// A quick job and its total, written straight to the tables, for tests of the ledger under them (0053). What the app
// calls to make one is tested in quick-jobs.test.ts.
import { randomBytes, randomUUID } from "node:crypto";
import type { IsolatedDatabase } from "./postgres";

export type QuickJob = { job: string; customer: string; email: string | null };
export type QuickInvoice = { id: string; key: string; number: number };

export function quickJobSteps(database: () => IsolatedDatabase) {
  const admin = () => database().admin;
  const id = async (sql: string, values: unknown[]): Promise<string> => {
    const row = (await admin().query<{ id: string }>(sql, values)).rows[0];
    if (row === undefined) throw new Error("nothing was made");
    return row.id;
  };

  /** A scheduled job with a customer, marked as a quick job. */
  async function quickJob(opts: { name?: string; email?: string | null } = {}): Promise<QuickJob> {
    const email = opts.email === undefined ? `rosa-${randomUUID().slice(0, 8)}@example.test` : opts.email;
    const customer = await id("insert into public.customers (display_name, phone, email) values ('Rosa Alvarez', '7175550148', $1) returning id", [email]);
    const job = await id("insert into public.jobs (name, status, customer_id) values ($1, 'scheduled', $2) returning id", [opts.name ?? "Leaking kitchen sink", customer]);
    await admin().query("insert into public.quick_jobs (job_id, scheduled_at) values ($1, now() + interval '1 hour')", [job]);
    return { job, customer, email };
  }

  /** The job's total: open from the start and due today. */
  async function total(job: string, cents = 18500): Promise<QuickInvoice> {
    const key = randomBytes(32).toString("hex");
    const { rows } = await admin().query<{ id: string; number: number }>(
      `insert into public.invoices (number, job_id, name, amount_cents, status, send_when_ready, due_on, sent_at, link_key)
       select coalesce((select max(number) from public.invoices), 1000) + 1, j.id, j.name, $2, 'open', false, public.company_today(), clock_timestamp(), $3
       from public.jobs j where j.id = $1 returning id, number`,
      [job, cents, key],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("no total");
    return { ...row, key };
  }

  return { quickJob, total };
}
