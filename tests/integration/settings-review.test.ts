// Third-party review, section 3: company settings that must hold in Postgres, not only on the screen.
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveBrandAsset } from "~/lib/company.server";
import type { Json } from "~/lib/database.types";
import { adminClient, anonClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { getTestEnv } from "./support/env";
import { removeFilesUploadedBy } from "./support/files";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "./support/identities";

let owner: TestIdentity;
let office: TestIdentity;
let savedDefaults: Json;
let savedLogo: string | null;
const createdRates: string[] = [];

function must<T>(context: string, result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error !== null) throw new Error(`${context}: ${result.error.message}`);
  if (result.data === null || result.data === undefined) throw new Error(`${context}: no data returned`);
  return result.data;
}

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  const settings = must(
    "read settings",
    await adminClient().from("company_settings").select("notification_defaults, logo_file_id").single(),
  );
  savedDefaults = settings.notification_defaults;
  savedLogo = settings.logo_file_id;
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
});

afterAll(async () => {
  // Every step runs even if an earlier one fails, so one failure never strands users, files or settings.
  const admin = adminClient();
  const failures: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  await step("restore settings", async () => {
    must(
      "restore settings",
      await admin.from("company_settings").update({ notification_defaults: savedDefaults ?? {}, logo_file_id: savedLogo }).eq("id", true).select("id").single(),
    );
  });
  await step("remove rates", async () => {
    if (createdRates.length === 0) return;
    const removed = await admin.from("labor_rates").delete().in("id", createdRates);
    if (removed.error !== null) throw new Error(removed.error.message);
  });
  await step("remove files", () => removeFilesUploadedBy([owner.id, office.id]));
  await step("remove identities", () => disposeIdentities());
  if (failures.length > 0) throw new Error(`Cleanup failed:\n${failures.join("\n")}`);
});

/** Sets or clears the default under test and leaves every other one as it was: a missing default means on, for real people too. */
async function setDefaults(value: { job_assigned?: { inApp: boolean; email: boolean } }) {
  const was = savedDefaults !== null && typeof savedDefaults === "object" && !Array.isArray(savedDefaults) ? savedDefaults : {};
  const others = Object.fromEntries(Object.entries(was).filter(([kind]) => kind !== "job_assigned"));
  must("set defaults", await adminClient().from("company_settings").update({ notification_defaults: { ...others, ...value } }).eq("id", true).select("id").single());
}

async function jobNotifications(person: TestIdentity, job: string): Promise<number> {
  const rows = must(
    "read notifications",
    await adminClient().from("notifications").select("id").eq("recipient_id", person.id).eq("kind", "job_assigned").eq("entity_id", job),
  );
  return rows.length;
}

describe("company notification defaults", () => {
  it("a new crew member gets no in-app job notification when the company default is off", async () => {
    await setDefaults({ job_assigned: { inApp: false, email: true } });
    const crew = await createIdentity({ role: "crew" });
    const job = await createJob("Defaults Off Job");
    await addMemberAsFixture(job, crew.id);
    expect(await jobNotifications(crew, job)).toBe(0);
  });
  it("their account screen shows the company default until they choose", async () => {
    await setDefaults({ job_assigned: { inApp: false, email: true } });
    const crew = await createIdentity({ role: "crew" });
    const client = await signInAs(crew);
    const shown = must("my prefs", await client.rpc("my_notification_prefs", { p_kinds: ["job_assigned"] }));
    expect(shown).toEqual([{ kind: "job_assigned", in_app: false, email: true }]);
  });
  it("a personal choice overrides the company default, on screen and in delivery", async () => {
    await setDefaults({ job_assigned: { inApp: false, email: true } });
    const crew = await createIdentity({ role: "crew" });
    const client = await signInAs(crew);
    must(
      "save pref",
      await client.from("notification_prefs").insert({ user_id: crew.id, kind: "job_assigned", in_app: true, email: false }).select("kind").single(),
    );
    const shown = must("my prefs", await client.rpc("my_notification_prefs", { p_kinds: ["job_assigned"] }));
    expect(shown).toEqual([{ kind: "job_assigned", in_app: true, email: false }]);
    const job = await createJob("Personal Override Job");
    await addMemberAsFixture(job, crew.id);
    expect(await jobNotifications(crew, job)).toBe(1);
  });
  it("with no company default, people are notified", async () => {
    await setDefaults({});
    const crew = await createIdentity({ role: "crew" });
    const job = await createJob("No Default Job");
    await addMemberAsFixture(job, crew.id);
    expect(await jobNotifications(crew, job)).toBe(1);
  });
  it("signed-in users cannot ask about someone else's choices", async () => {
    const client = await signInAs(office);
    const direct = await client.rpc("notification_channel_enabled", { p_user: owner.id, p_kind: "job_assigned", p_channel: "in_app" });
    expect(direct.error).not.toBeNull();
  });
});

describe("labor rates that have started", () => {
  const day = String(1 + Math.floor(Math.random() * 27)).padStart(2, "0");
  async function addRate(effectiveFrom: string): Promise<string> {
    const row = must(
      "add rate",
      await adminClient().from("labor_rates").insert({ role: "crew", rate_cents_per_hour: 4321, effective_from: effectiveFrom }).select("id").single(),
    );
    createdRates.push(row.id);
    return row.id;
  }
  it("cannot be deleted by the owner, even directly", async () => {
    const id = await addRate(`1902-03-${day}`);
    const client = await signInAs(owner);
    const deleted = must("owner delete", await client.from("labor_rates").delete().eq("id", id).select("id"));
    expect(deleted).toHaveLength(0);
    const still = must("read", await adminClient().from("labor_rates").select("id").eq("id", id));
    expect(still).toHaveLength(1);
  });
  it("a rate that has not started can still be removed by the owner", async () => {
    const id = await addRate(`2198-04-${day}`);
    const client = await signInAs(owner);
    const deleted = must("owner delete", await client.from("labor_rates").delete().eq("id", id).select("id"));
    expect(deleted).toHaveLength(1);
    createdRates.splice(createdRates.indexOf(id), 1);
  });
});

describe("the company logo", () => {
  async function taggedJpeg(): Promise<Buffer> {
    const base = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#C8A878" } }).jpeg().toBuffer();
    const tagged = await sharp(base)
      .withExif({ IFD0: { Copyright: "Osborn test camera", Artist: "Job site phone" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeDefined();
    return tagged;
  }

  it("publishes a copy whose bytes carry no metadata, and keeps the original private", async () => {
    const logoId = await saveBrandAsset(await ctxFor(owner), "logo", await taggedJpeg(), "logo.jpg");
    const admin = adminClient();
    const published = must("published row", await admin.from("files").select("bucket, path, variant, derivative_of").eq("id", logoId).single());
    expect(published).toMatchObject({ bucket: "public-site", variant: "w1600" });
    const original = must("original row", await admin.from("files").select("bucket").eq("id", published.derivative_of ?? "").single());
    expect(original.bucket).toBe("private-files");
    const response = await fetch(anonClient().storage.from("public-site").getPublicUrl(published.path).data.publicUrl);
    expect(response.ok).toBe(true);
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
  });
  it("the adopted logo cannot be discarded through the discard rule", async () => {
    // Its own logo, so this check never depends on an earlier test having passed.
    const logoId = await saveBrandAsset(await ctxFor(owner), "logo", await taggedJpeg(), "logo.jpg");
    const client = await signInAs(owner);
    const deleted = must("owner delete", await client.from("files").delete().eq("id", logoId).select("id"));
    expect(deleted).toHaveLength(0);
    const still = must("read logo row", await adminClient().from("files").select("id").eq("id", logoId));
    expect(still).toHaveLength(1);
  });
  it("a replacement that cannot be saved leaves no files behind, public or private", async () => {
    // Office may publish a company image but may not change company settings, so the save step fails.
    await expect(saveBrandAsset(await ctxFor(office), "logo", await taggedJpeg(), "logo.jpg")).rejects.toThrow();
    const left = must("office files", await adminClient().from("files").select("id, bucket, path").eq("uploaded_by", office.id));
    expect(left).toEqual([]);
  });
});
