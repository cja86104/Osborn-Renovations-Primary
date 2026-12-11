// 0022–0023 on a throwaway Postgres: the `office` file audience is for owner and office only (Phase 2 spec §5).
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
});
afterAll(async () => {
  await started?.stop();
});

async function canRead(userId: string, fileId: string): Promise<boolean> {
  const client = await fx.as(userId);
  const { rows } = await client.query<{ ok: boolean }>("select public.can_read_file($1) as ok", [fileId]);
  return rows[0]?.ok === true;
}

describe("office audience", () => {
  it("office and owner can read an office file", async () => {
    const { id } = await fx.file("office");
    expect(await canRead(await fx.person("office"), id)).toBe(true);
    expect(await canRead(await fx.person("owner"), id)).toBe(true);
  });

  it("crew and crew lead cannot read an office file, with or without a job they belong to", async () => {
    const jobId = await fx.job();
    const loose = await fx.file("office");
    const onJob = await fx.file("office", { jobId });
    for (const role of ["crew", "crew_lead"] as const) {
      const id = await fx.person(role);
      await fx.member(jobId, id);
      expect(await canRead(id, loose.id)).toBe(false);
      expect(await canRead(id, onJob.id)).toBe(false);
    }
  });

  it("sub and homeowner cannot read an office file on their job", async () => {
    const jobId = await fx.job();
    const { id } = await fx.file("office", { jobId });
    for (const role of ["sub", "homeowner"] as const) {
      const person = await fx.person(role);
      await fx.member(jobId, person);
      expect(await canRead(person, id)).toBe(false);
    }
  });

  it("crew cannot create an office file on their own job", async () => {
    const jobId = await fx.job();
    const crew = await fx.person("crew");
    await fx.member(jobId, crew);
    const client = await fx.as(crew);
    const id = crypto.randomUUID();
    const state = await sqlState(
      client.query(
        `insert into public.files (id, bucket, path, job_id, audience, mime_type, byte_size, sha256)
         values ($1, 'private-files', $2, $3, 'office', 'image/jpeg', 10, repeat('a', 64))`,
        [id, `${id}/x.jpg`, jobId],
      ),
    );
    expect(state).toBe("42501");
  });

  it("an office file cannot live in the public-site bucket", async () => {
    const id = crypto.randomUUID();
    const state = await sqlState(
      database().admin.query(
        `insert into public.files (id, bucket, path, variant, derivative_of, audience, mime_type, byte_size, sha256)
         values ($1, 'public-site', $2, 'original', null, 'office', 'image/jpeg', 10, repeat('a', 64))`,
        [id, `${id}/x.jpg`],
      ),
    );
    expect(state).toBe("23514");
  });
});
