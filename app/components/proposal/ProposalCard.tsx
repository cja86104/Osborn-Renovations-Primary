import { useState, type ReactNode } from "react";
import { Form } from "react-router";
import { Panel } from "~/components/command/Panel";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { formatDate } from "~/lib/clock";
import { formatLeadTime } from "~/lib/leads";
import { formatCents } from "~/lib/money";
import { defaultExpiryOn, PRICE_VIEW_LABELS, proposalStatusLabel, type ProposalCard as Card } from "~/lib/proposals";
import { cn } from "~/lib/utils";

const KEY = "text-ink-muted";

/** "Jan 15, 2027" for a calendar date (YYYY-MM-DD), whatever the viewer's time zone. */
function calendarDate(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), "UTC");
}

/** What the card says about the email, or null when nothing needs saying. */
function emailText(card: Card, messagesOn: boolean): string | null {
  if (card.emailHeld) return messagesOn ? "Held · send it now" : "Held · homeowner emails are off";
  if (card.emailQueuedAt !== null) return "Sent";
  return null;
}

/** " · Dana Miller, in the portal" or " · agreed in person, recorded by John Osborn". */
function acceptedByText(kind: "homeowner" | "in_person", typedName: string | null, recordedBy: string | null): string {
  if (kind === "homeowner") return `${typedName === null ? "" : ` · ${typedName}`}, in the portal`;
  return ` · agreed in person${recordedBy === null ? "" : `, recorded by ${recordedBy}`}`;
}

/** The accepted proposal's picks and total, as the card shows it. */
export type AcceptedSummary = { picksText: string; totalCents: number; acceptedAt: string; kind: "homeowner" | "in_person" };

/**
 * The lead panel's Proposal card (locked mockup Panels; spec §6.2): the latest sent proposal with its status, times and
 * the homeowner's answers; Copy link, View PDF, Send email, Withdraw while open, Revive once expired.
 */
export function ProposalCard({
  card,
  accepted,
  proposalUrl,
  messagesOn,
  timeZone,
  today,
  busy,
  message,
  win,
}: {
  card: Card;
  accepted: AcceptedSummary | null;
  proposalUrl: string;
  messagesOn: boolean;
  timeZone: string;
  /** The company's today (YYYY-MM-DD), the earliest a revived proposal can expire. */
  today: string;
  busy: boolean;
  message: ReactNode;
  /** The Win button, on an accepted proposal (mockup Panels). */
  win: ReactNode;
}) {
  const label = proposalStatusLabel(card);
  const live = card.status === "open" && !card.expired;
  const email = emailText(card, messagesOn);
  const questions = card.events.filter((e) => e.kind === "question");
  const declined = card.events.filter((e) => e.kind === "declined").at(-1);
  return (
    <Panel
      title="Proposal"
      headingId="lead-proposal"
      className={card.status === "accepted" ? "border-accent" : undefined}
      aside={
        <span
          className={cn(
            "hud px-1.5 py-0.5 text-[10px]",
            card.status === "accepted"
              ? "bg-success text-paper"
              : label === "Opened" || label === "Sent"
                ? "bg-accent text-accent-ink"
                : "border border-line-strong text-accent",
          )}
        >
          {label === "Expired" ? `Expired ${calendarDate(card.expiresOn).replace(/, \d{4}$/, "")}` : label}
        </span>
      }
    >
      <div className="flex flex-col gap-2">
        {card.status === "accepted" && accepted !== null ? (
          <>
            <span className="tabular font-hud text-[13px] text-ink-muted">
              {formatLeadTime(accepted.acceptedAt, timeZone)}
              {acceptedByText(accepted.kind, card.acceptance?.typedName ?? null, card.acceptance?.acceptedByName ?? null)}
            </span>
            <span className="text-[14px] leading-snug">Version {card.versionNumber}{accepted.picksText === "" ? "" : ` · ${accepted.picksText}`}</span>
            <span className="tabular font-hud text-[28px] font-semibold">{formatCents(accepted.totalCents)}</span>
            {win !== null && <p className="m-0 text-[13px] text-ink-muted">Win carries this proposal and these picks onto the job.</p>}
            {win}
          </>
        ) : (
          <>
            <span className="text-[15px] font-semibold">
              Version {card.versionNumber} · {PRICE_VIEW_LABELS[card.priceView]}
            </span>
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-[13px]">
              <dt className={KEY}>Sent</dt>
              <dd className="tabular m-0 [overflow-wrap:anywhere]">
                {formatLeadTime(card.sentAt, timeZone)} · {card.recipientEmail}
              </dd>
              {card.firstOpenedAt !== null && (
                <>
                  <dt className={KEY}>Opened</dt>
                  <dd className="tabular m-0">{formatLeadTime(card.firstOpenedAt, timeZone)}</dd>
                </>
              )}
              <dt className={KEY}>Expires</dt>
              <dd className="tabular m-0">{calendarDate(card.expiresOn)}</dd>
              {email !== null && live && (
                <>
                  <dt className={KEY}>Email</dt>
                  <dd className={cn("m-0", card.emailHeld && "text-accent")}>{email}</dd>
                </>
              )}
            </dl>
          </>
        )}

        {card.status !== "replaced" && card.status !== "withdrawn" && <CopyLink url={proposalUrl} />}
        <div className="grid grid-cols-2 gap-1.5">
          {card.pdfFileId !== null && (
            <a
              href={`/office/proposals/${card.id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center justify-center border border-line-strong text-[14px] text-ink no-underline hover:border-accent"
            >
              View PDF
            </a>
          )}
          {card.status === "open" && <WithdrawDialog busy={busy} proposalId={card.id} />}
        </div>
        {live && messagesOn && (
          <Form method="post">
            <input type="hidden" name="intent" value="proposal-email" />
            <input type="hidden" name="proposalId" value={card.id} />
            <Button type="submit" variant="secondary" className="min-h-11 w-full" disabled={busy}>
              {card.emailHeld ? "Send email" : "Send email again"}
            </Button>
          </Form>
        )}
        {card.status === "open" && card.expired && (
          <Form method="post" className="flex flex-col gap-1.5 border-t border-line pt-2.5">
            <input type="hidden" name="intent" value="proposal-revive" />
            <input type="hidden" name="proposalId" value={card.id} />
            <label htmlFor="revive-expires" className="hud text-[10px] text-ink-muted">
              New expiry date
            </label>
            <Input id="revive-expires" name="expiresOn" type="date" min={today} max={defaultExpiryOn(today, 365)} required className="tabular min-h-11" />
            <Button type="submit" variant="secondary" className="min-h-11" disabled={busy}>
              Revive
            </Button>
          </Form>
        )}
        {message}

        {(declined !== undefined || questions.length > 0) && (
          <ul className="m-0 flex list-none flex-col gap-2.5 border-t border-line p-0 pt-2.5">
            {declined !== undefined && (
              <li className="flex flex-col gap-1">
                <span className="hud text-[10px] text-ink-muted">Declined · {formatLeadTime(declined.createdAt, timeZone)}</span>
                <span className="text-[13px] leading-snug [overflow-wrap:anywhere]">{declined.body ?? "No reason given."}</span>
              </li>
            )}
            {questions.map((q, i) => (
              <li key={`${q.createdAt}-${String(i)}`} className="flex flex-col gap-1">
                <span className="hud text-[10px] text-ink-muted">Question · {formatLeadTime(q.createdAt, timeZone)}</span>
                <span className="text-[13px] leading-snug whitespace-pre-line [overflow-wrap:anywhere]">“{q.body}”</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

/** Copy link: the proposal's address on the clipboard, for John to text himself; shown to select by hand where the clipboard is refused. */
function CopyLink({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      <Button
        type="button"
        variant="accent"
        className="panel-cut min-h-12 w-full gap-2 font-semibold"
        onClick={() => {
          navigator.clipboard.writeText(url).then(
            () => {
              setState("copied");
            },
            () => {
              setState("manual");
            },
          );
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="8" y="8" width="12" height="12" />
          <path d="M4 16V4h12" />
        </svg>
        {state === "copied" ? "Link copied" : "Copy link"}
      </Button>
      {state === "manual" && (
        <Input
          aria-label="Proposal link"
          readOnly
          value={url}
          onFocus={(e) => {
            e.currentTarget.select();
          }}
          className="text-[13px]"
        />
      )}
    </div>
  );
}

function WithdrawDialog({ busy, proposalId }: { busy: boolean; proposalId: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="min-h-11">
          Withdraw
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Withdraw this proposal</DialogTitle>
        <DialogDescription>
          The homeowner sees it as withdrawn and can&apos;t accept it. To change the price, send a new version instead: it replaces this one.
        </DialogDescription>
        <Form method="post">
          <input type="hidden" name="intent" value="proposal-withdraw" />
          <input type="hidden" name="proposalId" value={proposalId} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep it
              </Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={busy}>
              Withdraw proposal
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
