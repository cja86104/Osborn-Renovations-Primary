/**
 * Messages (Phase 6A), browser-safe: the shapes of what Postgres answers about a conversation (0057) and the words for
 * them. A field that isn't listed here is refused, so an email, a storage path or who has read what can't slip onto a
 * screen.
 */
import { ORG_ROLES, type AppRole } from "~/lib/auth/roles";
import { formatClock, formatDate, todayIn } from "~/lib/clock";
import { ProposalShapeError, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

export const MESSAGE_MAX = 4_000;
export const MESSAGE_FILES_MAX = 10;
/** What a message can carry. An iPhone turns its own photo format into JPEG for a picker that asks for these. */
export const MESSAGE_FILE_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

export const CONVERSATION_KINDS = ["team", "company", "homeowner", "direct", "private"] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

/** Where a message goes: a conversation, or one that starts with it. */
export type MessageTarget =
  | { conversation: string }
  | { kind: "team" | "homeowner"; job: string }
  | { kind: "company"; job: string; company: string }
  | { kind: "direct"; person: string };

export type Named = { id: string; name: string };
export type ConversationPerson = Named & { role: AppRole };
/** What a conversation is about and who is in it. No id until its first message. */
export type ConversationHead = {
  id: string | null;
  kind: ConversationKind;
  job: Named | null;
  company: Named | null;
  person: Named | null;
  name: string | null;
  /** Everyone but the office; in a private channel, everyone. */
  people: ConversationPerson[];
  closed: boolean;
};
export type LastMessage = { seq: number; author: string; mine: boolean; fromOffice: boolean; body: string | null; photos: number; pdfs: number; at: string; unsent: boolean };
/** One line of a list. */
export type MessageRow = ConversationHead & { last: LastMessage | null; needsAnswer: boolean; waitingSince: string | null; forOwners: Named[]; unread: number };
/** `bytes` is filled in by the server for a PDF, which shows its size. */
export type MessageFile = { id: string; name: string; mime: string; small: string | null; large: string | null; bytes: number | null };
export type Message = {
  id: string;
  seq: number;
  author: string;
  role: AppRole | null;
  mine: boolean;
  fromOffice: boolean;
  forOwner: string | null;
  body: string | null;
  files: MessageFile[];
  sentAt: string;
  edited: boolean;
  unsent: boolean;
  /** How long the writer still has to edit or unsend it. */
  secondsLeft: number;
};
export type Conversation = ConversationHead & { version: number; canWrite: boolean; owners: Named[]; homeownerEmailsOff: boolean; older: boolean; messages: Message[] };

/** Someone in a private channel, for the owner running it. `removable`: false for its last owner. */
export type ChannelPerson = ConversationPerson & { company: string | null; active: boolean; removable: boolean };

/** Who a new message can go to, on its first step. */
export type Recipients = { jobs: (Named & { line: string })[]; crew: Named[] };

/** What the server answers about an open conversation. */
export type ConversationAnswer = { kind: "page"; page: Conversation } | { kind: "same" } | { kind: "gone" };
export type RefusalReason = keyof typeof SEND_REFUSALS;
export type Refusal = { ok: false; reason: RefusalReason | "invalid"; message: string };
export type SendAnswer = { ok: true; conversation: string; seq: number } | Refusal;
export type ChangeAnswer = { ok: true } | Refusal;

export const SEND_REFUSALS = {
  too_fast: "That’s a lot of messages in one minute. Wait a moment, then try again.",
  closed: "This channel is closed. You can still read it, but nobody can write in it.",
  nobody: "Nobody is left here to read it.",
  files: "One of these files can’t be sent. Take it off and add it again.",
  too_late: "It’s been more than a minute, so this message can’t be changed.",
  gone: "You can’t open this conversation any more.",
} as const;

// ───────────────────────── Shapes ─────────────────────────
type Obj = Record<string, unknown>;

function only(raw: unknown, allowed: readonly string[], path: string): Obj {
  const o = obj(raw, path);
  const extra = Object.keys(o).filter((k) => !allowed.includes(k));
  if (extra.length > 0) throw new ProposalShapeError(`${path} holds more than it should: ${extra.join(", ")}`);
  return o;
}

const ROLES = ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] as const satisfies readonly AppRole[];
const HEAD = ["id", "kind", "job", "company", "person", "name", "people", "closed"];

function named(raw: unknown, path: string): Named {
  const o = only(raw, ["id", "name"], path);
  return { id: str(o, "id", path), name: str(o, "name", path) };
}
const namedOrNull = (o: Obj, key: string, path: string) => (o[key] === null ? null : named(o[key], `${path}.${key}`));
const namedList = (o: Obj, key: string, path: string) => arr(o[key], `${path}.${key}`).map((v, i) => named(v, `${path}.${key}[${String(i)}]`));

function shapeHead(o: Obj, path: string): ConversationHead {
  return {
    id: strOrNull(o, "id", path),
    kind: oneOf(o, "kind", CONVERSATION_KINDS, path),
    job: namedOrNull(o, "job", path),
    company: namedOrNull(o, "company", path),
    person: namedOrNull(o, "person", path),
    name: strOrNull(o, "name", path),
    people: arr(o.people, `${path}.people`).map((v, i) => {
      const at = `${path}.people[${String(i)}]`;
      const p = only(v, ["id", "name", "role"], at);
      return { id: str(p, "id", at), name: str(p, "name", at), role: oneOf(p, "role", ROLES, at) };
    }),
    closed: bool(o, "closed", path),
  };
}

function shapeLast(raw: unknown, path: string): LastMessage {
  const o = only(raw, ["seq", "author", "mine", "from_office", "body", "photos", "pdfs", "at", "unsent"], path);
  return {
    seq: int(o, "seq", path),
    author: str(o, "author", path),
    mine: bool(o, "mine", path),
    fromOffice: bool(o, "from_office", path),
    body: strOrNull(o, "body", path),
    photos: int(o, "photos", path),
    pdfs: int(o, "pdfs", path),
    at: str(o, "at", path),
    unsent: bool(o, "unsent", path),
  };
}

/** Checks and converts a list of conversations, as `inbox_list`, `my_conversations` and `job_conversations` give them. */
export function shapeRows(raw: unknown): MessageRow[] {
  return arr(raw, "conversations").map((v, i) => {
    const path = `conversations[${String(i)}]`;
    const o = only(v, [...HEAD, "last", "needs_answer", "waiting_since", "for_owners", "unread"], path);
    return {
      ...shapeHead(o, path),
      last: o.last === null ? null : shapeLast(o.last, `${path}.last`),
      needsAnswer: bool(o, "needs_answer", path),
      waitingSince: strOrNull(o, "waiting_since", path),
      forOwners: namedList(o, "for_owners", path),
      unread: int(o, "unread", path),
    };
  });
}

function shapeFile(raw: unknown, path: string): MessageFile {
  const o = only(raw, ["id", "name", "mime", "small", "large"], path);
  return { id: str(o, "id", path), name: str(o, "name", path), mime: str(o, "mime", path), small: strOrNull(o, "small", path), large: strOrNull(o, "large", path), bytes: null };
}

function shapeMessage(raw: unknown, path: string): Message {
  const o = only(raw, ["id", "seq", "author", "role", "mine", "from_office", "for_owner", "body", "files", "sent_at", "edited", "unsent", "seconds_left"], path);
  return {
    id: str(o, "id", path),
    seq: int(o, "seq", path),
    author: str(o, "author", path),
    role: o.role === null ? null : oneOf(o, "role", ROLES, path),
    mine: bool(o, "mine", path),
    fromOffice: bool(o, "from_office", path),
    forOwner: strOrNull(o, "for_owner", path),
    body: strOrNull(o, "body", path),
    files: arr(o.files, `${path}.files`).map((v, i) => shapeFile(v, `${path}.files[${String(i)}]`)),
    sentAt: str(o, "sent_at", path),
    edited: bool(o, "edited", path),
    unsent: bool(o, "unsent", path),
    secondsLeft: int(o, "seconds_left", path),
  };
}

/** Checks and converts a conversation as `conversation_page` and `conversation_for` give it. */
export function shapeConversation(raw: unknown): Conversation {
  const path = "conversation";
  const o = only(raw, [...HEAD, "version", "can_write", "owners", "homeowner_emails_off", "older", "messages"], path);
  return {
    ...shapeHead(o, path),
    version: int(o, "version", path),
    canWrite: bool(o, "can_write", path),
    owners: namedList(o, "owners", path),
    homeownerEmailsOff: bool(o, "homeowner_emails_off", path),
    older: bool(o, "older", path),
    messages: arr(o.messages, `${path}.messages`).map((v, i) => shapeMessage(v, `${path}.messages[${String(i)}]`)),
  };
}

// ───────────────────────── Words ─────────────────────────
/** Who is looking: a conversation is named by its people to the office, and by its job to everyone else. */
export type Viewer = { id: string; role: AppRole };

const isOffice = (role: AppRole) => (ORG_ROLES as readonly AppRole[]).includes(role);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const listed = (words: readonly string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`);

const firstNames = (people: readonly Named[]) => listed(people.map((p) => firstName(p.name)));

/** "Dana and Sam Miller", or whole names when they don't share the last one. */
function fullNames(people: readonly Named[]): string {
  const parts = people.map((p) => p.name.trim().split(/\s+/));
  const family = parts[0]?.at(-1);
  if (parts.length > 1 && family !== undefined && parts.every((p) => p.length > 1 && p.at(-1) === family)) {
    return `${listed(parts.map((p) => p.slice(0, -1).join(" ")))} ${family}`;
  }
  return listed(people.map((p) => p.name));
}

/** What a conversation is called, to whoever is looking. */
export function titleOf(c: ConversationHead, viewer: Viewer): string {
  const job = c.job?.name ?? "";
  if (c.kind === "private") return c.name ?? "";
  if (c.kind === "direct") return isOffice(viewer.role) ? (c.person?.name ?? "") : "The office";
  if (!isOffice(viewer.role) || c.kind === "team") return job;
  if (c.kind === "company") return c.company?.name ?? job;
  return c.people.length === 0 ? job : fullNames(c.people);
}

/** The line under it: what kind it is, and who reads it. */
export function peopleLine(c: ConversationHead, viewer: Viewer): string {
  const others = c.people.filter((p) => p.id !== viewer.id).map((p) => firstName(p.name));
  const job = c.job?.name ?? "";
  if (c.kind === "private") return others.length === 0 ? "Private · only you" : `Private · you, ${others.join(", ")}`;
  if (isOffice(viewer.role)) {
    if (c.kind === "team") return `Job team · ${String(c.people.length)} crew`;
    if (c.kind === "company") return `Trade partner · ${job}`;
    if (c.kind === "homeowner") return `${c.people.length > 1 ? "Homeowners" : "Homeowner"} · ${job}`;
    return "Crew · direct";
  }
  if (c.kind === "team") return "Everyone on the job and the office";
  if (c.kind === "company") return `${c.company?.name ?? "Your company"} and the office`;
  if (c.kind === "homeowner") return others.length === 0 ? "You and the office" : `You, ${others.join(", ")} and the office`;
  return "Time off, pay, anything else";
}

const counted = (n: number, one: string, alone: string) => (n === 0 ? [] : [n === 1 ? alone : `${String(n)} ${one}s`]);

/**
 * The last message in a list: who by first name, its words, and how many files. Never a file's name. A crew person's own
 * conversation is already under their name, so their words stand alone.
 */
export function previewOf(row: Pick<MessageRow, "last" | "kind">): string | null {
  const { last } = row;
  if (last === null) return null;
  if (last.unsent) return `${last.mine ? "You" : last.author} unsent a message`;
  const files = [...counted(last.photos, "photo", "1 photo"), ...counted(last.pdfs, "PDF", "PDF")].join(", ");
  const words = (last.body ?? "").replace(/\s+/g, " ").trim();
  const what = [words, files].filter((part) => part !== "").join(" ");
  if (row.kind === "direct" && !last.mine && !last.fromOffice) return what;
  return `${last.mine ? "You" : firstName(last.author)}: ${what}`;
}

const WEEK = 7;
const DAY_MS = 86_400_000;

/** When, for a list: the time today, the day in the last week, then the date. One waiting for an answer keeps its time. */
export function agoLabel(at: string, now: Date, timeZone: string, { waiting = false }: { waiting?: boolean } = {}): string {
  const then = new Date(at);
  const days = Math.round((Date.parse(todayIn(now, timeZone)) - Date.parse(todayIn(then, timeZone))) / DAY_MS);
  const { time, meridiem } = formatClock(then, timeZone);
  if (days <= 0) return `${time} ${meridiem}`;
  if (days < WEEK) {
    const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(then);
    return waiting ? `${day} ${time} ${meridiem}` : day;
  }
  const sameYear = todayIn(now, timeZone).slice(0, 4) === todayIn(then, timeZone).slice(0, 4);
  return sameYear ? new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(then) : formatDate(then, timeZone);
}

/** Who wrote it: the office and owners by their place, so a reply shows who sent it. */
export function authorLabel(m: Pick<Message, "mine" | "author" | "role">): string {
  if (m.mine) return "You";
  return m.role === "owner" ? `${m.author} · Owner` : m.role === "office" ? `${m.author} · Office` : m.author;
}

export function clockLabel(at: Date, timeZone: string): string {
  const { time, meridiem } = formatClock(at, timeZone);
  return `${time} ${meridiem}`;
}

/** The line between days: Today, Yesterday, then "Mon, Mar 1", with the year when it isn't this one. */
export function dayLabel(at: string, now: Date, timeZone: string): string {
  const then = new Date(at);
  const days = Math.round((Date.parse(todayIn(now, timeZone)) - Date.parse(todayIn(then, timeZone))) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const thisYear = todayIn(now, timeZone).slice(0, 4) === todayIn(then, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) }).format(then);
}

/** Owners as the To row names them: by first name, whole when two share it. */
export function ownerNames(owners: readonly Named[]): string[] {
  const firsts = owners.map((o) => firstName(o.name));
  return owners.map((o, i) => (firsts.filter((f) => f === firsts[i]).length > 1 ? o.name : (firsts[i] ?? o.name)));
}

/** What the writing box is called. `owner`: the one picked in the To row. */
export function writeTo(c: ConversationHead, viewer: Viewer, owner: string | null): string {
  if (owner !== null) return `Write to ${owner}`;
  if (c.kind === "private") return `Write to ${c.name ?? "this channel"}`;
  if (c.kind === "team") return "Write to everyone on the job";
  if (!isOffice(viewer.role)) return "Write to the office";
  if (c.kind === "company") return `Write to ${c.company?.name ?? "them"}`;
  if (c.kind === "direct") return `Write to ${firstName(c.person?.name ?? "them")}`;
  return `Write to ${c.people.length === 0 ? "them" : firstNames(c.people)}`;
}

/** For the office, before a message is written: everyone who will read it. */
export function whoSees(c: ConversationHead): string {
  if (c.kind === "private") return "Only the people in this channel will see this.";
  if (c.kind === "team") return "Everyone on the job and the office will see this.";
  const them = c.kind === "company" ? c.company?.name : c.kind === "direct" ? c.person?.name : fullNames(c.people);
  return `Only ${them ?? ""} and the office will see this.`;
}

/** Who will see the first message, said before anyone has written. */
export function emptyWords(c: Pick<Conversation, "kind" | "owners">): string {
  if (c.kind === "team") return "Everyone on the job and the office will see what’s written here.";
  if (c.kind === "private") return "Only the people in this channel will see what’s written here.";
  const who = ownerNames(c.owners);
  const seen = who.length === 0 ? "The office will see it." : `The office and ${listed(who)} will ${who.length === 1 ? "both" : "all"} see it.`;
  return `Ask a question or send a photo. ${seen}`;
}

/** "0:48 left". */
export const leftLabel = (seconds: number) => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")} left`;

export function sizeLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${mb.toFixed(1).replace(/\.0$/, "")} MB`;
}

/** Where a conversation opens in this area; one not started yet is named by what it is about. */
export function conversationPath(area: string, c: ConversationHead): string {
  const base = `/${area}/messages`;
  if (c.id !== null) return `${base}/${c.id}`;
  // Everyone else's company or direct conversation is always their own; the office has to say whose.
  const whose = area !== "office" ? "" : `${c.company === null ? "" : `&company=${c.company.id}`}${c.person === null ? "" : `&person=${c.person.id}`}`;
  return `${base}/new?kind=${c.kind}${c.job === null ? "" : `&job=${c.job.id}`}${whose}`;
}

// ───────────────────────── The office inbox (spec §6) ─────────────────────────
export const INBOX_SHOWS = ["all", "needs-answer", "for-me", "private"] as const;
export type InboxShow = (typeof INBOX_SHOWS)[number];
export const inboxShow = (value: string | null): InboxShow => INBOX_SHOWS.find((s) => s === value) ?? "all";

/** What a filter shows. `for-me`: an owner's own, and every owner's to the office. */
export function filterInbox(rows: readonly MessageRow[], show: InboxShow, viewer: Viewer): MessageRow[] {
  switch (show) {
    case "all":
      return [...rows];
    case "needs-answer":
      return rows.filter((r) => r.needsAnswer);
    case "for-me":
      return rows.filter((r) => r.forOwners.some((o) => viewer.role !== "owner" || o.id === viewer.id));
    case "private":
      return rows.filter((r) => r.kind === "private");
  }
}

export function inboxCounts(rows: readonly MessageRow[], viewer: Viewer): Record<Exclude<InboxShow, "all">, number> {
  const count = (show: InboxShow) => filterInbox(rows, show, viewer).length;
  return { "needs-answer": count("needs-answer"), "for-me": count("for-me"), private: count("private") };
}

export type InboxSection = { title: "Needs an answer" | "Private channels" | "Answered"; rows: MessageRow[] };

/** The list in its parts. Among everything, a private channel shows only while something in it is unread; `found` shows any that match. */
export function inboxSections(rows: readonly MessageRow[], show: InboxShow, viewer: Viewer, found = false): InboxSection[] {
  const shown = filterInbox(rows, show, viewer);
  const sections: InboxSection[] = [
    { title: "Needs an answer", rows: shown.filter((r) => r.needsAnswer) },
    { title: "Private channels", rows: shown.filter((r) => r.kind === "private" && (show === "private" || found || r.unread > 0)) },
    { title: "Answered", rows: shown.filter((r) => !r.needsAnswer && r.kind !== "private") },
  ];
  return sections.filter((s) => s.rows.length > 0);
}

/** "For John". To an owner it is their own; to the office it names the owner when there is one. */
export function forOwnerLabel(viewer: Viewer, owners: readonly Named[]): string {
  const own = owners.find((o) => o.id === viewer.id);
  if (own !== undefined) return `For ${firstName(own.name)}`;
  const [only, ...others] = owners;
  return only !== undefined && others.length === 0 ? `For ${firstName(only.name)}` : "For an owner";
}

/** The tag on a message, or a line of the list, written to an owner by name. */
export const forTag = (owners: readonly Named[]): string | null => (owners.length === 0 ? null : `For ${firstNames(owners)}`);

/** A job's card: what needs an answer first, then the newest. */
export function jobRowOrder(a: MessageRow, b: MessageRow): number {
  const at = (r: MessageRow) => (r.last === null ? 0 : Date.parse(r.last.at));
  return Number(b.needsAnswer) - Number(a.needsAnswer) || at(b) - at(a);
}

/** On a job's card, where the job itself needs no saying. */
export function onJobWords(c: ConversationHead, viewer: Viewer): { title: string; line: string } {
  if (c.kind === "team") return { title: "Job team", line: c.people.length === 0 ? "Nobody on the crew yet" : firstNames(c.people) };
  return { title: titleOf(c, viewer), line: c.kind === "company" ? "Trade partner" : c.people.length > 1 ? "Homeowners" : "Homeowner" };
}

/** One choice under "Who is it for?". */
export function targetWords(c: ConversationHead): { title: string; line: string } {
  if (c.kind === "team") return { title: "The job team", line: firstNames(c.people) };
  if (c.kind === "company") return { title: c.company?.name ?? "", line: listed(c.people.map((p) => p.name)) };
  return { title: c.people.length > 1 ? "The homeowners" : "The homeowner", line: fullNames(c.people) };
}

/** Homeowner emails are switched off: what that means for these people. */
export const emailsOffWords = (c: ConversationHead) => `Homeowner emails are off. ${c.people.length === 0 ? "They" : firstNames(c.people)} will only see this when they open the portal.`;

/** Checks and converts who is in a private channel, as `channel_people` gives them: the person asking first. */
export function shapeChannelPeople(raw: unknown): ChannelPerson[] {
  return arr(raw, "people").map((v, i) => {
    const path = `people[${String(i)}]`;
    const o = only(v, ["id", "name", "role", "company", "active", "removable"], path);
    return { id: str(o, "id", path), name: str(o, "name", path), role: oneOf(o, "role", ROLES, path), company: strOrNull(o, "company", path), active: bool(o, "active", path), removable: bool(o, "removable", path) };
  });
}

/** Checks and converts who on a job can be written to, as `message_targets` gives them. The id is there once it has started. */
export function shapeTargets(raw: unknown, job: Named): ConversationHead[] {
  return arr(raw, "targets").map((v, i) => {
    const path = `targets[${String(i)}]`;
    const o = only(v, ["kind", "company", "people", "conversation"], path);
    return shapeHead({ id: o.conversation, kind: o.kind, job, company: o.company, person: null, name: null, people: o.people, closed: false }, path);
  });
}
