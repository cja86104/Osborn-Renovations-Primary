/**
 * An open conversation's own behavior (Phase 6A spec §8), browser-safe and without React: it asks the server itself
 * every few seconds while it is looked at, sends, edits, unsends and marks read. Nothing goes through the router: with
 * no signal a router reload would replace the whole page, and what was typed with it.
 */
import type { Conversation, Message, MessageTarget } from "~/lib/messages";

/** Between one answer and the next question. */
export const POLL_MS = 5_000;
/** How long an answer may take: with the pause before it, never past FRESH_MS. */
export const WAIT_MS = 10_000;
/** An answer this old is no longer shown as current. */
export const FRESH_MS = 15_000;
/** Saving may take longer: giving up doesn't undo it, and sending again is safe. */
const SAVE_MS = 20_000;

const NOT_THROUGH = "That didn’t go through. Check your signal, then try again.";

export type Reply = { status: number; body: unknown } | null;
export type WatchPorts = {
  /** Null when nothing readable came back. */
  ask(path: string, init: { body?: unknown; signal: AbortSignal }): Promise<Reply>;
  now(): number;
  /** Something was marked read: the New tags can be checked. */
  told(): void;
};
export type WatchState = {
  page: Conversation;
  /** When `page` came, which its seconds left count from. */
  pageAt: number;
  signal: "current" | "unknown";
  /** The last good answer. */
  checkedAt: number;
  gone: boolean;
  signedOut: boolean;
  loadingOlder: boolean;
};
export type Draft = { id: string; body: string; files: string[]; forOwner: string | null };
/** `earlier`: an earlier try had got through with other words, and those are what was sent. */
export type SendResult = { kind: "sent" } | { kind: "earlier" } | { kind: "failed" } | { kind: "signed-out" } | { kind: "refused"; message: string };

const settled = (messages: readonly Message[]): Message[] => messages.map((m) => (m.secondsLeft === 0 ? m : { ...m, secondsLeft: 0 }));

/** The latest messages over what is shown: older ones someone opened stay, unless some in between were missed. */
export function mergeLatest(shown: Conversation, latest: Conversation): Conversation {
  if (latest.version < shown.version) return shown;
  const first = latest.messages[0]?.seq;
  if (first === undefined) return latest;
  const above = shown.messages.filter((m) => m.seq < first);
  if (above.length === 0 || above.at(-1)?.seq !== first - 1) return latest;
  return { ...latest, older: shown.older, messages: [...settled(above), ...latest.messages] };
}

/** Older messages above what is shown. */
export function mergeOlder(shown: Conversation, older: Conversation): Conversation {
  const first = shown.messages[0]?.seq ?? Infinity;
  return { ...shown, older: older.older, messages: [...settled(older.messages.filter((m) => m.seq < first)), ...shown.messages] };
}

export function secondsLeftAt(m: Pick<Message, "secondsLeft">, pageAt: number, now: number): number {
  return Math.max(0, m.secondsLeft - Math.floor((now - pageAt) / 1000));
}

const field = (body: unknown, key: string): unknown => (typeof body === "object" && body !== null && key in body ? (body as Record<string, unknown>)[key] : undefined);

/** The server's own page (shaped there), checked only for being one. */
function pageOf(body: unknown): Conversation | null {
  const page = field(body, "page");
  return field(body, "kind") === "page" && typeof field(page, "version") === "number" && Array.isArray(field(page, "messages")) ? (page as Conversation) : null;
}

export type ConversationWatch = ReturnType<typeof createConversationWatch>;

/** `target`: who it is for, while it has no id because nobody has written yet. */
export function createConversationWatch(first: Conversation, target: MessageTarget | null, ports: WatchPorts) {
  let state: WatchState = { page: first, pageAt: ports.now(), signal: "current", checkedAt: ports.now(), gone: false, signedOut: false, loadingOlder: false };
  const listeners = new Set<() => void>();
  let looking = false;
  let reading = false;
  let marked = 0;
  let marking = false;
  let open: AbortController | null = null;
  let poll: ReturnType<typeof setTimeout> | undefined;
  let stale: ReturnType<typeof setTimeout> | undefined;

  const set = (change: Partial<WatchState>) => {
    state = { ...state, ...change };
    for (const tell of listeners) tell();
  };
  const ended = () => state.gone || state.signedOut;

  async function ask(path: string, body?: unknown): Promise<Reply> {
    const limit = new AbortController();
    const timer = setTimeout(() => {
      limit.abort();
    }, SAVE_MS);
    const reply = await ports.ask(path, { ...(body === undefined ? {} : { body }), signal: limit.signal });
    clearTimeout(timer);
    if (reply?.status === 401) finish({ signedOut: true });
    return reply;
  }

  function finish(change: Partial<WatchState>) {
    stop();
    set(change);
  }
  function stop() {
    clearTimeout(poll);
    clearTimeout(stale);
    open?.abort();
    open = null;
  }

  function answered(change: Partial<WatchState>) {
    clearTimeout(stale);
    if (looking) {
      stale = setTimeout(() => {
        set({ signal: "unknown" });
      }, FRESH_MS);
    }
    set({ signal: "current", checkedAt: ports.now(), ...change });
  }

  function address(query: Record<string, string>): string {
    const { id } = state.page;
    const about: Record<string, string> = id === null && target !== null && "kind" in target ? { ...target } : {};
    return `/api/messages/${id ?? "new"}?${new URLSearchParams({ ...about, ...query }).toString()}`;
  }

  /** Asks what is there now. A question still open gives way to this one, and its answer no longer counts. */
  async function check(): Promise<void> {
    if (ended()) return;
    clearTimeout(poll);
    open?.abort();
    const mine = new AbortController();
    open = mine;
    const limit = setTimeout(() => {
      mine.abort();
    }, WAIT_MS);
    const reply = await ports.ask(address({ known: String(state.page.version) }), { signal: mine.signal });
    clearTimeout(limit);
    if (open !== mine) return;
    open = null;
    const page = pageOf(reply?.body);
    if (reply?.status === 401) {
      finish({ signedOut: true });
      return;
    }
    if (field(reply?.body, "kind") === "gone") {
      finish({ gone: true });
      return;
    }
    if (page !== null) answered({ page: mergeLatest(state.page, page), pageAt: ports.now() });
    else if (field(reply?.body, "kind") === "same") answered({});
    else set({ signal: "unknown" });
    void mark();
    if (looking) poll = setTimeout(() => void check(), POLL_MS);
  }

  /** Marks what is on the screen as read, while someone is at the end of it. */
  async function mark(): Promise<void> {
    const last = state.page.messages.at(-1)?.seq ?? 0;
    if (!looking || !reading || marking || ended() || last <= marked || state.page.id === null) return;
    marking = true;
    const reply = await ask(`/api/messages/${state.page.id}`, { intent: "read", seq: last });
    marking = false;
    if (field(reply?.body, "ok") !== true) return;
    marked = last;
    ports.told();
    void mark();
  }

  /** What to say about a change, or null when it was made. */
  async function change(body: Record<string, unknown>): Promise<string | null> {
    const reply = await ask(`/api/messages/${state.page.id ?? "new"}`, body);
    const ok = field(reply?.body, "ok");
    if (ok === true) {
      await check();
      return null;
    }
    if (ok !== false) return NOT_THROUGH;
    if (field(reply?.body, "reason") === "gone") finish({ gone: true });
    const message = field(reply?.body, "message");
    return typeof message === "string" ? message : NOT_THROUGH;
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
    stop,
    /** Whether the screen is being looked at: it asks at once, then every few seconds; put away, it stops. */
    look: (now: boolean) => {
      looking = now;
      if (!now) {
        stop();
        return;
      }
      if (ended()) return;
      clearTimeout(stale);
      stale = setTimeout(() => {
        set({ signal: "unknown" });
      }, FRESH_MS);
      void check();
    },
    /** Whether the newest message is on the screen, rather than scrolled past. */
    read: (now: boolean) => {
      reading = now;
      if (now) void mark();
    },
    /**
     * Sends a draft. Its id stays the same until it is known to be saved, so trying again after a lost answer is the same
     * message; when an earlier try had got through with other words, it says so and nothing typed is dropped.
     */
    send: async (draft: Draft): Promise<SendResult> => {
      const to: MessageTarget | null = state.page.id === null ? target : { conversation: state.page.id };
      const reply = await ask("/api/messages/send", { ...draft, to });
      if (reply?.status === 401) return { kind: "signed-out" };
      const ok = field(reply?.body, "ok");
      if (ok === false) {
        if (field(reply?.body, "reason") === "gone") finish({ gone: true });
        const message = field(reply?.body, "message");
        return typeof message === "string" ? { kind: "refused", message } : { kind: "failed" };
      }
      const conversation = field(reply?.body, "conversation");
      if (ok !== true || typeof conversation !== "string") return { kind: "failed" };
      if (state.page.id === null) set({ page: { ...state.page, id: conversation } });
      await check();
      const kept = state.page.messages.find((m) => m.id === draft.id);
      const asSent = kept === undefined || kept.unsent || kept.edited || (kept.body ?? "") === draft.body.replace(/\r\n/g, "\n").trim();
      return asSent ? { kind: "sent" } : { kind: "earlier" };
    },
    edit: (id: string, body: string) => change({ intent: "edit", id, body }),
    unsend: (id: string) => change({ intent: "unsend", id }),
    /** No reply needed, up to this message. What to say, or null when it was saved. */
    answered: async (seq: number): Promise<string | null> => {
      const refusal = await change({ intent: "answered", seq });
      if (refusal === null) ports.told();
      return refusal;
    },
    /** The messages before the first one shown. False when they couldn't be read. */
    older: async (): Promise<boolean> => {
      const before = state.page.messages[0]?.seq;
      if (before === undefined || state.loadingOlder || state.page.id === null) return true;
      set({ loadingOlder: true });
      const reply = await ask(`/api/messages/${state.page.id}?before=${String(before)}`);
      const page = pageOf(reply?.body);
      set({ loadingOlder: false, ...(page === null ? {} : { page: mergeOlder(state.page, page) }) });
      if (field(reply?.body, "kind") === "gone") finish({ gone: true });
      return page !== null;
    },
  };
}
