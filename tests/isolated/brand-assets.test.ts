// 0016 on a throwaway Postgres: brand art paths in company_public and area-aware job notifications.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;

function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
});

afterAll(async () => {
  await started?.stop();
});

/** A private original, or (for public-site) its published w1600 copy, as the upload pipeline stores them. */
async function insertFile(bucket: "public-site" | "private-files", status: "ready" | "pending"): Promise<{ id: string; path: string }> {
  const db = database().admin;
  const original = randomUUID();
  await db.query(
    `insert into public.files (id, bucket, path, audience, status, mime_type, byte_size, sha256)
     values ($1, 'private-files', $2, 'staff', $3, 'image/png', 10, repeat('a', 64))`,
    [original, `${original}/logo.png`, status],
  );
  if (bucket === "private-files") return { id: original, path: `${original}/logo.png` };
  const id = randomUUID();
  const path = `${id}/logo-w1600.webp`;
  await db.query(
    `insert into public.files (id, bucket, path, derivative_of, variant, audience, status, mime_type, byte_size, sha256)
     values ($1, 'public-site', $2, $3, 'w1600', 'staff', $4, 'image/webp', 10, repeat('b', 64))`,
    [id, path, original, status],
  );
  return { id, path };
}

async function darkLogoPath(fileId: string | null): Promise<string | null> {
  const db = database().admin;
  await db.query("insert into public.company_settings (id, legal_name, timezone, brand_primary, brand_secondary) values (true, 'Test Renovations', 'America/New_York', '#0F2340', '#C8A878') on conflict (id) do nothing");
  await db.query("update public.company_settings set logo_dark_file_id = $1 where id", [fileId]);
  const { rows } = await db.query<{ logo_dark_path: string | null }>("select logo_dark_path from public.company_public");
  return rows[0]?.logo_dark_path ?? null;
}

describe("brand art paths (0016)", () => {
  it("shows the path of a ready public-site file", async () => {
    const file = await insertFile("public-site", "ready");
    expect(await darkLogoPath(file.id)).toBe(file.path);
  });
  it("never shows a private file", async () => {
    const file = await insertFile("private-files", "ready");
    expect(await darkLogoPath(file.id)).toBeNull();
  });
  it("never shows a file that is still uploading", async () => {
    const file = await insertFile("public-site", "pending");
    expect(await darkLogoPath(file.id)).toBeNull();
  });
});

describe("job notifications open that job in the member's own area (0016, 0020)", () => {
  it.each([
    ["homeowner", "/portal"],
    ["sub", "/sub"],
    ["crew", "/field"],
    ["crew_lead", "/field"],
  ] as const)("%s → %s", async (role, path) => {
    const db = database().admin;
    const user = randomUUID();
    await db.query("insert into auth.users (id, email) values ($1, $2)", [user, `${user}@example.test`]);
    let subCompany: string | null = null;
    if (role === "sub") {
      const { rows } = await db.query<{ id: string }>("insert into public.sub_companies (name) values ('Pipes') returning id");
      subCompany = rows[0]?.id ?? null;
    }
    await db.query("insert into public.profiles (id, role, display_name, sub_company_id) values ($1, $2, 'Member', $3)", [
      user,
      role,
      subCompany,
    ]);
    const { rows: jobs } = await db.query<{ id: string }>("insert into public.jobs (name) values ('Kitchen') returning id");
    await db.query("insert into public.job_members (job_id, user_id) values ($1, $2)", [jobs[0]?.id, user]);
    const { rows } = await db.query<{ link_path: string }>(
      "select link_path from public.notifications where recipient_id = $1 and kind = 'job_assigned'",
      [user],
    );
    // The job itself, not just the home: the home already shows it, so a bare home link went nowhere (9 Dec).
    expect(rows.map((r) => r.link_path)).toEqual([`${path}?job=${jobs[0]?.id ?? ""}`]);
  });
});

describe("adopted brand art cannot be discarded (0016)", () => {
  it.each(["logo_file_id", "logo_dark_file_id", "icon_file_id", "sign_in_image_file_id"] as const)(
    "a file in %s is protected, its upload still discardable before adoption",
    async (column) => {
      const db = database();
      const owner = randomUUID();
      await db.admin.query("insert into auth.users (id, email) values ($1, $2)", [owner, `${owner}@example.test`]);
      await db.admin.query("insert into public.profiles (id, role, display_name) values ($1, 'owner', 'Owner')", [owner]);
      const file = await insertFile("public-site", "ready");
      await db.admin.query("update public.files set uploaded_by = $1 where id = $2 or id = (select derivative_of from public.files where id = $2)", [
        owner,
        file.id,
      ]);
      const client = await db.connectAs(owner);
      const before = await client.query<{ ok: boolean }>("select public.can_discard_file($1) as ok", [file.id]);
      expect(before.rows[0]?.ok).toBe(true);
      await darkLogoPath(null);
      await db.admin.query(`update public.company_settings set ${column} = $1 where id`, [file.id]);
      const after = await client.query<{ ok: boolean }>("select public.can_discard_file($1) as ok", [file.id]);
      expect(after.rows[0]?.ok).toBe(false);
      await db.admin.query(`update public.company_settings set ${column} = null where id`);
      await client.end();
    },
  );
});

describe("reading the brand paths as the app does (0017)", () => {
  // The view checks its tables as its owner, but the functions it calls as the reader: anon (sign-in page) and
  // signed-in people must be able to run public_site_path through company_public.
  it.each(["anon", "authenticated"] as const)("as %s", async (role) => {
    const db = database();
    const file = await insertFile("public-site", "ready");
    await darkLogoPath(file.id);
    const client = await db.connectAs(randomUUID());
    if (role === "anon") await client.query("set role anon");
    const { rows } = await client.query<{ logo_dark_path: string | null }>("select logo_dark_path from public.company_public");
    expect(rows[0]?.logo_dark_path).toBe(file.path);
    await client.end();
  });
});
