import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { filesOfMessage, removeMessageFiles } from "~/lib/files/message-upload.server";
import { charCount } from "~/lib/jobs";
import {
  MESSAGE_FILES_MAX,
  MESSAGE_MAX,
  SEND_REFUSALS,
  shapeConversation,
  shapeRows,
  shapeTargets,
  type ChangeAnswer,
  type Conversation,
  type ConversationAnswer,
  type ConversationHead,
  type MessageRow,
  type MessageTarget,
  type Named,
  type Recipients,
  type Refusal,
  type RefusalReason,
  type SendAnswer,
} from "~/lib/messages";
import type { InboxAnswer } from "~/lib/inbox-watch";
import { jobStatusLabel } from "~/lib/jobs";
import { areaFor } from "~/lib/auth/areas";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

/**
 * Messages on the server (Phase 6A). Postgres decides everything: who is in a conversation, what may be sent and for how
 * long it can be changed. This turns its answers into the ones a screen shows. A conversation someone isn't in and one
 * that doesn't exist are both `gone`. Words, file names and channel names never go in an error or a log.
 */
const uuid = z.uuid();

/** Trimmed and counted as Postgres does (0033); nothing but spaces is nothing. */
const bodySchema = z
  .string()
  .transform((text) => text.replace(/\r\n/g, "\n").trim())
  .refine((text) => charCount(text) <= MESSAGE_MAX, { error: "A message can be up to 4,000 characters." })
  .transform((text) => (text === "" ? null : text));

export const messageTargetSchema = z.union([
  z.strictObject({ conversation: uuid }),
  z.strictObject({ kind: z.enum(["team", "homeowner"]), job: uuid }),
  z.strictObject({ kind: z.literal("company"), job: uuid, company: uuid }),
  z.strictObject({ kind: z.literal("direct"), person: uuid }),
]) satisfies z.ZodType<MessageTarget>;

export const sendMessageSchema = z
  .object({
    /** Made by the writer's screen, so sending again after a lost answer is the same message. */
    id: uuid,
    to: messageTargetSchema,
    body: bodySchema,
    files: z.array(uuid).max(MESSAGE_FILES_MAX, { error: "A message can have up to 10 files." }).refine((ids) => new Set(ids).size === ids.length, { error: "A file can go in a message once." }),
    forOwner: uuid.nullable(),
  })
  .refine((m) => m.body !== null || m.files.length > 0, { error: "Write something or add a file." });
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

const seq = z.int().min(0);
export const conversationQuerySchema = z.object({ known: z.coerce.number().pipe(seq).optional(), before: z.coerce.number().pipe(seq).optional() });
export const conversationChangeSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("edit"), id: uuid, body: bodySchema }),
  z.object({ intent: z.literal("unsend"), id: uuid }),
  z.object({ intent: z.literal("read"), seq }),
  z.object({ intent: z.literal("answered"), seq }),
]);

/** What to say about a message that can't be taken: our own words where we wrote some, never the schema's. */
export function invalidMessage(error: z.ZodError): Refusal {
  const ours = error.issues.find((issue) => issue.code === "custom" || (issue.code === "too_big" && issue.path[0] === "files"));
  return { ok: false, reason: "invalid", message: ours?.message ?? "That message couldn’t be read. Please try again." };
}

type PostgresError = { code: string; message: string };

const refused = (reason: RefusalReason): Refusal => ({ ok: false, reason, message: SEND_REFUSALS[reason] });

/** A refusal the person can act on, or the error thrown on. Our functions raise 22023 with words written to be shown. */
function refusalOf(error: PostgresError): Refusal {
  if (error.code === "42501") return refused("gone");
  if (error.code === "22023") return { ok: false, reason: "invalid", message: error.message };
  throw error as unknown as Error;
}

const startedSchema = z.strictObject({ id: uuid });
const reasonSchema = z.enum(["too_fast", "closed", "nobody", "files", "too_late"]);
const changeSchema = z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: reasonSchema })]);
const sentSchema = z.union([z.object({ ok: z.literal(true), conversation: uuid, seq }), z.object({ ok: z.literal(false), reason: reasonSchema })]);

/** A PDF shows its size, which the page doesn't carry. Read as the person, whose own rules let them open it. */
async function withSizes(ctx: ServerCtx, page: Conversation): Promise<Conversation> {
  const pdfs = page.messages.flatMap((m) => m.files).filter((f) => f.mime === "application/pdf");
  if (pdfs.length === 0) return page;
  const { data, error } = await ctx.supabase.from("files").select("id, byte_size").in("id", pdfs.map((f) => f.id));
  if (error !== null) throw error;
  const sizes = new Map(data.map((f) => [f.id, f.byte_size]));
  return { ...page, messages: page.messages.map((m) => ({ ...m, files: m.files.map((f) => ({ ...f, bytes: sizes.get(f.id) ?? null })) })) };
}

/** A conversation's latest messages, or the ones before `before`; `same` when nothing changed since version `known`. */
export async function readConversation(ctx: ServerCtx, id: string, { known, before }: { known?: number | undefined; before?: number | undefined }): Promise<ConversationAnswer> {
  const { data, error } = await ctx.supabase.rpc("conversation_page", {
    p_conversation: id,
    ...(known === undefined ? {} : { p_known: known }),
    ...(before === undefined ? {} : { p_before: before }),
  });
  if (error !== null) {
    if (error.code === "42501") return { kind: "gone" };
    throw error;
  }
  if (typeof data === "object" && data !== null && "unchanged" in data) return { kind: "same" };
  return { kind: "page", page: await withSizes(ctx, shapeConversation(data)) };
}

export async function sendMessage(ctx: ServerCtx, input: SendMessageInput): Promise<SendAnswer> {
  const { data, error } = await ctx.supabase.rpc("send_message", {
    p_id: input.id,
    p_to: input.to,
    p_files: input.files,
    ...(input.body === null ? {} : { p_body: input.body }),
    ...(input.forOwner === null ? {} : { p_for_owner: input.forOwner }),
  });
  if (error !== null) return refusalOf(error);
  const answer = sentSchema.parse(data);
  return answer.ok ? answer : refused(answer.reason);
}

export async function editMessage(ctx: ServerCtx, { id, body }: { id: string; body: string | null }): Promise<ChangeAnswer> {
  // No words: fine when the message has files, which Postgres knows.
  const { data, error } = await ctx.supabase.rpc("edit_message", { p_id: id, p_body: body ?? "" });
  if (error !== null) return refusalOf(error);
  const answer = changeSchema.parse(data);
  return answer.ok ? answer : refused(answer.reason);
}

/**
 * Takes a message back, then removes its stored files. From the moment Postgres answers nobody can open them, so a
 * removal that fails doesn't undo anything: it is logged, and the cron removes them.
 */
export async function unsendMessage(ctx: ServerCtx, admin: AppSupabaseClient, id: string): Promise<ChangeAnswer> {
  const files = await filesOfMessage(admin, id);
  const { data, error } = await ctx.supabase.rpc("unsend_message", { p_id: id });
  if (error !== null) return refusalOf(error);
  const answer = changeSchema.parse(data);
  if (!answer.ok) return refused(answer.reason);
  try {
    await removeMessageFiles(admin, files);
  } catch {
    console.error(`Message ${id} was unsent; its stored files are left for the cron.`);
  }
  return answer;
}

export async function markConversationRead(ctx: ServerCtx, conversation: string, upTo: number): Promise<ChangeAnswer> {
  const { error } = await ctx.supabase.rpc("mark_conversation_read", { p_conversation: conversation, p_seq: upTo });
  return error === null ? { ok: true } : refusalOf(error);
}

/** No reply needed, up to the message the office was looking at. */
export async function clearNeedsAnswer(ctx: ServerCtx, conversation: string, upTo: number): Promise<ChangeAnswer> {
  const { error } = await ctx.supabase.rpc("clear_needs_answer", { p_conversation: conversation, p_seq: upTo });
  return error === null ? { ok: true } : refusalOf(error);
}

/** What the signed-in person can write to: started ones first, newest first, then those nobody has written in. */
export async function myConversations(ctx: ServerCtx): Promise<MessageRow[]> {
  const { data, error } = await ctx.supabase.rpc("my_conversations");
  if (error !== null) throw error;
  return shapeRows(data);
}

/** Who an address like `new?kind=team&job=…` is for. The office says which company or person; for anyone else it is their own. */
export function targetFrom(ctx: ServerCtx, query: URLSearchParams): MessageTarget | null {
  const kind = query.get("kind");
  const staff = areaFor(ctx.user.role) === "office";
  const target =
    kind === "direct"
      ? { kind, person: staff ? query.get("person") : ctx.user.id }
      : kind === "company"
        ? { kind, job: query.get("job"), company: staff ? query.get("company") : ctx.user.subCompanyId }
        : { kind, job: query.get("job") };
  const parsed = messageTargetSchema.safeParse(target);
  return parsed.success ? parsed.data : null;
}

/** A conversation by who it is for: its page, started or not. Gone when it isn't theirs. */
export async function readConversationFor(ctx: ServerCtx, to: MessageTarget, known?: number): Promise<ConversationAnswer> {
  const { data, error } = await ctx.supabase.rpc("conversation_for", { p_to: to });
  if (error !== null) {
    if (error.code === "42501") return { kind: "gone" };
    throw error;
  }
  const started = startedSchema.safeParse(data);
  if (started.success) return readConversation(ctx, started.data.id, {});
  return known === 0 ? { kind: "same" } : { kind: "page", page: shapeConversation(data) };
}

// ───────────────────────── Owner and office ─────────────────────────
export const inboxQuerySchema = z.object({
  find: z.string().trim().max(120).default(""),
  before: z.iso.datetime({ offset: true }).optional(),
});

/** The inbox: what needs an answer, the private channels they are in, and the newest of the rest; or what `find` matches. */
export async function readInbox(ctx: ServerCtx, { find = "", before }: { find?: string; before?: string | undefined } = {}): Promise<InboxAnswer> {
  const readAt = new Date().toISOString();
  const { data, error } = await ctx.supabase.rpc("inbox_list", { ...(find === "" ? {} : { p_find: find }), ...(before === undefined ? {} : { p_before: before }) });
  if (error !== null) throw error;
  const answer = z.strictObject({ rows: z.unknown(), older: z.boolean() }).parse(data);
  return { rows: shapeRows(answer.rows), older: answer.older, readAt };
}

/** A job's conversations, for its card. */
export async function jobConversations(ctx: ServerCtx, job: string): Promise<MessageRow[]> {
  const { data, error } = await ctx.supabase.rpc("job_conversations", { p_job: job });
  if (error !== null) throw error;
  return shapeRows(data);
}

/** The active owners, for the "For John" filter. */
export async function activeOwners(ctx: ServerCtx): Promise<Named[]> {
  const { data, error } = await ctx.supabase.from("profiles").select("id, display_name").eq("role", "owner").eq("status", "active").order("created_at").order("id");
  if (error !== null) throw error;
  return data.map((p) => ({ id: p.id, name: p.display_name }));
}

/** Who on a job can be written to, or null when there is no such job. */
export async function jobTargets(ctx: ServerCtx, jobId: string): Promise<{ job: Named; targets: ConversationHead[] } | null> {
  const [job, targets] = await Promise.all([ctx.supabase.from("jobs").select("id, name").eq("id", jobId).maybeSingle(), ctx.supabase.rpc("message_targets", { p_job: jobId })]);
  if (job.error !== null) throw job.error;
  if (targets.error !== null) throw targets.error;
  return job.data === null ? null : { job: job.data, targets: shapeTargets(targets.data, job.data) };
}

const JOBS_SHOWN = 8;
const CREW_SHOWN = 20;
const JOB_COLUMNS = "id, name, status, created_at";

/** Jobs and crew to write to: those whose name, or customer's, has these words; with none, the newest open jobs and the crew. */
export async function findRecipients(ctx: ServerCtx, find: string): Promise<Recipients> {
  // % and _ are wildcards in ilike, and a backslash escapes: typed ones are matched as spaces.
  const words = find.replace(/[%_\\*]/g, " ").trim();
  const like = `%${words}%`;
  const jobs = () => ctx.supabase.from("jobs").select(`${JOB_COLUMNS}, customer:customers(display_name)`).order("created_at", { ascending: false }).limit(JOBS_SHOWN);
  const crew = ctx.supabase.from("profiles").select("id, display_name").in("role", ["crew_lead", "crew"]).eq("status", "active").order("display_name").limit(CREW_SHOWN);
  const [byName, byCustomer, people] = await Promise.all([
    words === "" ? jobs().neq("status", "complete") : jobs().ilike("name", like),
    words === ""
      ? null
      : ctx.supabase.from("jobs").select(`${JOB_COLUMNS}, customer:customers!inner(display_name)`).ilike("customer.display_name", like).order("created_at", { ascending: false }).limit(JOBS_SHOWN),
    words === "" ? crew : crew.ilike("display_name", like),
  ]);
  if (byName.error !== null) throw byName.error;
  if (byCustomer !== null && byCustomer.error !== null) throw byCustomer.error;
  if (people.error !== null) throw people.error;
  const found = new Map([...byName.data, ...(byCustomer?.data ?? [])].map((j) => [j.id, j]));
  return {
    jobs: [...found.values()].slice(0, JOBS_SHOWN).map((j) => ({ id: j.id, name: j.name, line: [j.customer?.display_name, jobStatusLabel(j.status)].filter((part) => part !== undefined).join(" · ") })),
    crew: people.data.map((p) => ({ id: p.id, name: p.display_name })),
  };
}
