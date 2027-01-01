// Messages through the server's own functions (Phase 6A Task 4), against Osborn Testing. Run by Chris: `npm run db:test -- messages`.
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finishMessageUpload, sweepUnsentMessageFiles } from "~/lib/files/message-upload.server";
import { getFileUrl } from "~/lib/files/upload.server";
import type { Conversation, MessageTarget } from "~/lib/messages";
import { addToChannel, channelPeople, channelSchema, clearNeedsAnswer, closeChannel, createChannel, editMessage, peopleForChannels, findRecipients, jobConversations, jobTargets, markConversationRead, myConversations, readConversation, readConversationFor, readInbox, removeFromChannel, sendMessage, sendMessageSchema, unsendMessage } from "~/lib/messages.server";
import { unreadFlags } from "~/lib/notifications.server";
import { adminClient } from "./support/clients";
import { ensureCompanySettings } from "./support/company";
import { ctxFor } from "./support/ctx";
import { addMemberAsFixture, createIdentity, createJob, createSubCompany, disposeIdentities, type TestIdentity } from "./support/identities";
import { putMessageFile, removeConversationsOf, uploadMessageFile } from "./support/messages";

const RUN = crypto.randomUUID().slice(0, 8);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
let photo: Buffer;
let job = "";
let company = "";
let owner: TestIdentity;
let office: TestIdentity;
let crew: TestIdentity;
let sub: TestIdentity;
let homeowner: TestIdentity;

beforeAll(async () => {
  await ensureCompanySettings();
  photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#8a6d3b" } }).jpeg().toBuffer();
  company = await createSubCompany(`Messages Plumbing ${RUN}`, "Plumbing");
  owner = await createIdentity({ role: "owner", displayName: `Owner ${RUN}` });
  office = await createIdentity({ role: "office", displayName: `Office ${RUN}` });
  crew = await createIdentity({ role: "crew", displayName: `Crew ${RUN}` });
  sub = await createIdentity({ role: "sub", displayName: `Partner ${RUN}`, subCompanyId: company });
  homeowner = await createIdentity({ role: "homeowner", displayName: `Homeowner ${RUN}` });
  job = await createJob(`Messages ${RUN}`);
  for (const person of [crew, sub, homeowner]) await addMemberAsFixture(job, person.id);
});

afterAll(disposeIdentities);

const ctx = (person: TestIdentity) => ctxFor(person, person === sub ? company : null);
async function send(person: TestIdentity, to: MessageTarget, body: string, files: string[] = [], id: string = crypto.randomUUID()) {
  const answer = await sendMessage(await ctx(person), sendMessageSchema.parse({ id, to, body, files, forOwner: null }));
  if (!answer.ok) throw new Error(answer.message);
  return { ...answer, id };
}
async function pageOf(person: TestIdentity, conversation: string): Promise<Conversation> {
  const answer = await readConversation(await ctx(person), conversation, {});
  if (answer.kind !== "page") throw new Error(answer.kind);
  return answer.page;
}
const urlFor = async (person: TestIdentity, file: string) => getFileUrl(await ctx(person), file);

describe("messages on Osborn Testing", () => {
  it("a homeowner and a trade partner upload, send and open a photo", async () => {
    for (const [person, to] of [
      [homeowner, { kind: "homeowner", job }],
      [sub, { kind: "company", job, company }],
    ] as const) {
      const files = [await uploadMessageFile(await ctx(person), photo, "image/jpeg", "porch.jpg"), await uploadMessageFile(await ctx(person), PDF, "application/pdf", "Fixture list.pdf")];
      const { conversation } = await send(person, to, "", files);
      const shown = (await pageOf(person, conversation)).messages[0]?.files;
      expect(shown?.map((f) => [f.name, f.bytes])).toEqual([["porch.jpg", null], ["Fixture list.pdf", PDF.length]]);
      // The office opens the same copies; crew on the same job can't.
      for (const reader of [person, office]) {
        for (const id of [shown?.[0]?.small ?? "", shown?.[0]?.large ?? "", files[1] ?? ""]) {
          const url = await urlFor(reader, id);
          expect((await fetch(url ?? "")).ok).toBe(true);
        }
      }
      expect(await urlFor(crew, files[1] ?? "")).toBeNull();
    }
    // A homeowner never gets an original photo, their own included.
    const mine = await adminClient().from("files").select("id").eq("uploaded_by", homeowner.id).eq("mime_type", "image/jpeg").single();
    expect(await urlFor(homeowner, mine.data?.id ?? "")).toBeNull();
  });

  it("a conversation is found by who it is for, before and after its first message", async () => {
    const other = await createJob(`Messages later ${RUN}`);
    await addMemberAsFixture(other, crew.id);
    const to = { kind: "team", job: other } as const;
    expect(await readConversationFor(await ctx(crew), to)).toMatchObject({ kind: "page", page: { id: null, canWrite: true, messages: [] } });
    expect(await readConversationFor(await ctx(crew), to, 0)).toEqual({ kind: "same" });
    expect(await readConversationFor(await ctx(homeowner), to)).toEqual({ kind: "gone" });
    const listed = async () => (await myConversations(await ctx(crew))).find((r) => r.job?.id === other)?.id;
    expect(await listed()).toBeNull();
    const { conversation } = await send(crew, to, "First");
    expect(await readConversationFor(await ctx(crew), to, 0)).toMatchObject({ kind: "page", page: { id: conversation, messages: [{ body: "First" }] } });
    expect(await listed()).toBe(conversation);
  });

  it("the office's inbox, a job's card and who can be written to, and none of it for anyone else", async () => {
    const { conversation } = await send(sub, { kind: "company", job, company }, "Can we start Monday?");
    const staff = await ctx(office);
    const waiting = (await readInbox(staff)).rows.find((r) => r.id === conversation);
    expect(waiting).toMatchObject({ needsAnswer: true, company: { id: company } });
    expect((await readInbox(staff, { find: `messages plumbing ${RUN}` })).rows.map((r) => r.id)).toEqual([conversation]);
    expect((await readInbox(staff, { find: `nobody ${RUN}` })).rows).toEqual([]);
    expect((await jobConversations(staff, job)).map((r) => r.id)).toContain(conversation);
    const targets = await jobTargets(staff, job);
    expect(targets?.targets.map((t) => t.kind)).toEqual(["team", "company", "homeowner"]);
    expect(targets?.targets[1]?.id).toBe(conversation);
    expect(await jobTargets(staff, crypto.randomUUID())).toBeNull();
    // Another test here makes a second job with this run's code in its name.
    const found = await findRecipients(staff, `${RUN}%`);
    expect(found.jobs.map((j) => j.id)).toContain(job);
    expect(found.jobs.every((j) => j.name.includes(RUN))).toBe(true);
    expect(found.crew.map((p) => p.id)).toEqual([crew.id]);
    for (const person of [crew, sub, homeowner]) {
      const theirs = await ctx(person);
      await expect(readInbox(theirs)).rejects.toMatchObject({ code: "42501" });
      await expect(jobConversations(theirs, job)).rejects.toMatchObject({ code: "42501" });
      await expect(jobTargets(theirs, job)).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("a private channel: made, added to, taken out of and closed, and only by its owner", async () => {
    const mine = await ctx(owner);
    const made = await createChannel(mine, channelSchema.parse({ name: `  Leadership ${RUN} `, people: [crew.id] }));
    if (!made.ok) throw new Error(made.message);
    const names = async () => (await channelPeople(mine, made.conversation))?.people.map((p) => p.id);
    expect(await names()).toEqual([owner.id, crew.id]);
    expect(await channelPeople(await ctx(office), made.conversation)).toBeNull();
    expect(await addToChannel(await ctx(office), made.conversation, office.id)).toMatchObject({ ok: false, reason: "gone" });
    expect(await addToChannel(mine, made.conversation, sub.id)).toEqual({ ok: true });
    expect(await channelPeople(mine, made.conversation)).toMatchObject({ name: `Leadership ${RUN}`, closed: false });
    expect((await channelPeople(mine, made.conversation))?.people.find((p) => p.id === sub.id)).toMatchObject({ company: `Messages Plumbing ${RUN}`, removable: true });
    expect(await removeFromChannel(mine, made.conversation, sub.id)).toEqual({ ok: true });
    expect(await names()).not.toContain(sub.id);
    expect(await removeFromChannel(mine, made.conversation, owner.id)).toEqual({ ok: false, reason: "invalid", message: "A channel always keeps an owner." });
    expect(await closeChannel(mine, made.conversation)).toEqual({ ok: true });
    expect(await channelPeople(mine, made.conversation)).toMatchObject({ closed: true });
    expect(await addToChannel(mine, made.conversation, sub.id)).toMatchObject({ ok: false, message: "This channel is closed." });
    const offered = (await peopleForChannels(mine)).map((p) => p.id);
    expect(offered).toEqual(expect.arrayContaining([office.id, crew.id, sub.id, homeowner.id]));
    expect(offered).not.toContain(owner.id);
  });

  it("office can't open a private channel's photo by its link", async () => {
    const made = await (await ctx(owner)).supabase.rpc("create_channel", { p_name: `Private ${RUN}`, p_people: [crew.id] });
    const conversation = made.data ?? "";
    const file = await uploadMessageFile(await ctx(owner), photo, "image/jpeg", "private.jpg");
    await send(owner, { conversation }, "", [file]);
    const small = (await pageOf(crew, conversation)).messages[0]?.files[0]?.small ?? "";
    expect(await urlFor(crew, small)).not.toBeNull();
    for (const id of [file, small]) {
      expect(await urlFor(office, id)).toBeNull();
      const direct = await (await ctx(office)).supabase.storage.from("private-files").createSignedUrl(id === file ? `${id}/original` : `${id}/w400`, 60);
      expect(direct.error).not.toBeNull();
    }
    expect(await readConversation(await ctx(office), conversation, {})).toEqual({ kind: "gone" });
  });

  it("nobody else can open or finish a file that isn't sent", async () => {
    const file = await putMessageFile(await ctx(crew), photo, "image/jpeg", "waiting.jpg");
    await expect(finishMessageUpload(await ctx(office), adminClient(), file)).rejects.toThrow("isn't yours");
    await finishMessageUpload(await ctx(crew), adminClient(), file);
    expect(await urlFor(crew, file)).not.toBeNull();
    for (const other of [owner, office]) expect(await urlFor(other, file)).toBeNull();
  });

  it("the same send twice is one message, and a screen learns only what changed", async () => {
    const id = crypto.randomUUID();
    const first = await send(crew, { kind: "team", job }, "Running 15 late", [], id);
    expect(await send(crew, { kind: "team", job }, "Running 15 late", [], id)).toEqual(first);
    expect(await unreadFlags(await ctx(office))).toMatchObject({ messages: true, any: true });
    const page = await pageOf(office, first.conversation);
    expect(page.messages.map((m) => m.body)).toEqual(["Running 15 late"]);
    expect(await readConversation(await ctx(office), first.conversation, { known: page.version })).toEqual({ kind: "same" });
    expect(await markConversationRead(await ctx(office), first.conversation, first.seq)).toEqual({ ok: true });
    expect(await clearNeedsAnswer(await ctx(office), first.conversation, first.seq)).toEqual({ ok: true });
    expect(await clearNeedsAnswer(await ctx(crew), first.conversation, first.seq)).toMatchObject({ ok: false, reason: "gone" });
  });

  it("edit, then unsend: the words and the stored files go", async () => {
    const file = await uploadMessageFile(await ctx(crew), photo, "image/jpeg", "sheet.jpg");
    const { id, conversation } = await send(crew, { kind: "direct", person: crew.id }, "One sheet is cracked", [file]);
    expect(await editMessage(await ctx(office), { id, body: "Mine now" })).toMatchObject({ ok: false, reason: "gone" });
    expect(await editMessage(await ctx(crew), { id, body: "Two sheets are cracked" })).toEqual({ ok: true });
    expect((await pageOf(office, conversation)).messages.at(-1)).toMatchObject({ body: "Two sheets are cracked", edited: true });
    expect(await unsendMessage(await ctx(crew), adminClient(), id)).toEqual({ ok: true });
    expect((await pageOf(office, conversation)).messages.at(-1)).toMatchObject({ body: null, files: [], unsent: true });
    expect((await adminClient().from("files").select("id").or(`id.eq.${file},derivative_of.eq.${file}`)).data).toEqual([]);
    expect((await adminClient().storage.from("private-files").download(`${file}/original`)).error).not.toBeNull();
  });

  it("the sweep takes unsent files over a day old and never one in a message", async () => {
    const [sent, old, recent] = [await uploadMessageFile(await ctx(crew), photo, "image/jpeg", "sent.jpg"), await putMessageFile(await ctx(crew), PDF, "application/pdf", "old.pdf"), await putMessageFile(await ctx(crew), PDF, "application/pdf", "recent.pdf")];
    await send(crew, { kind: "team", job }, "", [sent]);
    const aged = await adminClient().from("files").update({ created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }).in("id", [sent, old]).select("id");
    expect(aged.data).toHaveLength(2);
    expect(await sweepUnsentMessageFiles(adminClient(), new Date())).toBeGreaterThanOrEqual(1);
    const left = await adminClient().from("files").select("id").in("id", [sent, old, recent]);
    expect(left.data?.map((f) => f.id).sort()).toEqual([sent, recent].sort());
    expect((await adminClient().storage.from("private-files").download(`${old}/original`)).error).not.toBeNull();
  });

  it("cleaning up after a test leaves nothing of a conversation, real accounts' notifications included", async () => {
    const { conversation } = await send(homeowner, { kind: "homeowner", job }, "Still there?");
    const about = () => adminClient().from("notifications").select("id").eq("entity_id", conversation);
    expect((await about()).data?.length).toBeGreaterThan(0);
    await removeConversationsOf({ jobs: [job], people: [owner.id, office.id, crew.id, sub.id, homeowner.id] });
    expect((await about()).data).toEqual([]);
    expect((await adminClient().from("conversations").select("id").eq("job_id", job)).data).toEqual([]);
    expect((await adminClient().from("files").select("id").eq("uploaded_by", crew.id)).data).toEqual([]);
  });
});
