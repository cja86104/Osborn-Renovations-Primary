// Steps for message tests (0056): people on a job, messages through the real functions, and files written straight to
// the tables, as the server would leave them once checked.
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { fixtures } from "./fixtures";
import type { IsolatedDatabase } from "./postgres";

export type Target = { conversation: string } | { kind: string; job?: string; company?: string; person?: string };
export type SendAnswer = { ok: boolean; reason?: string; conversation: string; seq: number };
export type Kind = "team" | "company" | "homeowner" | "direct" | "private";
export type JobPeople = {
  job: string;
  company: string;
  owner: string;
  office: string;
  crew_lead: string;
  crew: string;
  sub: string;
  homeowner: string;
};

/** One line of an inbox, as 0057 answers it. */
export type Row = {
  id: string | null;
  kind: Kind;
  job: { id: string; name: string } | null;
  company: { id: string; name: string } | null;
  person: { id: string; name: string } | null;
  name: string | null;
  people: { id: string; name: string; role: string }[];
  last: { seq: number; author: string; mine: boolean; from_office: boolean; body: string | null; photos: number; pdfs: number; at: string; unsent: boolean } | null;
  needs_answer: boolean;
  waiting_since: string | null;
  for_owners: { id: string; name: string }[];
  unread: number;
  closed: boolean;
};
export type PageMessage = {
  id: string;
  seq: number;
  author: string;
  role: string | null;
  mine: boolean;
  from_office: boolean;
  for_owner: string | null;
  body: string | null;
  files: { id: string; name: string; mime: string; small: string | null; large: string | null }[];
  sent_at: string;
  edited: boolean;
  unsent: boolean;
  seconds_left: number;
};
export type Page = Pick<Row, "id" | "kind" | "job" | "company" | "person" | "name" | "people" | "closed"> & {
  version: number;
  can_write: boolean;
  owners: { id: string; name: string }[];
  homeowner_emails_off: boolean;
  older: boolean;
  messages: PageMessage[];
};

export function messageSteps(database: () => IsolatedDatabase, fx: ReturnType<typeof fixtures>) {
  const sessions = new Map<string, Promise<Client>>();
  /** One connection per person, kept for the whole file. */
  function as(userId: string): Promise<Client> {
    const session = sessions.get(userId) ?? fx.as(userId);
    sessions.set(userId, session);
    return session;
  }

  async function companyOf(userId: string): Promise<string> {
    const { rows } = await database().admin.query<{ id: string }>("select sub_company_id as id from public.profiles where id = $1", [userId]);
    if (rows[0] === undefined) throw new Error("no company");
    return rows[0].id;
  }

  /** A job with one person of each role on it, and the owner and office every job has. */
  async function jobPeople(name = "Kitchen remodel"): Promise<JobPeople> {
    const job = await fx.job(name);
    const made = { crew_lead: await fx.person("crew_lead"), crew: await fx.person("crew"), sub: await fx.person("sub"), homeowner: await fx.person("homeowner") };
    for (const id of Object.values(made)) await fx.member(job, id);
    return { job, ...made, company: await companyOf(made.sub), owner: await fx.person("owner"), office: await fx.person("office") };
  }

  async function trySend(from: string, to: Target, opts: { id?: string; body?: string | null; files?: string[]; forOwner?: string | null } = {}): Promise<SendAnswer> {
    const { rows } = await (await as(from)).query<{ r: SendAnswer }>("select public.send_message($1, $2, $3, $4, $5) as r", [
      opts.id ?? randomUUID(),
      JSON.stringify(to),
      opts.body === undefined ? "Hello" : opts.body,
      opts.files ?? [],
      opts.forOwner ?? null,
    ]);
    if (rows[0] === undefined) throw new Error("no answer");
    return rows[0].r;
  }

  async function send(from: string, to: Target, opts: Parameters<typeof trySend>[2] = {}): Promise<SendAnswer & { id: string }> {
    const id = opts.id ?? randomUUID();
    const answer = await trySend(from, to, { ...opts, id });
    if (!answer.ok) throw new Error(`not sent: ${String(answer.reason)}`);
    return { ...answer, id };
  }

  async function canRead(userId: string, conversation: string): Promise<boolean | null> {
    const { rows } = await (await as(userId)).query<{ ok: boolean | null }>("select public.can_read_conversation($1) as ok", [conversation]);
    return rows[0]?.ok ?? null;
  }

  async function canOpen(userId: string, file: string): Promise<boolean> {
    const { rows } = await (await as(userId)).query<{ ok: boolean }>("select public.can_read_file($1) as ok", [file]);
    return rows[0]?.ok === true;
  }

  /** What a function that answers one json value says to this person. */
  async function ask<T>(who: string, sql: string, values: unknown[] = []): Promise<T> {
    const { rows } = await (await as(who)).query<{ r: T }>(`select public.${sql} as r`, values);
    if (rows[0] === undefined) throw new Error("no answer");
    return rows[0].r;
  }
  const inboxPage = (who: string, find: string | null = null, before: string | null = null) => ask<{ rows: Row[]; older: boolean }>(who, "inbox_list($1, $2)", [find, before]);
  const inbox = async (who: string) => (await inboxPage(who)).rows;
  const mine = (who: string) => ask<Row[]>(who, "my_conversations()");
  const page = (who: string, conversation: string, before: number | null = null) => ask<Page>(who, "conversation_page($1, null, $2)", [conversation, before]);
  const markRead = (who: string, conversation: string, seq: number) => ask(who, "mark_conversation_read($1, $2)", [conversation, seq]);
  const unread = async (who: string) => {
    const { rows } = await (await as(who)).query<{ message_unread: boolean }>("select message_unread from public.my_unread_flags()");
    return rows[0]?.message_unread;
  };

  /** A private channel written straight to the tables. */
  async function channel(maker: string, people: string[], name = "Leadership"): Promise<string> {
    const { rows } = await database().admin.query<{ id: string }>("insert into public.conversations (kind, name, created_by) values ('private', $1, $2) returning id", [name, maker]);
    const id = rows[0]?.id;
    if (id === undefined) throw new Error("no channel");
    for (const person of [maker, ...people]) {
      await database().admin.query("insert into public.conversation_members (conversation_id, user_id, added_by) values ($1, $2, $3)", [id, person, maker]);
    }
    return id;
  }

  /** An upload started by `from` through the real function. */
  async function startUpload(from: string, name = "photo.jpg", mime = "image/jpeg"): Promise<string> {
    const id = randomUUID();
    await (await as(from)).query("select public.start_message_upload($1, $2, 1000, $3, $4)", [id, mime, "a".repeat(64), name]);
    return id;
  }

  /** What the server does once it has checked the bytes: a photo's smaller copies, and everything ready. */
  async function finishUpload(file: string): Promise<{ copy: string | null }> {
    const db = database().admin;
    const { rows } = await db.query<{ mime_type: string; uploaded_by: string }>("select mime_type, uploaded_by from public.files where id = $1", [file]);
    const row = rows[0];
    if (row === undefined) throw new Error("no upload");
    let copy: string | null = null;
    if (row.mime_type !== "application/pdf") {
      copy = randomUUID();
      await db.query(
        `insert into public.files (id, bucket, path, derivative_of, variant, audience, status, mime_type, byte_size, sha256, uploaded_by)
         values ($1, 'private-files', $2, $3, 'w1600', 'message', 'ready', 'image/webp', 10, repeat('b', 64), $4)`,
        [copy, `${copy}/w1600`, file, row.uploaded_by],
      );
    }
    await db.query("update public.files set status = 'ready' where id = $1", [file]);
    return { copy };
  }

  async function upload(from: string, name = "photo.jpg", mime = "image/jpeg"): Promise<{ id: string; copy: string | null }> {
    const id = await startUpload(from, name, mime);
    return { id, ...(await finishUpload(id)) };
  }

  async function words(message: string): Promise<{ body: string | null; edited: boolean; unsent: boolean }> {
    const { rows } = await database().admin.query<{ body: string | null; edited: boolean; unsent: boolean }>(
      "select body, edited_at is not null as edited, unsent_at is not null as unsent from public.messages where id = $1",
      [message],
    );
    if (rows[0] === undefined) throw new Error("no message");
    return rows[0];
  }

  /** Moves a message's sending back in time; only a superuser with triggers off can. */
  async function sentSecondsAgo(message: string, seconds: number): Promise<void> {
    const db = database().admin;
    await db.query("set session_replication_role = replica");
    try {
      await db.query("update public.messages set sent_at = clock_timestamp() - make_interval(secs => $2) where id = $1", [message, seconds]);
    } finally {
      await db.query("set session_replication_role = origin");
    }
  }

  async function needsAnswer(conversation: string): Promise<boolean> {
    const { rows } = await database().admin.query<{ r: boolean }>("select public.conversation_needs_answer($1) as r", [conversation]);
    return rows[0]?.r === true;
  }

  async function leaveJob(job: string, userId: string): Promise<void> {
    await database().admin.query("update public.job_members set removed_at = now() where job_id = $1 and user_id = $2 and removed_at is null", [job, userId]);
  }

  return { as, ask, inbox, inboxPage, mine, page, markRead, unread, companyOf, jobPeople, trySend, send, canRead, canOpen, channel, startUpload, finishUpload, upload, words, sentSecondsAgo, needsAnswer, leaveJob };
}
