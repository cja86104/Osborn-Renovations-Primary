import { Form, Link } from "react-router";
import { roleLabel, type AppRole } from "~/lib/auth/roles";
import type { Named } from "~/lib/messages";

export type Pickable = Named & { role: AppRole; company: string | null };

/** A channel has people from everywhere in it: a trade partner is named by company, everyone else by what they do. */
export const placeOf = (p: Pick<Pickable, "role" | "company">) => p.company ?? roleLabel(p.role);

/** A new private channel (locked mockup Channels). The browser holds what is picked, so it works before the page's code runs. */
export function ChannelForm({ people, busy, error, back }: { people: Pickable[]; busy: boolean; error: string | null; back: string }) {
  return (
    <Form method="post" className="message-cut flex flex-col gap-4 border border-line-strong bg-surface p-4.5">
      <h1 className="m-0 font-heading text-[23px] leading-[1.15] font-semibold text-ink">New private channel</h1>
      <p className="m-0 text-[15px] leading-normal text-ink">Only the people you pick can see it, or know it’s there. Office staff can’t, unless you pick them.</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="channel-name" className="text-sm text-ink-muted">
          Name
        </label>
        <input id="channel-name" name="name" type="text" autoComplete="off" className="min-h-12 w-full border border-line-strong bg-paper px-3 text-base font-medium text-ink" />
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="p-0 pb-2 text-sm text-ink-muted">Who’s in it, besides you</legend>
        {people.length === 0 ? (
          <p className="m-0 text-[15px] text-ink-muted">There is nobody else to pick yet.</p>
        ) : (
          <div className="flex flex-col">
            {people.map((p) => (
              <label key={p.id} className="flex min-h-13 items-center gap-3 border-t border-line py-2 first:border-t-0">
                <input type="checkbox" name="people" value={p.id} autoComplete="off" className="size-5 shrink-0 accent-accent" />
                <span className="min-w-0 flex-1 text-base font-medium text-ink [overflow-wrap:anywhere]">{p.name}</span>
                <span className="text-right text-sm text-ink-muted [overflow-wrap:anywhere]">{placeOf(p)}</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      {error !== null && (
        <p role="alert" className="m-0 text-[15px] leading-normal text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Link to={back} className="flex min-h-12 items-center justify-center border border-line-strong px-4 text-[15px] font-medium text-ink no-underline hover:border-accent">
          Cancel
        </Link>
        <button type="submit" disabled={busy} className="message-cut min-h-12 bg-accent px-4 text-[15px] font-semibold text-accent-ink disabled:opacity-50">
          {busy ? "Making…" : "Make channel"}
        </button>
      </div>
    </Form>
  );
}
