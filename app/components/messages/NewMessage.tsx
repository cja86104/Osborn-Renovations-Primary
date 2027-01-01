import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "~/components/ui/button";
import { conversationPath, targetWords, whoSees, type ConversationHead, type Named, type Recipients } from "~/lib/messages";
import { usePageRunning } from "~/lib/page-running";
import { BackLink } from "./Conversation";

const FIND_PAUSE_MS = 300;
const BOX = "message-cut flex flex-col gap-3.5 border border-line-strong bg-surface p-4.5";
const ROW = "flex min-h-14 flex-col justify-center border border-line px-3.5 py-2 text-ink no-underline hover:border-accent hover:bg-(--cc-raised)";

function recipientsIn(body: unknown): Recipients | null {
  return typeof body === "object" && body !== null && "jobs" in body && "crew" in body && Array.isArray(body.jobs) && Array.isArray(body.crew) ? (body as Recipients) : null;
}

/** A new message, step 1: which job, or which crew person (locked mockup Office). */
export function NewMessage({ first }: { first: Recipients }) {
  const running = usePageRunning();
  const id = useId();
  const [text, setText] = useState("");
  const [shown, setShown] = useState({ found: "", recipients: first });
  const [failed, setFailed] = useState(false);
  const asked = useRef("");
  const words = text.trim();
  useEffect(() => {
    if (words === asked.current) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        let found: Recipients | null = null;
        try {
          const response = await fetch(`/api/messages/recipients?${new URLSearchParams({ find: words }).toString()}`, { cache: "no-store", signal: stop.signal });
          found = recipientsIn(await response.json());
        } catch {
          // No signal: what is listed stays, and it says so.
        }
        if (stop.signal.aborted) return;
        setFailed(found === null);
        if (found === null) return;
        asked.current = words;
        setShown({ found: words, recipients: found });
      })();
    }, FIND_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [words]);
  const { jobs, crew } = shown.recipients;
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-5 lg:px-8 lg:py-6.5">
      <section aria-labelledby={`${id}-title`} className={BOX}>
        <div className="flex items-center gap-3">
          <BackLink to="/office/messages" className="lg:hidden" />
          <h1 id={`${id}-title`} className="m-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink">
            New message
          </h1>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className="text-sm text-ink-muted">
            Find a job or a crew member
          </label>
          <input
            id={id}
            type="text"
            autoComplete="off"
            readOnly={!running}
            value={text}
            maxLength={120}
            onChange={(event) => {
              setText(event.target.value);
              setFailed(false);
            }}
            className="min-h-12 w-full border border-line-strong bg-paper px-3 text-base font-medium text-ink"
          />
        </div>
        <div role="status" className="text-[15px] text-ink empty:hidden">
          {failed ? "That couldn’t be looked up. Check your signal, then type it again." : shown.found !== "" && jobs.length + crew.length === 0 ? `Nothing matches “${shown.found}”.` : null}
        </div>
        {jobs.length > 0 && (
          <ul aria-label="Jobs" className="m-0 flex list-none flex-col gap-2 p-0">
            {jobs.map((j) => (
              <li key={j.id}>
                <Link to={`/office/messages/new?job=${j.id}`} className={ROW}>
                  <span className="text-base font-semibold [overflow-wrap:anywhere]">{j.name}</span>
                  <span className="text-sm text-ink-muted [overflow-wrap:anywhere]">{j.line}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {crew.length > 0 && (
          <>
            <p className="m-0 text-[15px] leading-normal text-ink-muted">{jobs.length > 0 ? "Or pick a crew member to write to them directly." : "Pick a crew member to write to them directly."}</p>
            <ul aria-label="Crew" className="m-0 flex list-none flex-col gap-2 p-0">
              {crew.map((p) => (
                <li key={p.id}>
                  <Link to={`/office/messages/new?kind=direct&person=${p.id}`} className={ROW}>
                    <span className="text-base font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                    <span className="text-sm text-ink-muted">Crew</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/** Step 2: who on that job. It says who will see it before anything is written. */
export function NewMessageOnJob({ job, targets }: { job: Named; targets: ConversationHead[] }) {
  const running = usePageRunning();
  const navigate = useNavigate();
  const id = useId();
  const [picked, setPicked] = useState<number | null>(targets.length === 1 ? 0 : null);
  const [missing, setMissing] = useState(false);
  const target = picked === null ? undefined : targets[picked];
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-5 lg:px-8 lg:py-6.5">
      <section aria-labelledby={`${id}-title`} className={BOX}>
        <h1 id={`${id}-title`} className="m-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink [overflow-wrap:anywhere]">
          {job.name}
        </h1>
        {targets.length === 0 ? (
          <p className="m-0 text-[15px] leading-normal text-ink">
            Nobody on this job can be written to yet.{" "}
            <Link to={`/office/jobs/${job.id}`} className="font-semibold text-accent underline underline-offset-4">
              Add someone to the job
            </Link>{" "}
            first.
          </p>
        ) : (
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="p-0 pb-2 text-sm text-ink-muted">Who is it for?</legend>
            <div className="flex flex-col gap-2">
              {targets.map((t, i) => {
                const words = targetWords(t);
                return (
                  <label key={`${t.kind}:${t.company?.id ?? ""}`} className="flex min-h-[58px] items-center gap-3 border border-line px-3.5 py-2 has-checked:border-accent has-checked:bg-(--cc-raised)">
                    <input
                      type="radio"
                      name={`${id}-who`}
                      disabled={!running}
                      checked={picked === i}
                      onChange={() => {
                        setPicked(i);
                        setMissing(false);
                      }}
                      className="size-5 shrink-0 accent-accent"
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-base font-semibold text-ink [overflow-wrap:anywhere]">{words.title}</span>
                      <span className="text-sm text-ink-muted [overflow-wrap:anywhere]">{words.line}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        <div role="status" className="text-[15px] leading-normal text-ink empty:hidden">
          {target !== undefined ? whoSees(target) : missing ? "Pick who it’s for first." : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Link to="/office/messages/new" className="flex min-h-12 items-center justify-center border border-line-strong px-4 text-[15px] font-medium text-ink no-underline hover:border-accent">
            Back
          </Link>
          {targets.length > 0 && (
            <Button
              variant="accent"
              className="message-cut h-auto min-h-12 rounded-none font-semibold"
              onClick={() => {
                if (target === undefined) setMissing(true);
                else void navigate(conversationPath("office", target));
              }}
            >
              Write message
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
