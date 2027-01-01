// Files in messages (0055, 0056) on a throwaway Postgres: theirs alone until sent, then their conversation's alone.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtures, sqlState } from "./support/fixtures";
import { messageSteps } from "./support/messages";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}
const fx = fixtures(database);
const m = messageSteps(database, fx);

beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

describe("before it is sent", () => {
  it("a file is its uploader's alone", async () => {
    const k = await m.jobPeople();
    const { id, copy } = await m.upload(k.crew);
    if (copy === null) throw new Error("no copy");
    for (const file of [id, copy]) {
      expect(await m.canOpen(k.crew, file)).toBe(true);
      for (const other of [k.owner, k.office, k.crew_lead, k.sub, k.homeowner]) {
        expect(await m.canOpen(other, file)).toBe(false);
        expect((await (await m.as(other)).query("select id from public.files where id = $1", [file])).rows).toEqual([]);
      }
    }
  });

  it("one that isn't checked yet can't be sent or opened", async () => {
    const k = await m.jobPeople();
    const pending = await m.startUpload(k.crew);
    expect(await m.canOpen(k.crew, pending)).toBe(false);
    expect(await m.trySend(k.crew, { kind: "team", job: k.job }, { files: [pending] })).toEqual({ ok: false, reason: "files" });
  });

  it("someone else's upload can't be attached, nor one used twice, nor any other kind of file", async () => {
    const k = await m.jobPeople();
    const to = { kind: "team", job: k.job };
    const mine = await m.upload(k.crew);
    const office = await fx.file("office");
    expect(await m.trySend(k.crew_lead, to, { files: [mine.id] })).toEqual({ ok: false, reason: "files" });
    expect(await m.trySend(k.crew, to, { files: [mine.copy ?? ""] })).toEqual({ ok: false, reason: "files" });
    expect(await m.trySend(k.office, to, { files: [office.id] })).toEqual({ ok: false, reason: "files" });
    expect(await m.trySend(k.crew, to, { files: [mine.id, mine.id] })).toEqual({ ok: false, reason: "files" });
    await m.send(k.crew, to, { files: [mine.id] });
    expect(await m.trySend(k.crew, to, { files: [mine.id] })).toEqual({ ok: false, reason: "files" });
    const { rows } = await database().admin.query("select 1 from public.messages where author_id = $1", [k.crew]);
    expect(rows.length).toBe(1);
  });

  it("ten files fit in a message, in order, and eleven don't", async () => {
    const k = await m.jobPeople();
    const files: string[] = [];
    for (let n = 0; n < 11; n += 1) files.push((await m.upload(k.crew, `Page ${String(n)}.pdf`, "application/pdf")).id);
    expect(await sqlState(m.trySend(k.crew, { kind: "team", job: k.job }, { files }))).toBe("22023");
    const { id } = await m.send(k.crew, { kind: "team", job: k.job }, { files: files.slice(0, 10) });
    const { rows } = await database().admin.query<{ file_id: string }>("select file_id from public.message_files where message_id = $1 order by place", [id]);
    expect(rows.map((r) => r.file_id)).toEqual(files.slice(0, 10));
  });

  it("nobody can mark one ready or make one directly", async () => {
    const k = await m.jobPeople();
    for (const who of [k.crew, k.office, k.owner]) {
      const pending = await m.startUpload(who);
      const client = await m.as(who);
      const marked = await client.query("update public.files set status = 'ready' where id = $1 returning id", [pending]);
      expect(marked.rows).toEqual([]);
      const id = randomUUID();
      const made = client.query(
        "insert into public.files (id, bucket, path, audience, mime_type, byte_size, sha256) values ($1, 'private-files', $2, 'message', 'image/jpeg', 10, repeat('a', 64))",
        [id, `${id}/original`],
      );
      expect(await sqlState(made)).toBe("42501");
    }
  });

  it("only photos and PDFs up to 25 MB, by anyone signed in, and 60 waiting at most", async () => {
    const k = await m.jobPeople();
    for (const who of [k.owner, k.office, k.crew_lead, k.crew, k.sub, k.homeowner]) await m.startUpload(who);
    const client = await m.as(k.sub);
    const start = (mime: string, bytes: number, name = "x") => sqlState(client.query("select public.start_message_upload($1, $2, $3, repeat('a', 64), $4)", [randomUUID(), mime, bytes, name]));
    expect(await start("video/quicktime", 10)).toBe("23514");
    expect(await start("image/jpeg", 26214401)).toBe("23514");
    expect(await start("image/jpeg", 10, " ")).toBe("22023");
    for (let n = 1; n < 60; n += 1) await m.startUpload(k.sub);
    expect(await start("image/jpeg", 10)).toBe("54000");
    await database().admin.query("update public.profiles set status = 'disabled' where id = $1", [k.crew]);
    expect(await sqlState(m.startUpload(k.crew))).toBe("42501");
  });
});

describe("once sent", () => {
  it("it is its conversation's readers' alone: office can't open a private channel's file", async () => {
    const k = await m.jobPeople();
    const secondOwner = await fx.person("owner");
    const conversation = await m.channel(k.owner, [k.crew]);
    const { id, copy } = await m.upload(k.crew);
    await m.send(k.crew, { conversation }, { files: [id] });
    for (const file of [id, copy ?? ""]) {
      for (const inside of [k.owner, k.crew]) expect(await m.canOpen(inside, file)).toBe(true);
      for (const outside of [secondOwner, k.office, k.crew_lead, k.homeowner]) {
        expect(await m.canOpen(outside, file)).toBe(false);
        expect((await (await m.as(outside)).query("select id from public.files where id = $1", [file])).rows).toEqual([]);
        const object = await (await m.as(outside)).query<{ ok: boolean }>("select public.can_read_object('private-files', path) as ok from (values ($1)) as v (path)", [`${file}/original`]);
        expect(object.rows[0]?.ok).toBe(false);
      }
    }
  });

  it("a grant on it opens nothing", async () => {
    const k = await m.jobPeople();
    const conversation = await m.channel(k.owner, [k.crew]);
    const { id } = await m.upload(k.crew);
    await m.send(k.crew, { conversation }, { files: [id] });
    await database().admin.query("insert into public.file_grants (file_id, user_id) values ($1, $2)", [id, k.homeowner]);
    expect(await m.canOpen(k.homeowner, id)).toBe(false);
  });

  it("a homeowner never gets an original photo, and does get its copy and a PDF", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.office);
    const pdf = await m.upload(k.office, "Plan.pdf", "application/pdf");
    await m.send(k.office, { kind: "homeowner", job: k.job }, { files: [photo.id, pdf.id] });
    expect(await m.canOpen(k.homeowner, photo.id)).toBe(false);
    expect(await m.canOpen(k.homeowner, photo.copy ?? "")).toBe(true);
    expect(await m.canOpen(k.homeowner, pdf.id)).toBe(true);
  });

  it("unsent files can't be opened by anyone, or sent again", async () => {
    const k = await m.jobPeople();
    const photo = await m.upload(k.crew);
    const { id } = await m.send(k.crew, { kind: "team", job: k.job }, { files: [photo.id] });
    await (await m.as(k.crew)).query("select public.unsend_message($1)", [id]);
    for (const who of [k.crew, k.crew_lead, k.office, k.owner]) {
      expect(await m.canOpen(who, photo.id)).toBe(false);
      expect(await m.canOpen(who, photo.copy ?? "")).toBe(false);
    }
    expect(await m.trySend(k.crew, { kind: "team", job: k.job }, { files: [photo.id] })).toEqual({ ok: false, reason: "files" });
  });

  it("a message file never belongs to a job, a lead or a name the audit log would keep", async () => {
    const k = await m.jobPeople();
    const id = await m.startUpload(k.crew);
    for (const change of ["job_id = '" + k.job + "'", "original_name = 'secret.jpg'"]) {
      expect(await sqlState(database().admin.query(`update public.files set ${change} where id = $1`, [id])), change).toBe("23514");
    }
  });
});

describe("every other audience", () => {
  it("reads as before", async () => {
    const k = await m.jobPeople();
    const reads = async (audience: string) => {
      const { id } = await fx.file(audience, { jobId: k.job });
      const who: string[] = [];
      for (const role of ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] as const) if (await m.canOpen(k[role], id)) who.push(role);
      return who;
    };
    expect(await reads("office")).toEqual(["owner", "office"]);
    expect(await reads("staff")).toEqual(["owner", "office", "crew_lead", "crew"]);
    expect(await reads("job_team")).toEqual(["owner", "office", "crew_lead", "crew", "sub"]);
    // The fixture is an original photo, which a homeowner never gets.
    expect(await reads("job_shared_homeowner")).toEqual(["owner", "office", "crew_lead", "crew", "sub"]);
    expect(await reads("named_users")).toEqual(["owner", "office"]);
  });

  it("an uploader still sees and finishes their own", async () => {
    const office = await fx.person("office");
    const client = await m.as(office);
    const id = randomUUID();
    await client.query("insert into public.files (id, bucket, path, audience, mime_type, byte_size, sha256) values ($1, 'private-files', $2, 'office', 'image/jpeg', 10, repeat('a', 64))", [id, `${id}/original`]);
    expect((await client.query("select id from public.files where id = $1", [id])).rows).toEqual([{ id }]);
    expect((await client.query("update public.files set status = 'ready' where id = $1 returning id", [id])).rows).toEqual([{ id }]);
  });
});
