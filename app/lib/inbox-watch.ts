/**
 * The office inbox's own behavior (Phase 6A spec §6, §8), browser-safe and without React: it asks for the list every few
 * seconds while it is looked at, finds, and gets older ones. As with an open conversation, nothing goes through the router.
 */
import type { Reply } from "~/lib/conversation-watch";
import type { MessageRow } from "~/lib/messages";

export const INBOX_POLL_MS = 15_000;
/** How long typing must stop before it looks. */
export const FIND_PAUSE_MS = 300;
const WAIT_MS = 10_000;

/** `older`: there are more than these. */
export type InboxAnswer = { rows: MessageRow[]; older: boolean; readAt: string };
export type InboxPorts = { ask(path: string, init: { signal: AbortSignal }): Promise<Reply>; now(): number };
export type InboxState = {
  /** What is listed: everything, or what matches `found`. */
  rows: MessageRow[];
  older: boolean;
  /** Everything, whatever is being looked for: the counts, and whether the open conversation is answered, come from it. */
  all: InboxAnswer;
  /** When the server last answered (ISO). */
  readAt: string;
  /** The words these rows match; empty for everything. */
  found: string;
  finding: boolean;
  loadingOlder: boolean;
  signal: "current" | "unknown";
  signedOut: boolean;
};

const lastAt = (row: MessageRow) => (row.last === null ? 0 : Date.parse(row.last.at));
const isAnswered = (row: MessageRow) => !row.needsAnswer && row.kind !== "private";

/** Older ones already opened stay under the latest. Those waiting are always in the latest, so what isn't there is answered. */
function withOlder(latest: MessageRow[], shown: MessageRow[]): MessageRow[] {
  const there = new Set(latest.map((r) => r.id));
  const kept = shown.filter((r) => r.kind !== "private" && !there.has(r.id)).map((r) => ({ ...r, needsAnswer: false, waitingSince: null, forOwners: [] }));
  return [...latest, ...kept.sort((a, b) => lastAt(b) - lastAt(a))];
}

/** The server's own answer (shaped there), checked only for being one. */
function answerOf(reply: Reply): InboxAnswer | null {
  const body = reply?.body;
  if (typeof body !== "object" || body === null || !("rows" in body) || !("older" in body) || !("readAt" in body)) return null;
  return Array.isArray(body.rows) && typeof body.older === "boolean" && typeof body.readAt === "string" ? { rows: body.rows as MessageRow[], older: body.older, readAt: body.readAt } : null;
}

export type InboxWatch = ReturnType<typeof createInboxWatch>;

export function createInboxWatch(first: InboxAnswer, ports: InboxPorts) {
  let state: InboxState = { rows: first.rows, older: first.older, all: first, readAt: first.readAt, found: "", finding: false, loadingOlder: false, signal: "current", signedOut: false };
  const listeners = new Set<() => void>();
  let looking = false;
  let wanted = "";
  let openedOlder = false;
  let open: AbortController | null = null;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let pause: ReturnType<typeof setTimeout> | undefined;

  const set = (change: Partial<InboxState>) => {
    state = { ...state, ...change };
    for (const tell of listeners) tell();
  };

  async function ask(query: Record<string, string>, mine: AbortController): Promise<Reply> {
    const limit = setTimeout(() => {
      mine.abort();
    }, WAIT_MS);
    const asked = new URLSearchParams(query).toString();
    const reply = await ports.ask(`/api/messages/inbox${asked === "" ? "" : `?${asked}`}`, { signal: mine.signal });
    clearTimeout(limit);
    return reply;
  }

  function stop() {
    clearTimeout(poll);
    clearTimeout(pause);
    open?.abort();
    open = null;
  }

  function signedOut() {
    stop();
    set({ signedOut: true, finding: false, loadingOlder: false });
  }

  /** Asks for the list now. A question still open gives way to this one, and its answer no longer counts. */
  async function check(): Promise<void> {
    if (state.signedOut) return;
    clearTimeout(poll);
    clearTimeout(pause);
    open?.abort();
    const mine = new AbortController();
    open = mine;
    const words = wanted;
    const reply = await ask(words === "" ? {} : { find: words }, mine);
    if (open !== mine) return;
    open = null;
    if (reply?.status === 401) {
      signedOut();
      return;
    }
    const answer = answerOf(reply);
    if (answer === null) set({ signal: "unknown", finding: false });
    else if (words !== "") set({ ...answer, found: words, finding: false, signal: "current" });
    else {
      const all = openedOlder ? { ...answer, rows: withOlder(answer.rows, state.all.rows), older: state.all.older } : answer;
      set({ ...all, all, found: "", finding: false, signal: "current" });
    }
    if (looking) poll = setTimeout(() => void check(), INBOX_POLL_MS);
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    check,
    /** Whether the list is being looked at: it asks at once, then every few seconds; put away, it stops. */
    look: (now: boolean) => {
      looking = now;
      if (now) void check();
      else stop();
    },
    /** Looks for a person or job once typing stops; with nothing typed, everything is back at once. */
    find: (text: string) => {
      const words = text.trim();
      if (words === wanted) return;
      wanted = words;
      // A list asked for with other words no longer counts.
      open?.abort();
      open = null;
      clearTimeout(pause);
      if (words === "") set({ rows: state.all.rows, older: state.all.older, found: "", finding: false });
      else set({ finding: true });
      pause = setTimeout(() => void check(), FIND_PAUSE_MS);
    },
    /** The answered ones before the last shown. False when they couldn't be read. */
    more: async (): Promise<boolean> => {
      const before = state.all.rows.filter(isAnswered).at(-1)?.last?.at;
      if (before === undefined || state.loadingOlder || state.signedOut) return true;
      set({ loadingOlder: true });
      const reply = await ask({ before }, new AbortController());
      if (reply?.status === 401) {
        signedOut();
        return false;
      }
      const answer = answerOf(reply);
      if (answer === null) {
        set({ loadingOlder: false });
        return false;
      }
      openedOlder = true;
      const there = new Set(state.all.rows.map((r) => r.id));
      const all = { ...state.all, rows: [...state.all.rows, ...answer.rows.filter((r) => !there.has(r.id))], older: answer.older };
      set({ loadingOlder: false, all, ...(state.found === "" ? { rows: all.rows, older: all.older } : {}) });
      return true;
    },
  };
}
