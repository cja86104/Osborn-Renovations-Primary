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

/** What the server answers about an open conversation. */
export type ConversationAnswer = { kind: "page"; page: Conversation } | { kind: "same" } | { kind: "gone" };
export type RefusalReason = keyof typeof SEND_REFUSALS;
export type Refusal = { ok: false; reason: RefusalReason | "invalid"; message: string };
export type SendAnswer = { ok: true; conversation: string; seq: number } | Refusal;
export type ChangeAnswer = { ok: true } | Refusal;

export const SEND_REFUSALS = {
  too_fast: "That's a lot of messages in one minute. Wait a moment, then try again.",
  closed: "This channel is closed. You can still read it, but nobody can write in it.",
  nobody: "Nobody is left here to read it.",
  files: "One of these files can't be sent. Take it off and add it again.",
  too_late: "It's been more than a minute, so this message can't be changed.",
  gone: "You can't open this conversation any more.",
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
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const listed = (words: readonly string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`);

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

/** The last message in a list: who by first name, its words, and how many files. Never a file's name. */
export function previewOf(row: Pick<MessageRow, "last">): string | null {
  const { last } = row;
  if (last === null) return null;
  if (last.unsent) return `${last.mine ? "You" : last.author} unsent a message`;
  const files = [...counted(last.photos, "photo", "1 photo"), ...counted(last.pdfs, "PDF", "PDF")].join(", ");
  const words = (last.body ?? "").replace(/\s+/g, " ").trim();
  return `${last.mine ? "You" : firstName(last.author)}: ${[words, files].filter((part) => part !== "").join(" ")}`;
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
