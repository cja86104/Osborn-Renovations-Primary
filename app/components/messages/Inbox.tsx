import { useEffect, useId, useRef, useState } from "react";
import { Form, Link, useLocation, useSubmit } from "react-router";
import { TapButton } from "~/components/ui/tap-button";
import type { InboxState, InboxWatch } from "~/lib/inbox-watch";
import { clockLabel, conversationPath, forOwnerLabel, INBOX_SHOWS, inboxCounts, inboxSections, peopleLine, titleOf, type InboxShow, type Named, type Viewer } from "~/lib/messages";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";
import { InboxLine, lineData } from "./InboxLine";

type Props = {
  state: InboxState;
  watch: InboxWatch;
  show: InboxShow;
  viewer: Viewer;
  owners: Named[];
  timeZone: string;
  /** Something is open beside it, whose name is the page's heading. */
  beside: boolean;
  className?: string;
};

/** The office's conversations: what needs an answer first (Phase 6A spec §6; locked mockups Main and InboxPhone). */
export function Inbox({ state, watch, show, viewer, owners, timeZone, beside, className }: Props) {
  const headingId = useId();
  const Heading = beside ? "h2" : "h1";
  const [olderFailed, setOlderFailed] = useState(false);
  const counts = inboxCounts(state.all.rows, viewer);
  const mine = forOwnerLabel(viewer, owners);
  const sections = inboxSections(state.rows, show, viewer, state.found !== "");
  const now = new Date(state.readAt);
  const suffix = show === "all" ? "" : `?show=${show}`;
  const nothing: Record<InboxShow, string> = {
    all: "Nobody has written yet. New messages show here.",
    "needs-answer": "Nothing needs an answer.",
    "for-me": `Nothing ${mine.replace(/^For/, "for")} right now.`,
    private: "You aren’t in a private channel.",
  };
  return (
    <section aria-labelledby={headingId} className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex flex-col gap-4 px-5 pt-5.5 pb-4 lg:px-6 lg:pt-6.5">
        <div className="flex items-center justify-between gap-3">
          <Heading id={headingId} className="m-0 font-heading text-4xl leading-[1.1] font-medium text-ink italic lg:text-[40px]">
            Messages
          </Heading>
          <Link to="/office/messages/new" className="message-cut flex min-h-[46px] shrink-0 items-center bg-accent px-4 text-[15px] font-semibold whitespace-nowrap text-accent-ink no-underline">
            New message
          </Link>
        </div>
        <FindBox watch={watch} />
        <ShowLinks show={show} counts={counts} mine={mine} />
        <ShowPicker key={show} show={show} counts={counts} mine={mine} />
        {/* One line that never leaves the page, so a change in it is read out. */}
        <div role="status" className="text-[15px] leading-normal text-ink empty:hidden">
          {state.signedOut ? (
            <>
              You’re signed out.{" "}
              <a href="" className="font-semibold text-accent underline underline-offset-4">
                Sign in again
              </a>{" "}
              to see new messages.
            </>
          ) : state.signal === "unknown" ? (
            `Can’t check for new messages. Last checked ${clockLabel(now, timeZone)}. We’ll keep trying.`
          ) : null}
        </div>
      </div>
      {sections.length === 0 && (
        <p className="m-0 border-t border-line-strong px-5 py-4 text-[15px] leading-normal text-ink-muted [overflow-wrap:anywhere] lg:px-6">{state.found === "" ? nothing[show] : `Nothing matches “${state.found}”.`}</p>
      )}
      {sections.map((s) => (
        <div key={s.title}>
          <h3 className={cn("hud m-0 border-t border-line-strong px-5 py-2.5 text-xs font-semibold lg:px-6 lg:text-[11px]", s.title === "Needs an answer" ? "text-accent" : "text-ink-muted")}>
            {s.title}
            {s.title === "Needs an answer" && <span className="lg:hidden"> · {s.rows.length}</span>}
          </h3>
          <ul aria-label={s.title} className="m-0 list-none p-0">
            {s.rows.map((row) => (
              <li key={row.id} className="border-t border-line">
                <InboxLine data={lineData(row, { to: `${conversationPath("office", row)}${suffix}`, title: titleOf(row, viewer), line: peopleLine(row, viewer), now, timeZone })} className="px-5 lg:px-6" />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {show === "private" && viewer.role === "owner" && (
        <div className="border-t border-line px-5 py-4 lg:px-6">
          <Link to="/office/messages/channel?show=private" className="message-cut flex min-h-12 items-center justify-center bg-accent px-4 text-[15px] font-semibold text-accent-ink no-underline">
            New private channel
          </Link>
        </div>
      )}
      {state.older && state.found !== "" && <p className="m-0 border-t border-line px-5 py-4 text-[15px] text-ink-muted lg:px-6">There are more than these. Type more of the name.</p>}
      {state.older && state.found === "" && show === "all" && (
        <div className="flex flex-col items-center gap-2 border-t border-line p-4">
          {olderFailed && (
            <p role="alert" className="m-0 text-center text-[15px] text-danger">
              Those didn’t load. Check your signal, then try again.
            </p>
          )}
          <TapButton
            className="min-h-12 border border-accent px-4 text-[15px] font-medium text-ink"
            disabled={state.loadingOlder}
            onClick={() => {
              void watch.more().then((ok) => {
                setOlderFailed(!ok);
              });
            }}
          >
            {state.loadingOlder ? "Loading…" : "Older conversations"}
          </TapButton>
        </div>
      )}
    </section>
  );
}

function FindBox({ watch }: { watch: InboxWatch }) {
  const running = usePageRunning();
  const id = useId();
  const [text, setText] = useState("");
  return (
    <div className="hidden flex-col lg:flex">
      <label htmlFor={id} className="sr-only">
        Find a person or job
      </label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        placeholder="Find a person or job"
        readOnly={!running}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          watch.find(event.target.value);
        }}
        className="min-h-[46px] w-full border border-line-strong bg-paper px-3 text-[15px] text-ink placeholder:text-ink-muted placeholder:opacity-100"
      />
    </div>
  );
}

type FilterProps = { show: InboxShow; counts: ReturnType<typeof inboxCounts>; mine: string };
const labelOf = (show: InboxShow, mine: string) => ({ all: "All", "needs-answer": "Needs an answer", "for-me": mine, private: "Private channels" })[show];
const countOf = (show: InboxShow, counts: FilterProps["counts"]) => (show === "needs-answer" || show === "for-me" ? counts[show] : null);

/** Buttons on a desktop. They keep whatever is open beside the list. */
function ShowLinks({ show, counts, mine }: FilterProps) {
  const { pathname, search } = useLocation();
  const address = (s: InboxShow) => {
    const query = new URLSearchParams(search);
    if (s === "all") query.delete("show");
    else query.set("show", s);
    return { pathname, search: query.toString() };
  };
  return (
    <nav aria-label="Show" className="hidden flex-wrap gap-1.5 lg:flex">
      {INBOX_SHOWS.map((s) => {
        const count = countOf(s, counts);
        return (
          <Link
            key={s}
            to={address(s)}
            preventScrollReset
            aria-current={show === s ? "true" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center border px-3 text-sm whitespace-nowrap no-underline",
              show === s ? "border-accent bg-accent font-semibold text-accent-ink" : "border-line font-medium text-ink hover:border-accent",
            )}
          >
            {labelOf(s, mine)}
            {count === null ? "" : ` ${String(count)}`}
          </Link>
        );
      })}
    </nav>
  );
}

/** One list on a phone. */
function ShowPicker({ show, counts, mine }: FilterProps) {
  const submit = useSubmit();
  const id = useId();
  const picker = useRef<HTMLSelectElement>(null);
  // A choice made before the page runs in the browser raises no change event here, so it is opened once it does.
  useEffect(() => {
    if (picker.current !== null && picker.current.value !== show) void submit(picker.current.form, { preventScrollReset: true });
  }, [show, submit]);
  return (
    <Form method="get" action="/office/messages" preventScrollReset className="flex flex-col gap-1.5 lg:hidden">
      <label htmlFor={id} className="text-[13px] text-ink-muted">
        Show
      </label>
      <select
        ref={picker}
        id={id}
        name="show"
        // The browser must not put back an earlier choice on a reload: it would be opened as if just chosen.
        autoComplete="off"
        defaultValue={show}
        onChange={(event) => {
          void submit(event.currentTarget.form, { preventScrollReset: true });
        }}
        className="min-h-12 border border-line-strong bg-paper px-3 text-base font-medium text-ink"
      >
        {INBOX_SHOWS.map((s) => {
          const count = countOf(s, counts);
          return (
            <option key={s} value={s}>
              {s === "all" ? "All conversations" : labelOf(s, mine)}
              {count === null ? "" : ` (${String(count)})`}
            </option>
          );
        })}
      </select>
      <noscript>
        <button type="submit" className="min-h-11 border border-line-strong px-3 text-ink">
          Show
        </button>
      </noscript>
    </Form>
  );
}
