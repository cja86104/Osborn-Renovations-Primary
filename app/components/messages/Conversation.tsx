import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { TapButton } from "~/components/ui/tap-button";
import { normalizePhone, telUrl } from "~/lib/leads";
import { ORG_ROLES, type AppRole } from "~/lib/auth/roles";
import { clockLabel, emailsOffWords, emptyWords, SEND_REFUSALS, whoSees, type Conversation as Page, type Message, type MessageTarget, type Viewer } from "~/lib/messages";
import { usePageRunning } from "~/lib/page-running";
import { useConversation } from "~/lib/use-conversation";
import { cn } from "~/lib/utils";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import type { Tone } from "./tone";

/** This close to the end of the page still counts as being there. */
const NEAR_END = 120;
/** Run by the browser as it reads the page the server sent, before anything is on the screen. */
const OPEN_AT_END = "window.scrollTo(0,document.documentElement.scrollHeight)";
const atEndNow = () => document.documentElement.scrollHeight - (window.scrollY + window.innerHeight) < NEAR_END;
// The server draws the page too, where there is nothing to measure.
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Props = {
  page: Page;
  /** Who it is for, while nobody has written yet. */
  target: MessageTarget | null;
  viewer: Viewer;
  tone: Tone;
  timeZone: string;
  /** When the server made this page (ISO), so the browser draws the same days. */
  readAt: string;
  phone: string | null;
  /** What is over it. For the office it takes the button that goes beside the name. */
  header: ReactNode | ((tools: ReactNode) => ReactNode);
  /** Where the list of conversations is; null when this is all there is. */
  back: string | null;
  draftKey: string;
  /** For the office: whether its newest message is already answered, so No reply needed has nothing to do. */
  answered?: (conversation: string, newest: Message) => boolean;
  /** Under the writing box: People, for the owner running a private channel. */
  under?: ReactNode;
};

/** Everything lines up with the writing box: a column of its own, or, beside the office's list, all there is. */
const COLUMN = "mx-auto w-full max-w-3xl lg:in-data-wide:max-w-none";
const EDGES = "px-4 lg:in-data-wide:px-8";

/**
 * A conversation: what was said, and the writing box under it (Phase 6A spec §7, §8; locked mockups CrewThread, Partner,
 * Homeowner and States). Give it a key that changes with the conversation. New messages come into view only when the
 * person was already at the end; otherwise a button says so, and nothing under their eyes or thumbs moves.
 */
export function Conversation({ page: first, target, viewer, tone, timeZone, readAt, phone, header: over, back, draftKey, answered, under }: Props) {
  const { state, watch } = useConversation(first, target);
  const { page, signal, checkedAt, gone, signedOut } = state;
  const running = usePageRunning();
  const [atEnd, setAtEnd] = useState(true);
  const [news, setNews] = useState(false);
  const [sending, setSending] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const was = useRef<{ top: number; first: number | undefined; last: number | undefined } | null>(null);

  const toEnd = useCallback(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  }, []);

  // Opens at the newest message. Coming from inside the app, that is after the router has put the page where it puts every
  // new one. A page the server sent is already there (OPEN_AT_END below): moving it as its code starts running would slide
  // it under a finger that is already down, and the tap would be lost (1 Jan 2027).
  const [fromServer] = useState(!running);
  const openAtEnd = first.messages.length > 0;
  useEffect(() => {
    if (fromServer || !openAtEnd) return;
    const frame = window.requestAnimationFrame(toEnd);
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [fromServer, openAtEnd, toEnd]);

  useEffect(() => {
    const scrolled = () => {
      const now = atEndNow();
      setAtEnd(now);
      if (now) setNews(false);
    };
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      window.removeEventListener("scroll", scrolled);
    };
  }, []);

  useEffect(() => {
    watch.read(atEnd);
  }, [watch, atEnd]);

  // What was added above the writing box moves the page by as much, so the box stays where it was under the thumb. When
  // they have scrolled up, only older messages (added above what they are reading) move it.
  const firstSeq = page.messages[0]?.seq;
  const lastSeq = page.messages.at(-1)?.seq;
  useBeforePaint(() => {
    const top = (end.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    const before = was.current;
    was.current = { top, first: firstSeq, last: lastSeq };
    if (before === null || top === before.top) return;
    const olderAdded = before.first !== undefined && firstSeq !== undefined && firstSeq < before.first;
    if (atEnd || olderAdded) window.scrollBy(0, top - before.top);
    else if (lastSeq !== before.last) setNews(true);
  });

  // No reply needed: the newest message came from outside, and nobody has answered it or said this.
  const office = (ORG_ROLES as readonly AppRole[]).includes(viewer.role);
  const [cleared, setCleared] = useState({ to: 0, busy: false, refusal: null as string | null });
  const newest = page.messages.filter((m) => !m.unsent).at(-1);
  const waits = answered !== undefined && page.kind !== "private" && page.id !== null && newest !== undefined && !newest.fromOffice && newest.seq > cleared.to && !answered(page.id, newest);
  const noReply = (className: string) =>
    waits && (
      <TapButton
        className={cn("min-h-[46px] shrink-0 border border-line-strong px-4 text-[15px] font-medium text-ink hover:border-accent", className)}
        disabled={cleared.busy}
        onClick={() => {
          setCleared((c) => ({ ...c, busy: true, refusal: null }));
          void watch.answered(newest.seq).then((refusal) => {
            setCleared((c) => ({ to: refusal === null ? newest.seq : c.to, busy: false, refusal }));
          });
        }}
      >
        No reply needed
      </TapButton>
    );
  const header = typeof over === "function" ? over(noReply("hidden lg:block")) : over;

  const now = new Date(Math.max(Date.parse(readAt), checkedAt));
  const call = phone === null ? null : telUrl(normalizePhone(phone) ?? phone.replace(/\D/g, ""));

  if (gone) {
    return (
      <div data-fills="" className="flex flex-1 flex-col">
        {header}
        <Notice>
          <p className="m-0">
            {SEND_REFUSALS.gone} {office ? "Ask an owner if that’s a mistake." : call === null ? "Ask the office if that’s a mistake." : <><a href={call} className="font-semibold text-ink underline decoration-accent underline-offset-4">Call the office</a> if that’s a mistake.</>}
          </p>
          {back !== null && <BackToMessages to={back} />}
        </Notice>
      </div>
    );
  }

  return (
    <div data-fills="" className="flex min-w-0 flex-1 flex-col [overflow-anchor:none]">
      {header}
      <div className={cn("flex flex-1 flex-col gap-4.5 py-5", COLUMN, EDGES)}>
        {page.older && (
          <TapButton
            className="min-h-12 self-center border border-accent px-4 text-[15px] font-medium text-ink"
            disabled={state.loadingOlder}
            onClick={() => {
              void watch.older().then((ok) => {
                setOlderFailed(!ok);
              });
            }}
          >
            {state.loadingOlder ? "Loading…" : "Earlier messages"}
          </TapButton>
        )}
        {olderFailed && (
          <p role="alert" className="m-0 text-center text-[15px] text-danger">
            Those didn’t load. Check your signal, then try again.
          </p>
        )}
        {page.messages.length === 0 && (
          <div className="panel-cut flex flex-col gap-3 border border-line-strong bg-surface p-4.5 in-data-[theme=daylight]:border-accent">
            <h2 className="m-0 font-heading text-[21px] leading-[1.15] font-semibold text-ink">Nothing here yet</h2>
            <p className="m-0 text-[15px] leading-normal text-ink">{office ? whoSees(page) : emptyWords(page)}</p>
          </div>
        )}
        <MessageList messages={page.messages} pageAt={state.pageAt} now={now} timeZone={timeZone} tone={tone} label="Messages" changes={watch} office={office} oneSide={office && page.kind !== "private"} />
        {noReply("self-center lg:hidden")}
        {cleared.refusal !== null && (
          <p role="alert" className="m-0 text-center text-[15px] text-danger">
            {cleared.refusal}
          </p>
        )}
      </div>
      {news && (
        <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-20 flex h-0 items-end justify-center lg:bottom-64">
          <TapButton className="min-h-12 border border-accent bg-accent px-5 text-base font-semibold text-accent-ink in-data-[theme=daylight]:border-brand in-data-[theme=daylight]:bg-brand in-data-[theme=daylight]:text-brand-ink" onClick={toEnd}>
            New messages
          </TapButton>
        </div>
      )}
      <div ref={end} />
      <div className={cn("bg-paper lg:sticky lg:z-10", COLUMN, tone === "dark" ? "lg:bottom-3" : "lg:bottom-0")}>
        {/* One line that never leaves the page, so a change in it is read out. */}
        <div role="status" className={cn(signal === "unknown" || signedOut ? "px-4 pb-3.5" : "")}>
          {signedOut ? (
            <StatusPanel title="You’re signed out">
              <a href="" className="font-semibold text-ink underline decoration-accent underline-offset-4">
                Sign in again
              </a>{" "}
              to see new messages. What you wrote stays here.
            </StatusPanel>
          ) : signal === "unknown" ? (
            <StatusPanel title="Can’t check for new messages">Last checked {clockLabel(new Date(checkedAt), timeZone)}. We’ll keep trying.</StatusPanel>
          ) : (
            sending && <span className="sr-only">Sending</span>
          )}
        </div>
        {page.homeownerEmailsOff && page.canWrite && (
          <div className={cn("pb-3.5", EDGES)}>
            <div className="panel-cut flex flex-col items-start gap-1 border border-line-strong bg-surface p-4 text-[15px] leading-normal text-ink">
              <p className="m-0">{emailsOffWords(page)}</p>
              {viewer.role === "owner" && (
                <Link to="/office/settings/leads" className="inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-4">
                  Open the switch in Settings
                </Link>
              )}
            </div>
          </div>
        )}
        {page.canWrite ? (
          <Composer
            page={page}
            viewer={viewer}
            tone={tone}
            draftKey={draftKey}
            onSending={setSending}
            send={async (draft) => {
              const result = await watch.send(draft);
              if (result.kind === "sent" || result.kind === "earlier") window.requestAnimationFrame(toEnd);
              return result;
            }}
          />
        ) : (
          <p className="m-0 border-t border-line-strong px-4 py-4 text-[15px] leading-normal text-ink in-data-[theme=daylight]:border-line/25">{page.closed ? SEND_REFUSALS.closed : SEND_REFUSALS.nobody}</p>
        )}
        {under !== undefined && <div className={cn("pb-4 lg:in-data-wide:pb-6", EDGES)}>{under}</div>}
      </div>
      {!running && openAtEnd && <script dangerouslySetInnerHTML={{ __html: OPEN_AT_END }} />}
    </div>
  );
}

function StatusPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="panel-cut flex flex-col gap-1 border border-line-strong bg-surface p-4 in-data-[theme=daylight]:border-accent">
      <span className="text-base font-semibold text-accent in-data-[theme=daylight]:text-ink">{title}</span>
      <span className="text-[15px] leading-normal text-ink">{children}</span>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-5">
      <section className="panel-cut flex flex-col items-start gap-3.5 border border-line-strong bg-surface p-4.5 text-[15px] leading-normal text-ink in-data-[theme=daylight]:border-accent">{children}</section>
    </div>
  );
}

/** For the office. The same whether it never was, or is a private channel they aren't in: nothing may hint at which. */
export function NoSuchConversation({ back }: { back: string }) {
  return (
    <div className="flex flex-1 flex-col">
      <ConversationHeader title="Messages" line={null} back={back} tone="dark" />
      <Notice>
        <p className="m-0">This conversation isn’t here. If you followed a link to it, it may have been deleted.</p>
        <BackToMessages to={back} />
      </Notice>
    </div>
  );
}

export function BackToMessages({ to }: { to: string }) {
  return (
    <Link to={to} className="inline-flex min-h-12 items-center border border-accent px-4 text-[15px] font-medium text-ink no-underline">
      Back to Messages
    </Link>
  );
}

export function BackLink({ to, className, label = "Back to Messages" }: { to: string; className?: string; label?: string }) {
  return (
    <Link to={to} aria-label={label} className={cn("flex size-12 shrink-0 items-center justify-center border border-accent text-accent in-data-[theme=daylight]:text-ink", className)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-5.5">
        <path d="M14.5 5 8 12l6.5 7" />
      </svg>
    </Link>
  );
}

/**
 * The bar over a conversation opened from the list: back, its name, and who is in it. It stays at the top, since a
 * conversation opens at its newest message. On a phone the company's bar scrolls away to make room (`data-conversation`
 * in the shells); what shows through beside the phone's camera is covered.
 */
export function ConversationHeader({ title, line, back, tone, tools, locked = false }: { title: string; line: ReactNode; back: string; tone: Tone; tools?: ReactNode; /** A private channel. */ locked?: boolean }) {
  return (
    <div
      data-conversation=""
      className={cn(
        "sticky top-[env(safe-area-inset-top)] z-20 border-b border-line-strong bg-paper py-3 before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-paper in-data-[theme=daylight]:border-line/25 lg:top-(--conversation-top) lg:before:hidden lg:in-data-wide:py-5",
        EDGES,
      )}
    >
      <div className={cn("flex items-center gap-3", COLUMN)}>
        {/* Beside the office's list on a desktop there is nothing to go back to. */}
        <BackLink to={back} className="lg:in-data-wide:hidden" />
        {locked && (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-5.5 shrink-0 text-accent">
            <path d="M5.5 11h13v9h-13zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
          </svg>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className={cn("m-0 font-heading leading-[1.15] text-ink [overflow-wrap:anywhere]", tone === "daylight" ? "text-[28px] font-bold" : "text-[23px] font-semibold lg:in-data-wide:text-[28px]")}>{title}</h1>
          {line !== null && <p className={cn("m-0 text-ink-muted", tone === "daylight" ? "text-[15px]" : "text-[13px] lg:in-data-wide:text-sm")}>{line}</p>}
        </div>
        {tools}
      </div>
    </div>
  );
}
