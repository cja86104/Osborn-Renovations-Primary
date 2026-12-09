import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { deliverDue, type OutboundEmail } from "~/lib/outbound/queue.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createAuthOnlyUser,
  createIdentity,
  createJob,
  disposeIdentities,
  signInAs,
  trackJob,
  type TestIdentity,
} from "./support/identities";

let office: TestIdentity;
let crew: TestIdentity;
let otherCrew: TestIdentity;
let job: string;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  office = await createIdentity({ role: "office" });
  crew = await createIdentity({ role: "crew" });
  otherCrew = await createIdentity({ role: "crew" });
  job = await createJob("Notifications Test Job");
  await addMemberAsFixture(job, crew.id);
});

afterAll(async () => {
  await disposeIdentities();
});

describe("notifications", () => {
  it("being added to a job notifies the person added", async () => {
    const client = await signInAs(crew);
    const { data } = await client.from("notifications").select("kind, entity_id").eq("kind", "job_assigned");
    expect((data ?? []).some((n) => n.entity_id === job)).toBe(true);
  });

  it("a user reads only their own notifications", async () => {
    const client = await signInAs(otherCrew);
    const { data, error } = await client.from("notifications").select("recipient_id");
    expect(error).toBeNull();
    expect((data ?? []).every((n) => n.recipient_id === otherCrew.id)).toBe(true);
    const crewsOwn = await (await signInAs(crew)).from("notifications").select("id");
    expect(crewsOwn.error).toBeNull();
    expect((crewsOwn.data ?? []).length).toBeGreaterThan(0);
  });

  it("a user can mark their own notification read", async () => {
    const client = await signInAs(crew);
    const { data: list } = await client.from("notifications").select("id").is("read_at", null).limit(1);
    const id = list?.[0]?.id ?? "";
    const { error } = await client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    expect(error).toBeNull();
    const { data } = await client.from("notifications").select("read_at").eq("id", id).single();
    expect(data?.read_at).not.toBeNull();
  });

  it("nobody can create notifications directly", async () => {
    const client = await signInAs(office);
    const { error } = await client
      .from("notifications")
      .insert({ recipient_id: crew.id, kind: "fake_alert", title: "Fake" });
    expect(error?.code).toBe("42501");
  });

  it("redeeming an invitation notifies whoever sent it", async () => {
    const invitee = await createAuthOnlyUser();
    const { tokenHash } = createInvitationToken();
    const officeClient = await signInAs(office);
    const created = await officeClient.rpc("create_invitation", {
      p_email: invitee.email,
      p_display_name: "New Crew",
      p_role: "crew",
      p_token_hash: tokenHash,
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      p_job: job,
    });
    expect(created.error).toBeNull();
    const inviteeClient = await signInAs(invitee);
    expect((await inviteeClient.rpc("redeem_invitation", { p_token_hash: tokenHash })).error).toBeNull();
    const { data } = await officeClient.from("notifications").select("entity_id").eq("kind", "invitation_accepted");
    expect((data ?? []).some((n) => n.entity_id === created.data)).toBe(true);
  });
});

describe("notification email", () => {
  const ORIGIN = "https://www.example.test";

  /** A crew member whose own preference for job notifications is set before they are added to a job. */
  async function addedWith(prefs: { in_app: boolean; email: boolean }) {
    const person = await createIdentity({ role: "crew" });
    const pref = await adminClient().from("notification_prefs").insert({ user_id: person.id, kind: "job_assigned", ...prefs });
    if (pref.error !== null) throw new Error(pref.error.message);
    const newJob = await createJob("Notification Email Job");
    await addMemberAsFixture(newJob, person.id);
    const queued = await adminClient().from("outbound_operations").select("operation_key, template, recipient, payload").eq("recipient", person.email);
    if (queued.error !== null) throw new Error(queued.error.message);
    const inApp = await adminClient().from("notifications").select("id").eq("recipient_id", person.id).eq("entity_id", newJob);
    if (inApp.error !== null) throw new Error(inApp.error.message);
    return { person, queued: queued.data, inApp: inApp.data };
  }

  it("is queued with the in-app item when the person's email is on, and links to this site", async () => {
    const { person, queued, inApp } = await addedWith({ in_app: true, email: true });
    expect(inApp).toHaveLength(1);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ template: "notification", operation_key: `notification:${inApp[0]?.id ?? ""}` });
    expect(queued[0]?.payload).not.toHaveProperty("url");
    const sent: OutboundEmail[] = [];
    await deliverDue(
      adminClient(),
      { limit: 1, leaseSeconds: 60, keyPrefix: queued[0]?.operation_key ?? "", publicOrigin: ORIGIN },
      { send: (message) => { sent.push(message); return Promise.resolve({ providerId: "test" }); } },
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe(person.email);
    expect(sent[0]?.subject).toContain("Notification Email Job");
    // "Added to a job" links to the member's own area (0016); this person is crew.
    expect(sent[0]?.text).toContain(`${ORIGIN}/field`);
  });

  it("is not sent when the person turned email off", async () => {
    const { queued, inApp } = await addedWith({ in_app: true, email: false });
    expect(inApp).toHaveLength(1);
    expect(queued).toEqual([]);
  });

  it("is still sent when only the in-app item is turned off", async () => {
    const { queued, inApp } = await addedWith({ in_app: false, email: true });
    expect(inApp).toEqual([]);
    expect(queued).toHaveLength(1);
  });
});

describe("org staff notifications (0018)", () => {
  it("a job created by office notifies other org staff, and the email follows each person's choice", async () => {
    const emailOn = await createIdentity({ role: "owner" });
    const emailOff = await createIdentity({ role: "owner" });
    for (const [person, email] of [[emailOn, true], [emailOff, false]] as const) {
      const pref = await adminClient().from("notification_prefs").insert({ user_id: person.id, kind: "job_created", in_app: true, email });
      if (pref.error !== null) throw new Error(pref.error.message);
    }
    const created = await (await signInAs(office)).from("jobs").insert({ name: "Org Staff Notice Job" }).select("id").single();
    if (created.error !== null) throw new Error(created.error.message);
    trackJob(created.data.id);
    const inApp = await adminClient()
      .from("notifications")
      .select("recipient_id, title, link_path")
      .eq("kind", "job_created")
      .eq("entity_id", created.data.id);
    if (inApp.error !== null) throw new Error(inApp.error.message);
    const recipients = inApp.data.map((n) => n.recipient_id);
    expect(recipients).toEqual(expect.arrayContaining([emailOn.id, emailOff.id]));
    expect(recipients).not.toContain(office.id);
    expect(inApp.data.find((n) => n.recipient_id === emailOn.id)).toMatchObject({
      title: "New job: Org Staff Notice Job",
      link_path: `/office/jobs/${created.data.id}`,
    });
    const queued = await adminClient().from("outbound_operations").select("recipient").in("recipient", [emailOn.email, emailOff.email]);
    if (queued.error !== null) throw new Error(queued.error.message);
    expect(queued.data.map((q) => q.recipient)).toEqual([emailOn.email]);
  });
});
