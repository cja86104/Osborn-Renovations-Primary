// 0037 on a throwaway Postgres: staff pay and Add staff (Chris, 15 Dec 2026; spec 2026-12-15-staff-pay-design.md).
// Only owners see or change pay. Pay is kept as dated entries so a raise never changes an earlier day's answer; pay
// entered at invite moves into staff pay when the invitation is accepted and is dropped when it is replaced or revoked.
// Add staff turns a login the server just made into an active staff member, with pay, in one transaction.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);

beforeAll(async () => {
  started = await startIsolatedDatabase();
  await database().admin.query(
    "insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878') on conflict (id) do nothing",
  );
});
afterAll(async () => {
  await started?.stop();
});

type Pay = { starts_on: string; pay_type: string | null; amount_cents: number | null };

async function today(): Promise<string> {
  const { rows } = await database().admin.query<{ d: string }>("select public.company_today()::text as d");
  const d = rows[0]?.d;
  if (d === undefined) throw new Error("no company date");
  return d;
}

async function entries(person: string): Promise<Pay[]> {
  const { rows } = await database().admin.query<Pay>(
    "select starts_on::text, pay_type, amount_cents from public.staff_pay where profile_id = $1 order by starts_on",
    [person],
  );
  return rows;
}

async function setPay(client: Client, person: string, type: string | null, cents: number | null): Promise<void> {
  await client.query("select public.set_staff_pay(p_person => $1, p_type => $2, p_amount_cents => $3)", [person, type, cents]);
}

async function payOn(client: Client, person: string, day: string): Promise<{ pay_type: string; amount_cents: number } | null> {
  const { rows } = await client.query<{ pay_type: string; amount_cents: number }>("select * from public.staff_pay_now($1, $2::date)", [person, day]);
  return rows[0] ?? null;
}

function token(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: createHash("sha256").update(raw, "utf8").digest("hex") };
}

async function inviteWithPay(client: Client, email: string, role: string, type: string | null, cents: number | null): Promise<{ id: string; hash: string }> {
  const t = token();
  const { rows } = await client.query<{ id: string }>(
    `select public.invite_staff_with_pay(p_email => $1, p_display_name => 'New Person', p_role => $2::public.app_role, p_token => $3,
       p_expires_at => now() + interval '7 days', p_pay_type => $4, p_amount_cents => $5) as id`,
    [email, role, t.raw, type, cents],
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new Error("no invitation id");
  return { id, hash: t.hash };
}

async function invitationPay(id: string): Promise<number> {
  const { rows } = await database().admin.query("select 1 from public.invitation_pay where invitation_id = $1", [id]);
  return rows.length;
}

/** A login the way the server's admin createUser makes one: no profile yet. */
async function freshLogin(email: string, createdAgo = "0 minutes"): Promise<string> {
  const id = randomUUID();
  await database().admin.query(`insert into auth.users (id, email, created_at) values ($1, $2, now() - $3::interval)`, [id, email, createdAgo]);
  return id;
}

async function addStaff(client: Client, user: string, email: string, role: string, type: string | null = null, cents: number | null = null, job: string | null = null): Promise<void> {
  await client.query(
    `select public.add_staff_member(p_user => $1, p_email => $2, p_display_name => 'Maria Lopez', p_role => $3::public.app_role,
       p_job => $4, p_pay_type => $5, p_amount_cents => $6)`,
    [user, email, role, job, type, cents],
  );
}

const email = (label: string) => `${label}-${randomUUID().slice(0, 8)}@example.test`;

describe("staff pay (0037)", () => {
  it("owner sets, changes the same day, and clears pay", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    const day = await today();
    await setPay(owner, crew, "hourly", 3500);
    await setPay(owner, crew, "hourly", 3700);
    expect(await entries(crew)).toEqual([{ starts_on: day, pay_type: "hourly", amount_cents: 3700 }]);
    expect(await payOn(owner, crew, day)).toEqual({ pay_type: "hourly", amount_cents: 3700 });
    await setPay(owner, crew, null, null);
    expect(await entries(crew)).toEqual([{ starts_on: day, pay_type: null, amount_cents: null }]);
    expect(await payOn(owner, crew, day)).toBeNull();
  });

  it("clearing someone with no pay adds nothing", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    await setPay(owner, crew, null, null);
    expect(await entries(crew)).toEqual([]);
  });

  it("a raise keeps the earlier day's pay", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    await database().admin.query(
      "insert into public.staff_pay (profile_id, starts_on, pay_type, amount_cents) values ($1, public.company_today() - 1, 'hourly', 3700)",
      [crew],
    );
    await setPay(owner, crew, "hourly", 4000);
    const day = await today();
    const { rows } = await database().admin.query<{ d: string }>("select (public.company_today() - 1)::text as d");
    const yesterday = rows[0]?.d ?? "";
    expect(await payOn(owner, crew, yesterday)).toEqual({ pay_type: "hourly", amount_cents: 3700 });
    expect(await payOn(owner, crew, day)).toEqual({ pay_type: "hourly", amount_cents: 4000 });
  });

  it("only owners touch or read pay", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    await setPay(owner, crew, "hourly", 3700);
    const invite = await inviteWithPay(owner, email("inv"), "crew", "daily", 24000);
    const day = await today();
    for (const role of ["office", "crew_lead", "crew", "sub", "homeowner"] as const) {
      const client = await fx.as(await fx.person(role));
      expect(await sqlState(setPay(client, crew, "hourly", 1))).toBe("42501");
      expect(await sqlState(payOn(client, crew, day))).toBe("42501");
      expect((await client.query("select * from public.staff_pay")).rows).toEqual([]);
      expect((await client.query("select * from public.invitation_pay")).rows).toEqual([]);
      expect(await sqlState(client.query("insert into public.staff_pay (profile_id, starts_on) values ($1, current_date)", [crew]))).toBe("42501");
    }
    expect((await owner.query("select * from public.invitation_pay where invitation_id = $1", [invite.id])).rows).toHaveLength(1);
  });

  it("pay is only for staff", async () => {
    const owner = await fx.as(await fx.person("owner"));
    for (const role of ["sub", "homeowner"] as const) {
      expect(await sqlState(setPay(owner, await fx.person(role), "hourly", 3700))).toBe("22023");
    }
  });

  it("refuses amounts outside $0.01–$10,000,000 and half-filled pay", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    for (const cents of [0, -1, 1_000_000_001]) {
      expect(await sqlState(setPay(owner, crew, "hourly", cents))).toBe("22023");
    }
    expect(await sqlState(setPay(owner, crew, "hourly", null))).toBe("22023");
    expect(await sqlState(setPay(owner, crew, "fortnightly", 100))).toBe("22023");
    await setPay(owner, crew, "yearly", 1_000_000_000);
    expect((await entries(crew))[0]?.amount_cents).toBe(1_000_000_000);
  });

  it("invite pay moves into staff pay on accept, starting that day", async () => {
    const ownerId = await fx.person("owner");
    const owner = await fx.as(ownerId);
    const address = email("accept");
    const invite = await inviteWithPay(owner, address, "crew", "hourly", 3700);
    expect(await invitationPay(invite.id)).toBe(1);
    const invitee = await freshLogin(address);
    const client = await database().connectAs(invitee);
    await client.query("select public.redeem_invitation($1)", [invite.hash]);
    expect(await entries(invitee)).toEqual([{ starts_on: await today(), pay_type: "hourly", amount_cents: 3700 }]);
    const { rows } = await database().admin.query<{ created_by: string }>("select created_by from public.staff_pay where profile_id = $1", [invitee]);
    expect(rows[0]?.created_by).toBe(ownerId);
    expect(await invitationPay(invite.id)).toBe(0);
  });

  it("an invite without pay leaves the person on the role rate", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const address = email("nopay");
    const invite = await inviteWithPay(owner, address, "office", null, null);
    expect(await invitationPay(invite.id)).toBe(0);
    const invitee = await freshLogin(address);
    await (await database().connectAs(invitee)).query("select public.redeem_invitation($1)", [invite.hash]);
    expect(await entries(invitee)).toEqual([]);
  });

  it("invite pay is dropped when the invitation is replaced or revoked", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const address = email("replace");
    const first = await inviteWithPay(owner, address, "crew", "hourly", 3000);
    const second = await inviteWithPay(owner, address, "crew", "hourly", 3200);
    expect(await invitationPay(first.id)).toBe(0);
    expect(await invitationPay(second.id)).toBe(1);
    await owner.query("select public.revoke_invitation($1)", [second.id]);
    expect(await invitationPay(second.id)).toBe(0);
  });

  it("office can't send pay with an invite, and pay is for staff roles only", async () => {
    const office = await fx.as(await fx.person("office"));
    expect(await sqlState(inviteWithPay(office, email("office"), "crew", "hourly", 3700))).toBe("42501");
    const owner = await fx.as(await fx.person("owner"));
    expect(await sqlState(inviteWithPay(owner, email("sub"), "homeowner", "hourly", 3700))).toBe("22023");
  });
});

describe("final review fixes (0037)", () => {
  it("pay can't be sent with an invitation to someone who already has an account", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    const { rows } = await database().admin.query<{ email: string }>("select email from auth.users where id = $1", [crew]);
    const job = await fx.job("Existing Crew Job");
    const t = token();
    const state = await sqlState(
      owner.query(
        `select public.invite_staff_with_pay(p_email => $1, p_display_name => 'Joe', p_role => 'crew', p_token => $2,
           p_expires_at => now() + interval '7 days', p_job => $3, p_pay_type => 'hourly', p_amount_cents => 3000)`,
        [rows[0]?.email ?? "", t.raw, job],
      ),
    );
    expect(state).toBe("22023");
  });

  it("a second accepted invitation never overwrites pay already recorded", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const address = email("two");
    const job = await fx.job("Second Invite Job");
    const first = await inviteWithPay(owner, address, "crew", "hourly", 3000);
    const t = token();
    const { rows } = await owner.query<{ id: string }>(
      `select public.invite_staff_with_pay(p_email => $1, p_display_name => 'New Person', p_role => 'crew', p_token => $2,
         p_expires_at => now() + interval '7 days', p_job => $3, p_pay_type => 'hourly', p_amount_cents => 3500) as id`,
      [address, t.raw, job],
    );
    expect(rows[0]?.id).toBeDefined();
    const invitee = await freshLogin(address);
    const client = await database().connectAs(invitee);
    await client.query("select public.redeem_invitation($1)", [first.hash]);
    await client.query("select public.redeem_invitation($1)", [t.hash]);
    expect(await entries(invitee)).toEqual([{ starts_on: await today(), pay_type: "hourly", amount_cents: 3000 }]);
  });

  it("the person just added is not told about themselves", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const address = email("self");
    const user = await freshLogin(address);
    await addStaff(owner, user, address, "office");
    const { rows } = await database().admin.query("select 1 from public.notifications where recipient_id = $1", [user]);
    expect(rows).toEqual([]);
    const { rows: queued } = await database().admin.query("select 1 from public.outbound_operations where recipient = $1", [address]);
    expect(queued).toEqual([]);
  });

  it("pay on invitations that expired is swept, and only by the service role", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const stale = await inviteWithPay(owner, email("stale"), "crew", "hourly", 3000);
    const live = await inviteWithPay(owner, email("live"), "crew", "hourly", 3000);
    await database().admin.query("update public.invitations set expires_at = now() - interval '1 minute' where id = $1", [stale.id]);
    expect(await sqlState(owner.query("select public.sweep_expired_invitation_pay()"))).toBe("42501");
    const { rows } = await database().admin.query<{ n: number }>("select public.sweep_expired_invitation_pay() as n");
    expect(rows[0]?.n).toBeGreaterThanOrEqual(1);
    expect(await invitationPay(stale.id)).toBe(0);
    expect(await invitationPay(live.id)).toBe(1);
  });
});

describe("add staff (0037)", () => {
  it("makes an active staff member with pay, and tells the other owners and office", async () => {
    const ownerId = await fx.person("owner");
    const owner = await fx.as(ownerId);
    const otherOffice = await fx.person("office");
    const address = email("maria");
    const user = await freshLogin(address);
    await addStaff(owner, user, `  ${address.toUpperCase()} `, "office", "weekly", 115000);
    const { rows: profile } = await database().admin.query<{ role: string; status: string; display_name: string; created_by: string }>(
      "select role, status, display_name, created_by from public.profiles where id = $1",
      [user],
    );
    expect(profile[0]).toEqual({ role: "office", status: "active", display_name: "Maria Lopez", created_by: ownerId });
    const { rows: contact } = await database().admin.query<{ email: string }>("select email from public.profile_contacts where profile_id = $1", [user]);
    expect(contact[0]?.email).toBe(address);
    expect(await entries(user)).toEqual([{ starts_on: await today(), pay_type: "weekly", amount_cents: 115000 }]);
    const notes = await database().admin.query<{ recipient_id: string }>("select recipient_id from public.notifications where kind = 'staff_added' and entity_id = $1", [user]);
    const recipients = notes.rows.map((r) => r.recipient_id);
    expect(recipients).toContain(otherOffice);
    expect(recipients).not.toContain(ownerId);
  });

  it("puts crew on the chosen job, and adds no pay when none is given", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const job = await fx.job("Add Staff Kitchen");
    const address = email("crew");
    const user = await freshLogin(address);
    await addStaff(owner, user, address, "crew", null, null, job);
    const { rows } = await database().admin.query("select 1 from public.job_members where job_id = $1 and user_id = $2 and removed_at is null", [job, user]);
    expect(rows).toHaveLength(1);
    expect(await entries(user)).toEqual([]);
  });

  it("refuses everyone but the owner, other roles, old or used logins, a different email and an open invitation", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const office = await fx.as(await fx.person("office"));
    const a = email("a");
    expect(await sqlState(addStaff(office, await freshLogin(a), a, "crew"))).toBe("42501");
    const b = email("b");
    expect(await sqlState(addStaff(owner, await freshLogin(b), b, "homeowner"))).toBe("22023");
    const c = email("c");
    expect(await sqlState(addStaff(owner, await freshLogin(c, "20 minutes"), c, "crew"))).toBe("22023");
    const used = await fx.person("crew");
    const { rows } = await database().admin.query<{ email: string }>("select email from auth.users where id = $1", [used]);
    expect(await sqlState(addStaff(owner, used, rows[0]?.email ?? "", "crew"))).toBe("22023");
    const d = email("d");
    expect(await sqlState(addStaff(owner, await freshLogin(d), email("other"), "crew"))).toBe("22023");
    const e = email("e");
    await inviteWithPay(owner, e, "crew", null, null);
    expect(await sqlState(addStaff(owner, await freshLogin(e), e, "crew"))).toBe("22023");
    const f = email("f");
    expect(await sqlState(addStaff(owner, await freshLogin(f), f, "crew", "hourly", 0))).toBe("22023");
    const { rows: left } = await database().admin.query("select 1 from public.profiles p join auth.users u on u.id = p.id where u.email = any($1)", [[a, b, c, d, e, f]]);
    expect(left).toEqual([]);
  });

  it("lists staff who have never signed in, for owner and office only", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const office = await fx.as(await fx.person("office"));
    const signedIn = await fx.person("crew");
    await database().admin.query("update auth.users set last_sign_in_at = now() where id = $1", [signedIn]);
    const never = await fx.person("crew");
    const homeowner = await fx.person("homeowner");
    for (const client of [owner, office]) {
      const { rows } = await client.query<{ id: string }>("select public.staff_never_signed_in() as id");
      const ids = rows.map((r) => r.id);
      expect(ids).toContain(never);
      expect(ids).not.toContain(signedIn);
      expect(ids).not.toContain(homeowner);
    }
    const crew = await fx.as(await fx.person("crew"));
    expect(await sqlState(crew.query("select public.staff_never_signed_in()"))).toBe("42501");
  });
});

describe("staff pay audit (0037)", () => {
  it("records pay changes and invite pay in the audit log", async () => {
    const owner = await fx.as(await fx.person("owner"));
    const crew = await fx.person("crew");
    await setPay(owner, crew, "hourly", 3900);
    const { rows } = await database().admin.query<{ n: number }>(
      "select count(*)::int as n from public.audit_log where table_name = 'staff_pay' and (after ->> 'profile_id') = $1",
      [crew],
    );
    expect(rows[0]?.n).toBeGreaterThan(0);
    const invite = await inviteWithPay(owner, email("audit"), "crew", "hourly", 3700);
    const { rows: inv } = await database().admin.query<{ n: number }>(
      "select count(*)::int as n from public.audit_log where table_name = 'invitation_pay' and (after ->> 'invitation_id') = $1",
      [invite.id],
    );
    expect(inv[0]?.n).toBe(1);
  });
});
