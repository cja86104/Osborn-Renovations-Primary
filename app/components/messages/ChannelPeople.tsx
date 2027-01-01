import { type ReactNode, useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { TapButton } from "~/components/ui/tap-button";
import { firstName, SEND_REFUSALS, type ChangeAnswer, type ChannelPerson } from "~/lib/messages";
import { tellMessagesRead } from "~/lib/use-unread-messages";
import { placeOf, type Pickable } from "./ChannelForm";
import { BackLink } from "./Conversation";

type Step = { at: "list" } | { at: "pick" } | { at: "add"; person: Pickable } | { at: "leave" } | { at: "close" };

const QUIET = "min-h-12 border border-line-strong px-4 text-[15px] font-medium text-ink hover:border-accent";
const MAIN = "message-cut min-h-12 bg-accent px-4 text-[15px] font-semibold text-accent-ink";

/** Who is in a private channel, for the owner running it (locked mockup Channels). Give it a key that changes with the channel. */
export function ChannelPeople({ name, closed, people, others, me, back }: { name: string; closed: boolean; people: ChannelPerson[]; others: Pickable[]; me: string; back: string }) {
  const fetcher = useFetcher<ChangeAnswer>();
  const [step, setStep] = useState<Step>({ at: "list" });
  const busy = fetcher.state !== "idle";
  const answer = fetcher.data;
  const refusal = !busy && answer?.ok === false ? answer.message : null;
  // Done: back to the list of people, and the inbox beside it is told.
  useEffect(() => {
    if (fetcher.state !== "idle" || fetcher.data?.ok !== true) return;
    setStep({ at: "list" });
    tellMessagesRead();
  }, [fetcher.state, fetcher.data]);
  const post = (fields: Record<string, string>) => {
    void fetcher.submit(fields, { method: "post" });
  };
  const list = () => {
    setStep({ at: "list" });
  };

  if (step.at === "add") {
    return (
      <Ask title={`Add ${step.person.name}?`} action={`Add ${firstName(step.person.name)}`} busy={busy} refusal={refusal} onCancel={list} onYes={() => { post({ intent: "add", person: step.person.id }); }}>
        They will see everything already in this channel.
      </Ask>
    );
  }
  if (step.at === "leave") {
    return (
      <Ask title={`Leave ${name}?`} action="Leave channel" busy={busy} refusal={refusal} onCancel={list} onYes={() => { post({ intent: "remove", person: me }); }}>
        You won’t be able to open it again unless another owner adds you.
      </Ask>
    );
  }
  if (step.at === "close") {
    return (
      <Ask title={`Close ${name}?`} action="Close channel" busy={busy} refusal={refusal} onCancel={list} onYes={() => { post({ intent: "close" }); }}>
        Everyone in it can still read it, but nobody can write in it. This can’t be undone.
      </Ask>
    );
  }
  if (step.at === "pick") {
    return (
      <Box>
        <h1 className="m-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink">Add someone</h1>
        {others.length === 0 && <p className="m-0 text-[15px] text-ink">Everyone who can sign in is already in it.</p>}
        <ul aria-label="Who to add" className="m-0 flex list-none flex-col gap-2 p-0">
          {others.map((p) => (
            <li key={p.id}>
              <TapButton className="flex min-h-14 w-full items-center justify-between gap-3 border border-line px-3.5 py-2 text-left text-ink hover:border-accent" onClick={() => { setStep({ at: "add", person: p }); }}>
                <span className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                <span className="text-right text-sm text-ink-muted [overflow-wrap:anywhere]">{placeOf(p)}</span>
              </TapButton>
            </li>
          ))}
        </ul>
        <TapButton className={QUIET} onClick={list}>
          Cancel
        </TapButton>
      </Box>
    );
  }
  return (
    <Box>
      <div className="flex items-center gap-3">
        <BackLink to={back} label={`Back to ${name}`} />
        <h1 className="m-0 min-w-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink [overflow-wrap:anywhere]">People in {name}</h1>
      </div>
      {closed && <p className="m-0 text-[15px] leading-normal text-ink">{SEND_REFUSALS.closed}</p>}
      <ul aria-label="People" className="m-0 list-none p-0">
        {people.map((p) => (
          <li key={p.id} className="flex min-h-14 items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
            <span className="flex min-w-0 flex-col">
              <span className="text-base font-semibold text-ink [overflow-wrap:anywhere]">{p.id === me ? "You" : p.name}</span>
              <span className="text-sm text-ink-muted [overflow-wrap:anywhere]">
                {placeOf(p)}
                {!p.active && " · can’t sign in"}
              </span>
            </span>
            {!p.removable ? (
              <span className="max-w-40 text-right text-sm text-ink-muted">A channel always keeps an owner</span>
            ) : p.id === me ? (
              <TapButton className={QUIET} disabled={busy} onClick={() => { setStep({ at: "leave" }); }}>
                Leave
              </TapButton>
            ) : (
              <TapButton className={QUIET} disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => { post({ intent: "remove", person: p.id }); }}>
                Remove
              </TapButton>
            )}
          </li>
        ))}
      </ul>
      {refusal !== null && <Refusal text={refusal} />}
      {!closed && (
        <div className="flex flex-col gap-2">
          <TapButton className={QUIET} disabled={busy} onClick={() => { setStep({ at: "pick" }); }}>
            Add someone
          </TapButton>
          <TapButton className="min-h-12 px-4 text-[15px] font-medium text-danger underline underline-offset-4" disabled={busy} onClick={() => { setStep({ at: "close" }); }}>
            Close this channel
          </TapButton>
        </div>
      )}
    </Box>
  );
}

const Box = ({ children }: { children: ReactNode }) => <section className="message-cut flex flex-col gap-4 border border-line-strong bg-surface p-4.5">{children}</section>;

const Refusal = ({ text }: { text: string }) => (
  <p role="alert" className="m-0 text-[15px] leading-normal text-danger">
    {text}
  </p>
);

/** One change that someone should be sure of, in the place of the list. */
function Ask({ title, action, busy, refusal, onCancel, onYes, children }: { title: string; action: string; busy: boolean; refusal: string | null; onCancel: () => void; onYes: () => void; children: ReactNode }) {
  return (
    <Box>
      <h1 className="m-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink [overflow-wrap:anywhere]">{title}</h1>
      <p className="m-0 text-[15px] leading-normal text-ink">{children}</p>
      {refusal !== null && <Refusal text={refusal} />}
      <div className="grid grid-cols-2 gap-2">
        <TapButton className={QUIET} disabled={busy} onClick={onCancel}>
          Cancel
        </TapButton>
        <TapButton className={MAIN} disabled={busy} onClick={onYes}>
          {action}
        </TapButton>
      </div>
    </Box>
  );
}
