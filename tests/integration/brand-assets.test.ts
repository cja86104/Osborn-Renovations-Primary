// Role screens redesign (0016): brand art in company settings, its public paths, and area-aware notifications.
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uploadFile } from "~/lib/files/upload.server";
import { adminClient, anonClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { getTestEnv } from "./support/env";
import { removeFilesUploadedBy } from "./support/files";
import {
  addMemberAsFixture,
  createIdentity,
  createJob,
  createSubCompany,
  disposeIdentities,
  signInAs,
  type TestIdentity,
} from "./support/identities";

let owner: TestIdentity;
let office: TestIdentity;
type Saved = { logo_dark_file_id: string | null; icon_file_id: string | null; sign_in_image_file_id: string | null };
let saved: Saved | null = null;

beforeAll(async () => {
  getTestEnv();
  await ensureCompanySettings();
  owner = await createIdentity({ role: "owner" });
  office = await createIdentity({ role: "office" });
  const { data } = await adminClient()
    .from("company_settings")
    .select("logo_dark_file_id, icon_file_id, sign_in_image_file_id")
    .single();
  saved = data;
});

afterAll(async () => {
  const failures: string[] = [];
  try {
    if (saved !== null) await adminClient().from("company_settings").update(saved).eq("id", true);
  } catch (error) {
    failures.push(`restore settings: ${String(error)}`);
  }
  try {
    await removeFilesUploadedBy([owner.id, office.id]);
  } catch (error) {
    failures.push(`remove files: ${String(error)}`);
  }
  await disposeIdentities();
  if (failures.length > 0) throw new Error(failures.join("; "));
});

const png = () =>
  sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 200, g: 168, b: 120, alpha: 1 } } }).png().toBuffer();

describe("brand art (0016)", () => {
  it("anyone, signed in or not, can read the public brand paths", async () => {
    const { data, error } = await anonClient()
      .from("company_public")
      .select("logo_path, logo_dark_path, icon_path, sign_in_image_path");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("office cannot change the brand art; the owner can", async () => {
    const officeClient = await signInAs(office);
    const refused = await officeClient
      .from("company_settings")
      .update({ icon_file_id: null })
      .eq("id", true)
      .select("id");
    expect(refused.data ?? []).toHaveLength(0);
    const ownerClient = await signInAs(owner);
    const allowed = await ownerClient.from("company_settings").update({ icon_file_id: null }).eq("id", true).select("id");
    expect(allowed.error).toBeNull();
    expect(allowed.data).toHaveLength(1);
  });

  it("a published copy shows its path; a private file never does", async () => {
    const ctx = await ctxFor(owner);
    const published = await uploadFile(ctx, { bytes: await png(), originalName: "logo-dark.png", jobId: null, audience: "staff", publishToSite: true });
    const copy = published.derivatives.find((d) => d.variant === "w1600") ?? published.derivatives[0];
    if (copy === undefined) throw new Error("no published copy");
    const ownerClient = await signInAs(owner);
    await ownerClient.from("company_settings").update({ logo_dark_file_id: copy.id }).eq("id", true);
    const shown = await anonClient().from("company_public").select("logo_dark_path").single();
    expect(shown.data?.logo_dark_path).toMatch(new RegExp(`^${copy.id}/`));

    const original = published.fileId; // the original stays a private staff file
    await ownerClient.from("company_settings").update({ logo_dark_file_id: original }).eq("id", true);
    const hidden = await anonClient().from("company_public").select("logo_dark_path").single();
    expect(hidden.data?.logo_dark_path).toBeNull();
  });
});

describe("area-aware job notifications (0016, 0020)", () => {
  it("each member's 'added to a job' notification opens that job in their own area", async () => {
    const job = await createJob("Brand Areas Job");
    const plumbing = await createSubCompany("Brand Areas Plumbing", "Plumbing");
    const homeowner = await createIdentity({ role: "homeowner" });
    const sub = await createIdentity({ role: "sub", subCompanyId: plumbing });
    const crew = await createIdentity({ role: "crew" });
    for (const person of [homeowner, sub, crew]) await addMemberAsFixture(job, person.id);
    const { data, error } = await adminClient()
      .from("notifications")
      .select("recipient_id, link_path")
      .eq("kind", "job_assigned")
      .eq("entity_id", job);
    expect(error).toBeNull();
    const pathFor = (id: string) => data?.find((n) => n.recipient_id === id)?.link_path;
    expect(pathFor(homeowner.id)).toBe(`/portal?job=${job}`);
    expect(pathFor(sub.id)).toBe(`/sub?job=${job}`);
    expect(pathFor(crew.id)).toBe(`/field?job=${job}`);
  });
});
