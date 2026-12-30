// 0054 on a throwaway Postgres: making a quick job, its total, its time, calling it off, and who may do or see what
// (spec 2026-12-29 §5–§9). Plan docs/superpowers/plans/2026-12-29-phase-5b-quick-jobs.md Task 2.
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shapeQuickCard } from "~/lib/quick-jobs";
import { contractSteps } from "./support/contracts";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";
import { proposalSteps } from "./support/proposals";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const admin = () => database().admin;
const sessions = new Map<string, Promise<Client>>();
function as(userId: string): Promise<Client> {
  const session = sessions.get(userId) ?? fx.as(userId);
  sessions.set(userId, session);
  return session;
}
const p = proposalSteps(database, as);
const c = contractSteps(database, fx, p, as);

type SetTotal = { ok: boolean; invoice?: string; reason?: string };
type Total = { invoice: string; key?: string; amount_cents: number; balance_cents: number; state: string; live_payment: string | null; paid_at: string | null; paid_on: string | null; method: string | null; declined: boolean };
type Take = { job_id: string; name: string; scheduled_at: string; address: Record<string, string | null>; customer_name: string; customer_phone: string | null; called_off: boolean; total: Total | null };

const SITE = JSON.stringify({ address_line1: "122 S Pitt St", city: "Carlisle", region: "PA", postal_code: "17013" });
const WHEN = "2027-03-04T18:30:00Z";
let owner = "";
let office = "";
let lead = "";
let crew = "";

type Make = { going?: string[]; total?: number | null; site?: string; name?: string; actor?: string; customer?: string | null; when?: string | null };
async function make(o: Make = {}): Promise<string> {
  const r = await p.one(
    (await as(o.actor ?? office)).query<{ id: string }>(
      `select public.create_quick_job(p_name => $1, p_site => $2::jsonb, p_scheduled_at => $3, p_going => $4::uuid[], p_total_cents => $5,
         p_work_details => 'Drips under the basin.', p_crew_notes => 'Shutoff is stiff.', p_customer_name => $6, p_phone => '7175550148', p_email => 'rosa@example.test') as id`,
      [o.name ?? "Leaking kitchen sink", o.site ?? SITE, o.when === undefined ? WHEN : o.when, o.going ?? [crew], o.total ?? null, o.customer === undefined ? "Rosa Alvarez" : o.customer],
    ),
  );
  return r.id;
}
const setTotal = async (actor: string | Client, job: string, cents: number, replaces: string | null = null): Promise<SetTotal> =>
  (await p.one((typeof actor === "string" ? await as(actor) : actor).query<{ r: SetTotal }>("select public.set_quick_total($1, $2, $3) as r", [job, cents, replaces]))).r;
const take = async (actor: string, job: string): Promise<Take> => (await p.one((await as(actor)).query<{ r: Take }>("select public.quick_job_for_taker($1) as r", [job]))).r;
const start = async (key: string | undefined) => (await c.asServer<{ r: { ok: boolean; payment?: string; reason?: string } }>("select public.start_quick_payment($1) as r", [key]))[0]?.r;
const view = async (key: string | undefined) => (await c.asServer<{ r: Record<string, unknown> | null }>("select public.quick_pay_view($1) as r", [key]))[0]?.r;
const record = (payment: string | undefined, status: string) => c.asServer("select public.record_payment_state($1, $2, false, $3, null, 567)", [payment, status, `pi_${payment ?? ""}`]);
const off = async (actor: string, job: string, why = "Rosa fixed it herself.") => (await as(actor)).query("select public.call_off_quick_job($1, $2)", [job, why]);
const status = async (job: string) => (await p.one(admin().query<{ status: string }>("select status from public.jobs where id = $1", [job]))).status;
const told = async (kind: string, job: string) =>
  (await admin().query<{ recipient_id: string; title: string; link_path: string }>("select recipient_id, title, link_path from public.notifications where kind = $1 and entity_id = $2 order by created_at", [kind, job])).rows;
/** Every field name in a JSON answer, at any depth. */
function keys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keys);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => [k, ...keys(v)]);
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await c.company();
  owner = await fx.person("owner", { name: "John" });
  office = await fx.person("office", { name: "Office" });
  lead = await fx.person("crew_lead", { name: "Ben Kowalski" });
  crew = await fx.person("crew", { name: "Marcus Tate" });
}, 120_000);
afterAll(async () => {
  await started?.stop();
});

describe("making a quick job", () => {
  it("one call makes the job, house, customer, people, time and total, or nothing at all", async () => {
    const job = await make({ going: [crew, lead, crew], total: 18500 });
    const row = await p.one(
      admin().query<Record<string, unknown>>(
        `select j.name, j.status, j.work_details, n.body, u.display_name, j.invite_email, pr.address_line1, pr.customer_id = j.customer_id as same, q.scheduled_at, q.created_by,
           (select array_agg(m.user_id order by m.user_id) from public.job_members m where m.job_id = j.id) as going,
           (select i.amount_cents from public.invoices i where i.job_id = j.id) as total
         from public.jobs j join public.quick_jobs q on q.job_id = j.id join public.customers u on u.id = j.customer_id
         join public.properties pr on pr.id = j.property_id join public.job_crew_notes n on n.job_id = j.id where j.id = $1`,
        [job],
      ),
    );
    expect(row).toMatchObject({
      name: "Leaking kitchen sink", status: "scheduled", work_details: "Drips under the basin.", body: "Shutoff is stiff.", display_name: "Rosa Alvarez", invite_email: null,
      address_line1: "122 S Pitt St", same: true, scheduled_at: new Date(WHEN), created_by: office, going: [crew, lead].sort(), total: "18500",
    });
    const count = async () => (await p.one(admin().query<{ n: string }>("select (select count(*) from public.jobs) || ' ' || (select count(*) from public.customers) || ' ' || (select count(*) from public.quick_jobs) as n"))).n;
    const before = await count();
    expect(await sqlState(make({ total: 49 }))).toBe("22023");
    expect(await sqlState(make({ going: [crew, await fx.person("sub")] }))).toBe("22023");
    expect(await count()).toBe(before);
  });

  it("needs what's wrong, a street address and a time, and only active crew can go", async () => {
    await expect(make({ name: "  " })).rejects.toThrow("Say what's wrong (up to 120 characters).");
    await expect(make({ name: "x".repeat(121) })).rejects.toThrow("Say what's wrong (up to 120 characters).");
    await expect(make({ site: JSON.stringify({ city: "Carlisle" }) })).rejects.toThrow("Add the street address, so whoever goes can find it.");
    await expect(make({ when: null })).rejects.toThrow("Pick a day and time.");
    await expect(make({ customer: null })).rejects.toThrow("Add the customer");
    for (const person of [office, await fx.person("homeowner"), await fx.person("crew", { status: "disabled" })]) {
      await expect(make({ going: [person] })).rejects.toThrow("Only active crew can be sent.");
    }
  });

  it("the people going are told once, and nobody can be going", async () => {
    const job = await make({ going: [crew] });
    expect(await told("job_assigned", job)).toEqual([{ recipient_id: crew, title: "You were added to Leaking kitchen sink", link_path: `/field?job=${job}` }]);
    const alone = await make({ going: [] });
    expect((await take(office, alone)).total).toBeNull();
  });
});

describe("the total", () => {
  it("whoever goes sets it when office didn't, and the code has a link", async () => {
    const job = await make();
    expect((await take(crew, job)).total).toBeNull();
    const set = await setTotal(crew, job, 18500);
    expect(set.ok).toBe(true);
    const { total } = await take(crew, job);
    expect(total).toMatchObject({ invoice: set.invoice, amount_cents: 18500, balance_cents: 18500, state: "open", live_payment: null, declined: false, paid_at: null });
    expect(total?.key).toMatch(/^[0-9a-f]{64}$/);
    expect(await view(total?.key)).toMatchObject({ state: "open", amount_cents: 18500 });
  });

  it("has Stripe's limits", async () => {
    const job = await make();
    for (const cents of [0, 49, 100_000_000, -5]) expect(await sqlState(setTotal(crew, job, cents)), String(cents)).toBe("22023");
  });

  it("changing it makes a new link, and the old one says replaced and can't be paid", async () => {
    const job = await make({ total: 18500 });
    const old = (await take(crew, job)).total;
    const next = await setTotal(crew, job, 22000, old?.invoice);
    expect(next.ok).toBe(true);
    const now = (await take(crew, job)).total;
    expect(now).toMatchObject({ invoice: next.invoice, amount_cents: 22000 });
    expect(now?.key).not.toBe(old?.key);
    expect(await view(old?.key)).toMatchObject({ state: "replaced" });
    expect(await start(old?.key)).toEqual({ ok: false, reason: "not_billable" });
    const kept = await p.one(admin().query<Record<string, unknown>>("select status, void_reason, voided_by, amount_cents from public.invoices where id = $1", [old?.invoice]));
    expect(kept).toEqual({ status: "void", void_reason: "Total changed", voided_by: crew, amount_cents: "18500" });
  });

  it("the same amount again keeps the same link", async () => {
    const job = await make({ total: 18500 });
    const before = (await take(crew, job)).total;
    expect(await setTotal(crew, job, 18500, before?.invoice)).toEqual({ ok: true, invoice: before?.invoice });
    expect(await setTotal(office, job, 18500)).toEqual({ ok: true, invoice: before?.invoice });
  });

  it("two totals at once: one wins, the other is told it changed", async () => {
    const job = await make();
    const one = await fx.as(crew);
    const two = await fx.as(office);
    await one.query("begin");
    const first = await setTotal(one, job, 18500);
    const waiting = setTotal(two, job, 22000);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await one.query("commit");
    expect(await waiting).toEqual({ ok: false, reason: "changed" });
    expect((await take(office, job)).total?.invoice).toBe(first.invoice);
    // One that has since gone counts as changed too.
    expect(await setTotal(office, await make(), 100, first.invoice)).toEqual({ ok: false, reason: "changed" });
  });

  it("can't change under a live or received payment", async () => {
    const job = await make({ total: 18500 });
    const total = (await take(crew, job)).total;
    const s = await start(total?.key);
    expect(await setTotal(crew, job, 22000, total?.invoice)).toEqual({ ok: false, reason: "paying" });
    expect((await p.one((await as(crew)).query<{ id: string }>("select public.quick_live_payment($1) as id", [job]))).id).toBe(s?.payment);
    expect((await take(crew, job)).total?.live_payment).toBe(s?.payment);
    await record(s?.payment, "processing");
    expect(await setTotal(crew, job, 22000, total?.invoice)).toEqual({ ok: false, reason: "paid" });
    await record(s?.payment, "succeeded");
    expect(await setTotal(crew, job, 22000, total?.invoice)).toEqual({ ok: false, reason: "paid" });
    expect(await setTotal(crew, job, 18500, total?.invoice)).toEqual({ ok: false, reason: "paid" });
    expect((await take(crew, job)).total).toMatchObject({ state: "paid", balance_cents: 0, method: "card", live_payment: null });
    expect(await status(job)).toBe("complete");
  });

  it("a total set on a job renamed past 120 characters is cut to fit", async () => {
    const job = await make();
    await admin().query("update public.jobs set name = $2 where id = $1", [job, "y".repeat(150)]);
    const set = await setTotal(crew, job, 5000);
    expect((await p.one(admin().query<{ name: string }>("select name from public.invoices where id = $1", [set.invoice]))).name).toHaveLength(120);
  });
});

describe("who can do what", () => {
  it("someone taken off the job loses it at once", async () => {
    const job = await make({ total: 18500 });
    expect((await take(crew, job)).total).not.toBeNull();
    await (await as(office)).query("select public.remove_job_member($1, $2)", [job, crew]);
    const client = await as(crew);
    for (const sql of ["select public.quick_job_for_taker($1)", "select public.set_quick_total($1, 500)", "select public.quick_live_payment($1)"]) expect(await sqlState(client.query(sql, [job])), sql).toBe("42501");
    expect((await p.one(client.query<{ r: Take[] }>("select public.my_quick_jobs() as r"))).r.map((j) => j.job_id)).not.toContain(job);
  });

  it("another job's crew, trade partners, homeowners and disabled people get nothing from any function", async () => {
    const job = await make({ total: 18500 });
    const gone = await fx.person("crew");
    await fx.member(job, gone);
    await admin().query("update public.profiles set status = 'disabled' where id = $1", [gone]);
    const people: string[] = [gone, await fx.person("crew")];
    for (const role of ["sub", "homeowner"] as const) {
      const id = await fx.person(role);
      await fx.member(job, id);
      people.push(id);
    }
    for (const id of people) {
      const client = await as(id);
      for (const sql of ["select public.quick_job_for_taker($1)", "select public.set_quick_total($1, 500)", "select public.quick_live_payment($1)", "select public.quick_job_card($1)", "select public.move_quick_job($1, now())", "select public.call_off_quick_job($1, 'No')"]) {
        expect(await sqlState(client.query(sql, [job])), sql).toBe("42501");
      }
    }
    for (const id of people.slice(2)) expect(await sqlState((await as(id)).query("select public.my_quick_jobs()"))).toBe("42501");
  });

  it("an ordinary job is nobody's quick job", async () => {
    const plain = await fx.job("Kitchen remodel");
    await fx.member(plain, crew);
    for (const id of [crew, office, owner]) expect(await sqlState((await as(id)).query("select public.set_quick_total($1, 500)", [plain]))).toBe("42501");
    expect((await p.one((await as(office)).query<{ r: unknown }>("select public.quick_job_card($1) as r", [plain]))).r).toBeNull();
  });

  it("crew can't make one, call it off, move it, see its card, record, take back or refund", async () => {
    const job = await make({ total: 18500, going: [crew, lead] });
    const total = (await take(crew, job)).total;
    const check = (await p.one((await as(office)).query<{ id: string }>("select public.record_offline_payment($1, 'check', 100, public.company_today(), '1') as id", [total?.invoice]))).id;
    for (const id of [crew, lead]) {
      expect(await sqlState(make({ actor: id }))).toBe("42501");
      const client = await as(id);
      const calls: [string, unknown[]][] = [
        ["select public.call_off_quick_job($1, 'No')", [job]], ["select public.move_quick_job($1, now())", [job]], ["select public.quick_job_card($1)", [job]],
        ["select public.record_offline_payment($1, 'cash', 100, current_date)", [total?.invoice]], ["select public.take_back_payment($1, 'No')", [check]], ["select public.start_refund($1, 100, 'No', 'No')", [check]],
        ["select public.money_list()", []],
      ];
      for (const [sql, values] of calls) expect(await sqlState(client.query(sql, values)), sql).toBe("42501");
      for (const table of ["invoices", "payments", "quick_jobs"]) expect((await client.query(`select 1 from public.${table}`)).rows, table).toEqual([]);
    }
  });

  it("the person going sees where to go, who to call and the total, and no other money", async () => {
    const job = await make({ total: 18500 });
    const total = (await take(crew, job)).total;
    const s = await start(total?.key);
    await record(s?.payment, "succeeded");
    await (await as(owner)).query("select public.start_refund($1, 500, 'Private reason')", [s?.payment]);
    const seen = await take(crew, job);
    expect(seen).toMatchObject({
      job_id: job, name: "Leaking kitchen sink", customer_name: "Rosa Alvarez", customer_phone: "7175550148", called_off: false,
      address: { line1: "122 S Pitt St", line2: null, city: "Carlisle", region: "PA", postal_code: "17013" },
    });
    expect(keys(seen).sort()).toEqual([
      "address", "amount_cents", "balance_cents", "called_off", "city", "customer_name", "customer_phone", "declined", "invoice", "job_id", "key", "line1", "line2", "live_payment",
      "method", "name", "paid_at", "paid_on", "postal_code", "region", "scheduled_at", "state", "total",
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/Private|567|pi_|rosa@example/);
  });

  it("Today lists a person's own quick jobs until they are done, with no link", async () => {
    const mine = await make({ total: 18500 });
    const theirs = await make({ going: [lead] });
    const list = async () => (await p.one((await as(crew)).query<{ r: Take[] }>("select public.my_quick_jobs() as r"))).r;
    const jobs = await list();
    expect(jobs.map((j) => j.job_id)).toContain(mine);
    expect(jobs.map((j) => j.job_id)).not.toContain(theirs);
    expect(jobs.flatMap(keys)).not.toContain("key");
    await admin().query("update public.jobs set status = 'complete' where id = $1", [mine]);
    expect((await list()).map((j) => j.job_id)).not.toContain(mine);
  });

  it("the office's card has the link, who set the total, the payments and the fee", async () => {
    const job = await make({ going: [crew, lead] });
    const empty = await p.one((await as(office)).query<{ r: Record<string, unknown> }>("select public.quick_job_card($1) as r", [job]));
    expect(empty.r).toMatchObject({ job_id: job, going: ["Ben Kowalski", "Marcus Tate"], called_off: null, customer_name: "Rosa Alvarez", total: null });
    expect(shapeQuickCard(empty.r)).toMatchObject({ jobId: job, going: ["Ben Kowalski", "Marcus Tate"], total: null });
    await setTotal(crew, job, 18500);
    const s = await start((await take(crew, job)).total?.key);
    await record(s?.payment, "succeeded");
    const { r } = await p.one((await as(owner)).query<{ r: { total: Record<string, unknown> & { payments: { fee_cents: number }[] } } }>("select public.quick_job_card($1) as r", [job]));
    expect(r.total).toMatchObject({ state: "paid", amount_cents: 18500, set_by: "Marcus Tate", live_payment: null, declined: false });
    expect(r.total.key).toMatch(/^[0-9a-f]{64}$/);
    expect(r.total.payments[0]?.fee_cents).toBe(567);
    // The screen reads exactly what Postgres answers.
    expect(shapeQuickCard(r).total).toMatchObject({ amountCents: 18500, balanceCents: 0, setBy: "Marcus Tate", state: "paid" });
  });
});

describe("changing the time and calling it off", () => {
  it("moving it tells whoever is going, once, and never the one who moved it", async () => {
    const job = await make({ going: [crew, lead] });
    await (await as(office)).query("select public.move_quick_job($1, '2027-03-05T14:00:00Z')", [job]);
    await (await as(office)).query("select public.move_quick_job($1, '2027-03-05T14:00:00Z')", [job]);
    const notices = await told("quick_job_moved", job);
    expect(notices.map((n) => n.recipient_id).sort()).toEqual([crew, lead].sort());
    expect(notices[0]).toMatchObject({ title: "Now Fri, Mar 5, 9:00 AM: Leaking kitchen sink", link_path: `/field?job=${job}` });
    await expect((await as(office)).query("select public.move_quick_job($1, null)", [job])).rejects.toThrow("Pick a day and time.");
  });

  it("calling off voids the total, tells whoever was going, and completes the job", async () => {
    const job = await make({ total: 18500 });
    const total = (await take(crew, job)).total;
    await expect(off(office, job, " ")).rejects.toThrow("Say why it is called off (up to 500 characters).");
    await off(office, job);
    expect(await status(job)).toBe("complete");
    expect(await view(total?.key)).toBeNull();
    expect(await start(total?.key)).toEqual({ ok: false, reason: "not_billable" });
    expect((await told("quick_job_called_off", job)).map((n) => [n.recipient_id, n.title])).toEqual([[crew, "Called off, don't go: Leaking kitchen sink"]]);
    expect(await take(crew, job)).toMatchObject({ called_off: true, total: null });
    const { r } = await p.one((await as(office)).query<{ r: unknown }>("select public.quick_job_card($1) as r", [job]));
    expect(r).toMatchObject({ called_off: { by: "Office", reason: "Rosa fixed it herself." }, total: null });
    expect(shapeQuickCard(r).calledOff).toMatchObject({ by: "Office", reason: "Rosa fixed it herself." });
    expect(await setTotal(crew, job, 500)).toEqual({ ok: false, reason: "called_off" });
    await expect(off(office, job)).rejects.toThrow("This job was already called off.");
    await expect((await as(office)).query("select public.move_quick_job($1, now())", [job])).rejects.toThrow("This job was called off.");
  });

  it("is refused while a page is open, or once money is received or on its way", async () => {
    const job = await make({ total: 18500 });
    const s = await start((await take(crew, job)).total?.key);
    await expect(off(owner, job)).rejects.toThrow("The customer has the payment page open. Try again in a moment.");
    await record(s?.payment, "processing");
    await expect(off(owner, job)).rejects.toThrow("Money was received for this job, so it can't be called off.");
    await record(s?.payment, "succeeded");
    await expect(off(owner, job)).rejects.toThrow("Money was received for this job, so it can't be called off.");
  });
});

describe("asking Stripe", () => {
  const claim = async (payment: string | undefined) => (await c.asServer<{ r: boolean }>("select public.claim_payment_check($1) as r", [payment]))[0]?.r;
  const note = (payment: string | undefined, declined: boolean) => c.asServer("select public.note_payment_declined($1, $2)", [payment, declined]);

  it("a payment is checked with Stripe at most once every 3 seconds", async () => {
    const job = await make({ total: 18500 });
    const s = await start((await take(crew, job)).total?.key);
    expect(await claim(s?.payment)).toBe(true);
    expect(await claim(s?.payment)).toBe(false);
    await admin().query("update public.quick_payment_checks set asked_at = now() - interval '4 seconds' where payment_id = $1", [s?.payment]);
    expect(await claim(s?.payment)).toBe(true);
    await admin().query("update public.quick_payment_checks set asked_at = now() - interval '4 seconds' where payment_id = $1", [s?.payment]);
    await record(s?.payment, "succeeded");
    expect(await claim(s?.payment)).toBe(false);
    expect(await claim("00000000-0000-4000-8000-000000000000")).toBe(false);
  });

  it("a decline shows on both screens only while that page is open", async () => {
    const job = await make({ total: 18500 });
    const key = (await take(crew, job)).total?.key;
    const s = await start(key);
    await claim(s?.payment);
    await note(s?.payment, true);
    expect((await take(crew, job)).total?.declined).toBe(true);
    expect(await view(key)).toMatchObject({ state: "open", declined: true, live_payment: s?.payment });
    await note(s?.payment, false);
    expect((await take(crew, job)).total?.declined).toBe(false);
    await note(s?.payment, true);
    await record(s?.payment, "succeeded");
    expect((await take(crew, job)).total).toMatchObject({ state: "paid", declined: false });
    expect(await view(key)).toMatchObject({ state: "paid", declined: false, live_payment: null });
  });

  it("nobody signed in asks or notes, or reads the checks", async () => {
    for (const id of [owner, office, crew]) {
      const client = await as(id);
      expect(await sqlState(client.query("select public.claim_payment_check(gen_random_uuid())"))).toBe("42501");
      expect(await sqlState(client.query("select public.note_payment_declined(gen_random_uuid(), true)"))).toBe("42501");
      expect(await sqlState(client.query("select * from public.quick_payment_checks"))).toBe("42501");
    }
  });
});

describe("records to keep", () => {
  it("delete_job and delete_customer refuse a quick job", async () => {
    const job = await make({ going: [], total: 18500 });
    await admin().query("update public.jobs set status = 'pre_construction' where id = $1", [job]);
    await expect((await as(owner)).query("select public.delete_job($1)", [job])).rejects.toThrow("Only an empty pre-construction job can be deleted");
    const { customer_id } = await p.one(admin().query<{ customer_id: string }>("select customer_id from public.jobs where id = $1", [job]));
    await expect((await as(owner)).query("select public.delete_customer($1, 'Rosa Alvarez')", [customer_id])).rejects.toThrow("This customer has a job. Archive them instead.");
  });
});
