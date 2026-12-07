import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInvitationToken } from "~/lib/auth/tokens.server";
import { ensureCompanySettings } from "./support/company";
import { getTestEnv } from "./support/env";
import {
  addMemberAsFixture,
  createAuthOnlyUser,
  createIdentity,
  createJob,
  disposeIdentities,
  signInAs,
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
